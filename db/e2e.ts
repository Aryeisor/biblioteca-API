// Crea (o RECREA desde cero) la base para los tests E2E del frontend y le carga datos fijos.
// Uso: npm run db:e2e   (lee .env.e2e; plantilla en .env.e2e.example)
//
// Por qué una base aparte y no biblioteca_test:
// - Los tests del backend hacen TRUNCATE de todas las tablas: borrarían los datos del E2E.
// - El E2E necesita datos realistas (libros, autores, un bibliotecario); los tests del backend, tablas vacías.
// - Como se recrea en segundos, un test E2E que se corta a la mitad no deja basura para el siguiente.
import { randomUUID } from 'node:crypto';
import { rm } from 'node:fs/promises';
import bcrypt from 'bcryptjs';
import pg from 'pg';
import { createClient } from 'redis';
import { CLAVE_POPULARES } from '../src/cache/cache.js';
import { PREFIJO_CACHE } from '../src/cache/cacheRedis.js';
import { aplicarMigraciones } from '../src/migraciones/ejecutor.js';

process.loadEnvFile('.env.e2e');

const { DB_HOST, DB_PORT, DB_USER, DB_PASSWORD, DB_NAME, REDIS_URL, ARCHIVOS_DIR } = process.env;

// Protección: este script BORRA la base. Nunca debe poder apuntar a desarrollo o producción.
if (!DB_NAME?.endsWith('_e2e')) {
    console.error(`DB_NAME debe terminar en "_e2e" (valor actual: "${DB_NAME}")`);
    process.exit(1);
}
// Lo mismo con las portadas: sin esto, borraría las de desarrollo
if (!ARCHIVOS_DIR?.endsWith('-e2e')) {
    console.error(
        `ARCHIVOS_DIR debe terminar en "-e2e" (valor actual: "${ARCHIVOS_DIR}"). Revisa .env.e2e.example`,
    );
    process.exit(1);
}
// CREATE DATABASE no admite parámetros: el nombre se interpola, así que se valida
if (!/^[A-Za-z0-9_]+$/.test(DB_NAME)) {
    console.error(`DB_NAME solo puede tener letras, números y guion bajo: "${DB_NAME}"`);
    process.exit(1);
}

const conexion = (database: string) =>
    new pg.Client({
        host: DB_HOST,
        port: DB_PORT ? Number(DB_PORT) : undefined,
        user: DB_USER,
        password: DB_PASSWORD,
        database,
    });

/**
 * Cuentas de prueba. Son PÚBLICAS a propósito (están en el repo): solo existen en esta base
 * desechable. El dominio .test está reservado (RFC 2606): nunca será un correo real.
 */
const CUENTAS_E2E = [
    {
        nombre: 'Admin E2E',
        email: 'admin.e2e@biblioteca.test',
        password: 'admin-e2e-clave',
        rol: 'admin',
    },
    {
        nombre: 'Bibliotecario E2E',
        email: 'bibliotecario.e2e@biblioteca.test',
        password: 'bibliotecario-e2e-clave',
        rol: 'bibliotecario',
    },
    {
        nombre: 'Lector E2E',
        email: 'lector.e2e@biblioteca.test',
        password: 'lector-e2e-clave',
        rol: 'lector',
    },
] as const;

const EMAIL_LECTOR = CUENTAS_E2E[2].email;

// Autores de reseñas y préstamos de demostración. Aparte de CUENTAS_E2E: nadie puede entrar con ellos
// (contraseña aleatoria), así que no hay más credenciales públicas.
const LECTORES_DEMO = [
    { nombre: 'Ana Torres', email: 'ana.torres@biblioteca.test' },
    { nombre: 'Beto Ruiz', email: 'beto.ruiz@biblioteca.test' },
    { nombre: 'Carla Mendoza', email: 'carla.mendoza@biblioteca.test' },
] as const;
const [ANA, BETO, CARLA] = LECTORES_DEMO.map((l) => l.email) as [string, string, string];

const AUTORES = ['Gabriel García Márquez', 'Julio Cortázar', 'Jorge Luis Borges', 'Isabel Allende'];

// Géneros de cada libro por título (los ids salen de la migración, por eso se buscan por nombre).
const GENEROS_LIBRO: Record<string, string[]> = {
    'Cien años de soledad': ['Realismo mágico', 'Novela histórica'],
    'El amor en los tiempos del cólera': ['Realismo mágico'],
    'Crónica de una muerte anunciada': ['Misterio y policial'],
    Rayuela: ['Clásicos'],
    Bestiario: ['Cuento', 'Fantasía'],
    Ficciones: ['Cuento', 'Ciencia ficción'],
    'El Aleph': ['Cuento'],
};

// Favoritos de la cuenta lector (por título), para que el frontend tenga "Tus favoritos" desde el primer día.
// Los demás roles quedan sin favoritos a propósito: prueba el estado vacío.
const FAVORITOS_LECTOR = ['Rayuela', 'Cien años de soledad'];

// Cada fila es un préstamo DEVUELTO (el stock de LIBROS no cambia) y, si trae puntuación, la reseña
// de esa persona: [email, título, días atrás del préstamo, puntuación, texto].
// Los días son relativos para que sigan dentro de la ventana de populares (30). Mínimo 5: la
// devolución es 5 días después y no puede quedar en el futuro.
// Cubre: Top 4 > 3 > 2 > 1, reseña sin texto, una sola reseña, préstamo sin reseñas y uno fuera de la
// ventana. El Lector E2E tuvo Rayuela y no la reseñó; Bestiario no lo ha tenido (403 al reseñar).
const ACTIVIDAD: [string, string, number, number | null, string | null][] = [
    [EMAIL_LECTOR, 'Cien años de soledad', 28, 5, 'Macondo se queda contigo mucho después.'],
    [ANA, 'Cien años de soledad', 22, 5, 'Una segunda lectura lo mejora todavía más.'],
    [BETO, 'Cien años de soledad', 15, 4, 'Ayuda dibujar el árbol genealógico.'],
    [CARLA, 'Cien años de soledad', 9, 4, null],
    [ANA, 'Rayuela', 18, 3, null],
    [BETO, 'Rayuela', 12, 4, 'Leerla a saltos cambia la historia.'],
    [EMAIL_LECTOR, 'Rayuela', 7, null, null],
    [CARLA, 'Ficciones', 20, 5, 'Cada cuento da para una tarde entera.'],
    [ANA, 'Ficciones', 8, null, null],
    [BETO, 'El Aleph', 6, null, null],
    [CARLA, 'Crónica de una muerte anunciada', 45, null, null],
];

// [título, isbn, índice del autor, stock, descripción]. Uno agotado (stock 0) para probar "Agotado" y el filtro.
// La descripción es opcional (null = libro sin descripción): algunos quedan sin ella para probar ese caso.
const LIBROS: [string, string, number, number, string | null][] = [
    [
        'Cien años de soledad',
        '9780307474728',
        0,
        3,
        'La historia de la familia Buendía a lo largo de siete generaciones en el pueblo de Macondo.',
    ],
    ['El amor en los tiempos del cólera', '9780307389732', 0, 3, null],
    [
        'Crónica de una muerte anunciada',
        '9781400034710',
        0,
        0,
        'Un pueblo entero sabe que van a matar a Santiago Nasar y nadie logra evitarlo.',
    ],
    [
        'Rayuela',
        '9788437604572',
        1,
        3,
        'Novela que se puede leer en orden o saltando de capítulo en capítulo, entre París y Buenos Aires.',
    ],
    ['Bestiario', '9789589016220', 1, 2, null],
    [
        'Ficciones',
        '9780802130303',
        2,
        3,
        'Cuentos sobre laberintos, bibliotecas infinitas y espejos.',
    ],
    ['El Aleph', '9780142437889', 2, 2, null],
    ['La casa de los espíritus', '9781501117015', 3, 3, null],
];

async function crearBaseSiFalta(): Promise<void> {
    const admin = conexion('postgres');
    await admin.connect();
    try {
        const { rowCount } = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [
            DB_NAME,
        ]);
        if (rowCount === 0) {
            await admin.query(`CREATE DATABASE "${DB_NAME}"`);
            console.log(`Base de datos ${DB_NAME} creada`);
        }
    } finally {
        await admin.end();
    }
}

async function recrearYSembrar(): Promise<void> {
    const db = conexion(DB_NAME as string);
    await db.connect();
    try {
        // Esquema desde cero y SOLO con migraciones: igual que producción.
        await db.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
        const aplicadas = await aplicarMigraciones(db, undefined, () => {});
        console.log(`Esquema creado (${aplicadas.length} migraciones)`);

        // Todo el seed en una transacción: o queda completo o no queda nada.
        await db.query('BEGIN');
        for (const cuenta of CUENTAS_E2E) {
            await db.query(
                'INSERT INTO usuarios (nombre, email, password, rol) VALUES ($1, $2, $3, $4)',
                [cuenta.nombre, cuenta.email, await bcrypt.hash(cuenta.password, 10), cuenta.rol],
            );
        }
        for (const { nombre, email } of LECTORES_DEMO) {
            await db.query(
                "INSERT INTO usuarios (nombre, email, password, rol) VALUES ($1, $2, $3, 'lector')",
                [nombre, email, await bcrypt.hash(randomUUID(), 10)],
            );
        }
        const idsAutores: number[] = [];
        for (const nombre of AUTORES) {
            const { rows } = await db.query<{ id: number }>(
                'INSERT INTO autores (nombre) VALUES ($1) RETURNING id',
                [nombre],
            );
            const autor = rows[0];
            if (!autor) throw new Error(`No se pudo crear el autor ${nombre}`);
            idsAutores.push(autor.id);
        }
        for (const [titulo, isbn, autor, stock, descripcion] of LIBROS) {
            const { rows } = await db.query<{ id: number }>(
                'INSERT INTO libros (titulo, isbn, autor_id, stock, descripcion) VALUES ($1, $2, $3, $4, $5) RETURNING id',
                [titulo, isbn, idsAutores[autor], stock, descripcion],
            );
            // "La casa de los espíritus" queda sin géneros a propósito: prueba el caso generos: []
            for (const genero of GENEROS_LIBRO[titulo] ?? []) {
                const r = await db.query(
                    'INSERT INTO libro_generos (libro_id, genero_id) SELECT $1, id FROM generos WHERE nombre = $2',
                    [rows[0]?.id, genero],
                );
                if (r.rowCount !== 1) throw new Error(`El género "${genero}" no existe`);
            }
        }
        const favoritos = await db.query(
            `INSERT INTO favoritos (usuario_id, libro_id)
             SELECT u.id, l.id FROM usuarios u, libros l WHERE u.email = $1 AND l.titulo = ANY($2)`,
            [EMAIL_LECTOR, FAVORITOS_LECTOR],
        );
        if (favoritos.rowCount !== FAVORITOS_LECTOR.length)
            throw new Error('Algún libro de FAVORITOS_LECTOR no existe');
        let resenas = 0;
        for (const [email, titulo, dias, puntuacion, texto] of ACTIVIDAD) {
            const prestamo = await db.query(
                `INSERT INTO prestamos (usuario_id, libro_id, fecha_prestamo, fecha_vencimiento, fecha_devolucion)
                 SELECT u.id, l.id, t.inicio, t.inicio + INTERVAL '14 days', t.inicio + INTERVAL '5 days'
                 FROM usuarios u, libros l, (SELECT NOW() - make_interval(days => $3::int) AS inicio) t
                 WHERE u.email = $1 AND l.titulo = $2`,
                [email, titulo, dias],
            );
            if (prestamo.rowCount !== 1)
                throw new Error(`No se pudo crear el préstamo de "${titulo}" para ${email}`);
            if (puntuacion === null) continue;
            // Fechada el día de la devolución: orden realista y sin verse como editada.
            const resena = await db.query(
                `INSERT INTO resenas (usuario_id, libro_id, puntuacion, texto, creado_en, actualizado_en)
                 SELECT u.id, l.id, $3, $4, t.fecha, t.fecha
                 FROM usuarios u, libros l, (SELECT NOW() - make_interval(days => $5::int) AS fecha) t
                 WHERE u.email = $1 AND l.titulo = $2`,
                [email, titulo, puntuacion, texto, dias - 5],
            );
            if (resena.rowCount !== 1)
                throw new Error(`No se pudo crear la reseña de "${titulo}" para ${email}`);
            resenas++;
        }
        await db.query('COMMIT');
        console.log(
            `Datos cargados: ${CUENTAS_E2E.length} cuentas, ${LECTORES_DEMO.length} lectores de demostración, ` +
                `${AUTORES.length} autores, ${LIBROS.length} libros, ${ACTIVIDAD.length} préstamos, ${resenas} reseñas`,
        );
    } catch (error) {
        await db.query('ROLLBACK').catch(() => {});
        throw error;
    } finally {
        await db.end();
    }
}

// La caché del Top sobrevive a la base: sin esto la API serviría datos viejos hasta 5 minutos.
// Si Redis no está, solo se avisa: la caché es opcional.
async function vaciarCachePopulares(): Promise<void> {
    if (!REDIS_URL) return;
    const redis = createClient({
        url: REDIS_URL,
        socket: { connectTimeout: 2_000, reconnectStrategy: false },
    });
    redis.on('error', () => {});
    try {
        await redis.connect();
        await redis.del(`${PREFIJO_CACHE}${CLAVE_POPULARES}`);
    } catch {
        console.warn('No se pudo vaciar la caché de populares en Redis (expira sola en 5 minutos)');
    } finally {
        if (redis.isOpen) redis.destroy();
    }
}

try {
    await crearBaseSiFalta();
    await recrearYSembrar();
    await vaciarCachePopulares();
    // Los libros recién creados no tienen portada: lo que haya aquí es de la base anterior
    await rm(ARCHIVOS_DIR, { recursive: true, force: true });
} catch (error) {
    console.error(
        'No se pudo preparar la base E2E:',
        error instanceof Error ? error.message : error,
    );
    process.exitCode = 1;
}
