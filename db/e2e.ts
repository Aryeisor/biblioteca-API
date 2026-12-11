// Crea (o RECREA desde cero) la base para los tests E2E del frontend y le carga datos fijos.
// Uso: npm run db:e2e   (lee .env.e2e; plantilla en .env.e2e.example)
//
// Por qué una base aparte y no biblioteca_test:
// - Los tests del backend hacen TRUNCATE de todas las tablas: borrarían los datos del E2E.
// - El E2E necesita datos realistas (libros, autores, un bibliotecario); los tests del backend, tablas vacías.
// - Como se recrea en segundos, un test E2E que se corta a la mitad no deja basura para el siguiente.
import bcrypt from 'bcryptjs';
import pg from 'pg';
import { aplicarMigraciones } from '../src/migraciones/ejecutor.js';

process.loadEnvFile('.env.e2e');

const { DB_HOST, DB_PORT, DB_USER, DB_PASSWORD, DB_NAME } = process.env;

// Protección: este script BORRA la base. Nunca debe poder apuntar a desarrollo o producción.
if (!DB_NAME?.endsWith('_e2e')) {
    console.error(`DB_NAME debe terminar en "_e2e" (valor actual: "${DB_NAME}")`);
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

const AUTORES = ['Gabriel García Márquez', 'Julio Cortázar', 'Jorge Luis Borges', 'Isabel Allende'];

// [título, isbn, índice del autor, stock]. Uno agotado (stock 0) para probar "Agotado" y el filtro.
const LIBROS: [string, string, number, number][] = [
    ['Cien años de soledad', '9780307474728', 0, 3],
    ['El amor en los tiempos del cólera', '9780307389732', 0, 3],
    ['Crónica de una muerte anunciada', '9781400034710', 0, 0],
    ['Rayuela', '9788437604572', 1, 3],
    ['Bestiario', '9789589016220', 1, 2],
    ['Ficciones', '9780802130303', 2, 3],
    ['El Aleph', '9780142437889', 2, 2],
    ['La casa de los espíritus', '9781501117015', 3, 3],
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
        for (const [titulo, isbn, autor, stock] of LIBROS) {
            await db.query(
                'INSERT INTO libros (titulo, isbn, autor_id, stock) VALUES ($1, $2, $3, $4)',
                [titulo, isbn, idsAutores[autor], stock],
            );
        }
        await db.query('COMMIT');
        console.log(
            `Datos cargados: ${CUENTAS_E2E.length} cuentas, ${AUTORES.length} autores, ${LIBROS.length} libros`,
        );
    } catch (error) {
        await db.query('ROLLBACK').catch(() => {});
        throw error;
    } finally {
        await db.end();
    }
}

try {
    await crearBaseSiFalta();
    await recrearYSembrar();
} catch (error) {
    console.error(
        'No se pudo preparar la base E2E:',
        error instanceof Error ? error.message : error,
    );
    process.exitCode = 1;
}
