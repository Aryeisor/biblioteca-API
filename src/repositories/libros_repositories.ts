import { eq, sql } from 'drizzle-orm';
import type { PoolClient } from 'pg';
import pool from '../config/db.js';
import { db } from '../orm/cliente.js';
import { autores, libro_generos, libros } from '../orm/esquema.js';
import type {
    FilaConTotal,
    GeneroLibro,
    Id,
    Libro,
    LibroBloqueado,
    LibroDetalle,
} from '../types/dominio.js';
import type { DatosLibro, FiltroLibros } from '../schemas/libros.js';
import { patronContiene } from '../utils/busqueda.js';
import { primeraFila } from '../utils/filas.js';

// PR 7: las consultas simples (buscarPorId, crear, actualizar, eliminar, actualizarStock) usan Drizzle.
// Se quedan en SQL a mano: `listar` (COUNT(*) OVER() para el total) y `bloquearPorId` / `cambiarStock`
// (FOR UPDATE sobre el PoolClient de la transacción de préstamos). Las firmas exportadas no cambian.

// Columnas de un libro con el nombre del autor (JOIN). El orden de las claves es el orden del JSON de la API.
// El tipo de retorno `Libro` comprueba que lo inferido desde el esquema coincide con el tipo del dominio.
const columnasLibro = {
    id: libros.id,
    titulo: libros.titulo,
    isbn: libros.isbn,
    stock: libros.stock,
    autor_id: libros.autor_id,
    autor: autores.nombre,
    // Subconsulta y no JOIN: un libro con 3 géneros saldría en 3 filas. "libros"."id" a mano (no ${libros.id}) para
    // no depender de cómo Drizzle califica las columnas. COALESCE: sin géneros daría null y la API promete [].
    // El driver pg convierte json a arreglo de JavaScript solo.
    generos: sql<
        GeneroLibro[]
    >`COALESCE((SELECT json_agg(json_build_object('id', g.id, 'nombre', g.nombre) ORDER BY g.nombre, g.id)
        FROM libro_generos lg JOIN generos g ON g.id = lg.genero_id
        WHERE lg.libro_id = "libros"."id"), '[]'::json)`,
};

const columnasDetalle = { ...columnasLibro, descripcion: libros.descripcion };

// Columnas por las que se puede ordenar: lista cerrada. `filtro.ordenar` ya viene validado como una de
// estas claves, y aun así lo que se pega al SQL es el valor de ESTE objeto, nunca texto del cliente.
const ORDEN_SQL = { id: 'l.id', titulo: 'l.titulo', autor: 'a.nombre', stock: 'l.stock' } as const;

// Los valores del filtro SIEMPRE van como parámetros ($1, $2...): `agregar` los guarda y devuelve su
// marcador. ILIKE ignora mayúsculas y unaccent las tildes; patronContiene escapa % y _ para buscar el texto tal cual.
// COUNT(*) OVER(): total de filas que cumplen el WHERE ANTES del LIMIT, repetido en cada fila.
// Desempate por l.id: sin él, el orden entre libros con el mismo título/stock cambiaría entre páginas.
// limite null = LIMIT ALL.
export const listar = async (
    filtro: FiltroLibros,
    limite: number | null = null,
    offset = 0,
): Promise<FilaConTotal<Libro>[]> => {
    const params: unknown[] = [];
    const agregar = (valor: unknown): string => {
        params.push(valor);
        return `$${params.length}`;
    };

    const condiciones: string[] = [];
    // unaccent en los dos lados: la búsqueda ignora tildes (el ISBN no las tiene)
    const coincide = (columna: string, patron: string): string =>
        `unaccent(${columna}) ILIKE unaccent(${patron})`;
    if (filtro.titulo)
        condiciones.push(coincide('l.titulo', agregar(patronContiene(filtro.titulo))));
    if (filtro.isbn) condiciones.push(`l.isbn ILIKE ${agregar(patronContiene(filtro.isbn))}`);
    if (filtro.q) {
        const patron = agregar(patronContiene(filtro.q));
        condiciones.push(
            `(${coincide('l.titulo', patron)} OR ${coincide('a.nombre', patron)} OR l.isbn ILIKE ${patron})`,
        );
    }
    if (filtro.autorId !== undefined) condiciones.push(`l.autor_id = ${agregar(filtro.autorId)}`);
    if (filtro.disponible !== undefined)
        condiciones.push(filtro.disponible ? 'l.stock > 0' : 'l.stock = 0');
    // EXISTS y no JOIN: no multiplica filas (COUNT(*) OVER() seguiría correcto)
    if (filtro.genero !== undefined)
        condiciones.push(
            `EXISTS (SELECT 1 FROM libro_generos lg WHERE lg.libro_id = l.id AND lg.genero_id = ${agregar(filtro.genero)})`,
        );

    const where = condiciones.length ? `WHERE ${condiciones.join(' AND ')}` : '';
    const direccion = filtro.direccion === 'desc' ? 'DESC' : 'ASC';
    const paginacion = `LIMIT ${agregar(limite)} OFFSET ${agregar(offset)}`;

    const { rows } = await pool.query<FilaConTotal<Libro>>(
        `SELECT l.id, l.titulo, l.isbn, l.stock, l.autor_id, a.nombre AS autor,
            COALESCE((SELECT json_agg(json_build_object('id', g.id, 'nombre', g.nombre) ORDER BY g.nombre, g.id)
                      FROM libro_generos lg JOIN generos g ON g.id = lg.genero_id
                      WHERE lg.libro_id = l.id), '[]'::json) AS generos,
            COUNT(*) OVER() AS total
     FROM libros l
     JOIN autores a ON a.id = l.autor_id
     ${where}
     ORDER BY ${ORDEN_SQL[filtro.ordenar]} ${direccion}, l.id
     ${paginacion}`,
        params,
    );

    return rows;
};

export const buscarPorId = async (id: number): Promise<LibroDetalle | undefined> => {
    const [libro] = await db
        .select(columnasDetalle)
        .from(libros)
        .innerJoin(autores, eq(autores.id, libros.autor_id))
        .where(eq(libros.id, id));
    return libro;
};

// El libro y sus géneros se escriben juntos: o quedan los dos o ninguno (transacción).
// generoIds NO va al values()/set() de libros: esa columna no existe. insert().values([]) falla en Drizzle,
// por eso se protege el caso vacío.
export const crear = async ({
    titulo,
    isbn,
    autorId,
    stock,
    descripcion,
    generoIds,
}: DatosLibro): Promise<Id> =>
    db.transaction(async (tx) => {
        const filas = await tx
            .insert(libros)
            .values({ titulo, isbn, autor_id: autorId, stock, descripcion })
            .returning({ id: libros.id });
        const libro = primeraFila(filas, 'INSERT libros');
        if (generoIds?.length)
            await tx
                .insert(libro_generos)
                .values(generoIds.map((genero_id) => ({ libro_id: libro.id, genero_id })));
        return libro;
    });

// El UPDATE va primero a propósito: toma un bloqueo sobre la fila del libro hasta el COMMIT, así dos PUT
// simultáneos del mismo libro hacen fila y no chocan al reinsertar los géneros. Si no hay fila (404),
// se sale sin tocar géneros. generoIds undefined = conserva; [] = los quita; arreglo = reemplaza.
export const actualizar = async (
    id: number,
    { titulo, isbn, autorId, stock, descripcion, generoIds }: DatosLibro,
): Promise<Id | undefined> =>
    db.transaction(async (tx) => {
        const [fila] = await tx
            .update(libros)
            .set({ titulo, isbn, autor_id: autorId, stock, descripcion })
            .where(eq(libros.id, id))
            .returning({ id: libros.id });
        if (!fila || generoIds === undefined) return fila;
        await tx.delete(libro_generos).where(eq(libro_generos.libro_id, id));
        if (generoIds.length)
            await tx
                .insert(libro_generos)
                .values(generoIds.map((genero_id) => ({ libro_id: id, genero_id })));
        return fila;
    });

export const eliminar = async (id: number): Promise<boolean> => {
    const filas = await db.delete(libros).where(eq(libros.id, id)).returning({ id: libros.id });
    return filas.length > 0;
};

export const actualizarStock = async (
    id: number,
    { stock }: { stock: number },
): Promise<Id | undefined> => {
    const [fila] = await db
        .update(libros)
        .set({ stock })
        .where(eq(libros.id, id))
        .returning({ id: libros.id });
    return fila;
};

// client: la conexión de la transacción abierta por el servicio (por eso no usa el pool)
export const bloquearPorId = async (
    client: PoolClient,
    id: number,
): Promise<LibroBloqueado | undefined> => {
    const { rows } = await client.query<LibroBloqueado>(
        'SELECT id, stock FROM libros WHERE id = $1 FOR UPDATE',
        [id],
    );
    return rows[0];
};

export const cambiarStock = async (
    client: PoolClient,
    id: number,
    delta: number,
): Promise<void> => {
    await client.query('UPDATE libros SET stock = stock + $1 WHERE id = $2', [delta, id]);
};
