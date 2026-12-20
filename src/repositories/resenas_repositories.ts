import { sql } from 'drizzle-orm';
import type { PoolClient } from 'pg';
import pool from '../config/db.js';
import { db } from '../orm/cliente.js';
import { resenas } from '../orm/esquema.js';
import type { DatosResena } from '../schemas/resenas.js';
import type { FilaConTotal, Resena, ResenaPublica } from '../types/dominio.js';
import { primeraFila } from '../utils/filas.js';

const COLUMNAS = `r.id, r.libro_id, r.usuario_id, u.nombre AS autor_nombre, r.puntuacion, r.texto,
            r.creado_en, r.actualizado_en`;

export const buscarPropia = async (
    usuarioId: number,
    libroId: number,
): Promise<Resena | undefined> => {
    const { rows } = await pool.query<Resena>(
        `SELECT ${COLUMNAS}
     FROM resenas r JOIN usuarios u ON u.id = r.usuario_id
     WHERE r.usuario_id = $1 AND r.libro_id = $2`,
        [usuarioId, libroId],
    );
    return rows[0];
};

// Upsert sobre (usuario_id, libro_id): sin SELECT previo no hay carrera. creado_en no se toca.
export const guardar = async (
    usuarioId: number,
    libroId: number,
    { puntuacion, texto }: DatosResena,
): Promise<Resena> => {
    await db
        .insert(resenas)
        .values({ usuario_id: usuarioId, libro_id: libroId, puntuacion, texto })
        .onConflictDoUpdate({
            target: [resenas.usuario_id, resenas.libro_id],
            set: { puntuacion, texto, actualizado_en: sql`NOW()` },
        });
    const fila = await buscarPropia(usuarioId, libroId);
    return primeraFila(fila ? [fila] : [], 'upsert resenas');
};

// Sin usuario_id: el listado es público. libro_id + creado_en DESC, id DESC usa idx_resenas_libro_id.
// shortcut: COUNT(*) OVER() y offset recorren todas las reseñas del libro; si un libro junta miles, pasar a cursor.
export const listarPorLibro = async (
    libroId: number,
    limite: number,
    offset: number,
): Promise<FilaConTotal<ResenaPublica>[]> => {
    const { rows } = await pool.query<FilaConTotal<ResenaPublica>>(
        `SELECT r.id, r.libro_id, u.nombre AS autor_nombre, r.puntuacion, r.texto,
            r.creado_en, r.actualizado_en, COUNT(*) OVER() AS total
     FROM resenas r JOIN usuarios u ON u.id = r.usuario_id
     WHERE r.libro_id = $1
     ORDER BY r.creado_en DESC, r.id DESC
     LIMIT $2 OFFSET $3`,
        [libroId, limite, offset],
    );
    return rows;
};

export const buscarPorId = async (
    id: number,
): Promise<{ usuario_id: number; libro_id: number } | undefined> => {
    const { rows } = await pool.query<{ usuario_id: number; libro_id: number }>(
        'SELECT usuario_id, libro_id FROM resenas WHERE id = $1',
        [id],
    );
    return rows[0];
};

// client: el borrado y su auditoría van en la misma transacción. false = otro la borró antes.
export const eliminar = async (client: PoolClient, id: number): Promise<boolean> => {
    const { rowCount } = await client.query('DELETE FROM resenas WHERE id = $1', [id]);
    return rowCount === 1;
};

export const tuvoPrestado = async (usuarioId: number, libroId: number): Promise<boolean> => {
    const { rows } = await pool.query<{ existe: boolean }>(
        'SELECT EXISTS (SELECT 1 FROM prestamos WHERE usuario_id = $1 AND libro_id = $2) AS existe',
        [usuarioId, libroId],
    );
    return rows[0]?.existe === true;
};
