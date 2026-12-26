import type { PoolClient } from 'pg';
import pool from '../config/db.js';
import { conPortada } from '../portadas/publica.js';
import type { ConClave, Id, Prestamo, PrestamoBloqueado } from '../types/dominio.js';
import { primeraFila } from '../utils/filas.js';

const SELECT_BASE = `
  SELECT p.id, p.fecha_prestamo, p.fecha_devolucion, p.fecha_vencimiento,
         (p.fecha_devolucion IS NULL AND p.fecha_vencimiento < NOW()) AS vencido,
         p.libro_id, l.titulo AS libro, l.portada,
         p.usuario_id, u.nombre AS usuario
  FROM prestamos p
  JOIN libros l ON l.id = p.libro_id
  JOIN usuarios u ON u.id = p.usuario_id
`;

type FiltroPrestamos = {
    soloActivos: boolean;
    soloVencidos: boolean; // activos con la fecha límite pasada
    usuarioId: number | null; // null = todos los usuarios
    libroId: number | null; // null = todos los libros
    cursorId: number | null; // null = primera página
    limite: number;
};

// Cada filtro null se omite.
// Orden del más reciente al más viejo: la página siguiente son los ids MENORES que el último visto.
// Pide limite + 1 filas: si llega la extra, el servicio sabe que hay otra página sin hacer un COUNT.
export const listar = async ({
    soloActivos,
    soloVencidos,
    usuarioId,
    libroId,
    cursorId,
    limite,
}: FiltroPrestamos): Promise<Prestamo[]> => {
    // Sin anotar, TypeScript no sabe qué guardará cada arreglo vacío
    const condiciones: string[] = [];
    const params: unknown[] = [];
    if (soloActivos) condiciones.push('p.fecha_devolucion IS NULL');
    if (soloVencidos)
        condiciones.push('p.fecha_devolucion IS NULL AND p.fecha_vencimiento < NOW()');
    if (usuarioId !== null) {
        params.push(usuarioId);
        condiciones.push(`p.usuario_id = $${params.length}`);
    }
    if (libroId !== null) {
        params.push(libroId);
        condiciones.push(`p.libro_id = $${params.length}`);
    }
    if (cursorId !== null) {
        params.push(cursorId);
        condiciones.push(`p.id < $${params.length}`);
    }
    const where = condiciones.length ? `WHERE ${condiciones.join(' AND ')}` : '';
    params.push(limite + 1);
    const { rows } = await pool.query<ConClave<Prestamo>>(
        `${SELECT_BASE} ${where} ORDER BY p.id DESC LIMIT $${params.length}`,
        params,
    );
    return rows.map(conPortada);
};

export const buscarPorId = async (id: number): Promise<Prestamo | undefined> => {
    const { rows } = await pool.query<ConClave<Prestamo>>(
        `${SELECT_BASE}
        WHERE p.id = $1`,
        [id],
    );
    return rows[0] && conPortada(rows[0]);
};

// dias: plazo para devolver (PRESTAMO_DIAS). NOW() vale lo mismo en toda la transacción, así que
// fecha_prestamo (su DEFAULT) y fecha_vencimiento parten del mismo instante.
export const crear = async (
    client: PoolClient,
    libroId: number,
    usuarioId: number,
    dias: number,
): Promise<Id> => {
    const { rows } = await client.query<Id>(
        `INSERT INTO prestamos (libro_id, usuario_id, fecha_vencimiento)
     VALUES ($1, $2, NOW() + make_interval(days => $3::int)) RETURNING id`,
        [libroId, usuarioId, dias],
    );
    return primeraFila(rows, 'INSERT prestamos');
};

// Préstamos sin devolver de un usuario y si uno de ellos es de ese libro.
// Usa el índice (usuario_id, id) de la migración 002.
export const resumenActivos = async (
    client: PoolClient,
    usuarioId: number,
    libroId: number,
): Promise<{ total: number; tieneElLibro: boolean }> => {
    const { rows } = await client.query<{ total: number; tieneElLibro: boolean }>(
        `SELECT COUNT(*)::int AS total, COALESCE(BOOL_OR(libro_id = $2), false) AS "tieneElLibro"
     FROM prestamos WHERE usuario_id = $1 AND fecha_devolucion IS NULL`,
        [usuarioId, libroId],
    );
    return primeraFila(rows, 'COUNT prestamos');
};

export const bloquearPorId = async (
    client: PoolClient,
    id: number,
): Promise<PrestamoBloqueado | undefined> => {
    const { rows } = await client.query<PrestamoBloqueado>(
        'SELECT id, libro_id, usuario_id, fecha_devolucion FROM prestamos WHERE id = $1 FOR UPDATE',
        [id],
    );
    return rows[0];
};

export const marcarDevuelto = async (client: PoolClient, id: number): Promise<void> => {
    await client.query(
        `UPDATE prestamos
    SET fecha_devolucion = NOW() WHERE id = $1`,
        [id],
    );
};
