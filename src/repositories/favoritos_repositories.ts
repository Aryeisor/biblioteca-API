import { and, count, desc, eq } from 'drizzle-orm';
import pool from '../config/db.js';
import { db } from '../orm/cliente.js';
import { favoritos } from '../orm/esquema.js';
import type { ConClave, FilaConTotal, Libro } from '../types/dominio.js';
import { conPortada } from '../portadas/publica.js';
import { subconsultaGeneros } from './sql_libro.js';

// Todas reciben usuarioId como PRIMER parámetro, a propósito: que sea imposible olvidarlo.
// Las consultas simples van con Drizzle (como libros, PR 7); `listar` queda en SQL a mano por COUNT(*) OVER().

// ON CONFLICT DO NOTHING hace idempotente el PUT sin un SELECT previo (que además tendría una carrera).
export const agregar = async (usuarioId: number, libroId: number): Promise<void> => {
    await db
        .insert(favoritos)
        .values({ usuario_id: usuarioId, libro_id: libroId })
        .onConflictDoNothing();
};

// Siempre las dos condiciones: sin la de usuario_id, un lector borraría el favorito de otro.
export const quitar = async (usuarioId: number, libroId: number): Promise<void> => {
    await db
        .delete(favoritos)
        .where(and(eq(favoritos.usuario_id, usuarioId), eq(favoritos.libro_id, libroId)));
};

export const existe = async (usuarioId: number, libroId: number): Promise<boolean> => {
    const filas = await db
        .select({ libro_id: favoritos.libro_id })
        .from(favoritos)
        .where(and(eq(favoritos.usuario_id, usuarioId), eq(favoritos.libro_id, libroId)));
    return filas.length > 0;
};

export const contar = async (usuarioId: number): Promise<number> => {
    const [fila] = await db
        .select({ total: count() })
        .from(favoritos)
        .where(eq(favoritos.usuario_id, usuarioId));
    return fila?.total ?? 0;
};

// Mismas columnas que libros_repositories.listar (el fragmento de géneros es compartido: sql_libro.ts).
// El JOIN con libros no multiplica filas: la PK garantiza un libro una vez por usuario.
// libro_id DESC desempata para que el orden no cambie entre páginas.
export const listar = async (
    usuarioId: number,
    limite: number,
    offset: number,
): Promise<FilaConTotal<Libro>[]> => {
    const { rows } = await pool.query<FilaConTotal<ConClave<Libro>>>(
        `SELECT l.id, l.titulo, l.isbn, l.stock, l.autor_id, a.nombre AS autor,
            ${subconsultaGeneros('l.id')} AS generos, l.portada,
            COUNT(*) OVER() AS total
     FROM favoritos f
     JOIN libros l ON l.id = f.libro_id
     JOIN autores a ON a.id = l.autor_id
     WHERE f.usuario_id = $1
     ORDER BY f.creado_en DESC, f.libro_id DESC
     LIMIT $2 OFFSET $3`,
        [usuarioId, limite, offset],
    );
    return rows.map(conPortada);
};

export const ids = async (usuarioId: number, tope: number): Promise<number[]> => {
    const filas = await db
        .select({ libro_id: favoritos.libro_id })
        .from(favoritos)
        .where(eq(favoritos.usuario_id, usuarioId))
        .orderBy(desc(favoritos.creado_en), desc(favoritos.libro_id))
        .limit(tope);
    return filas.map((f) => f.libro_id);
};
