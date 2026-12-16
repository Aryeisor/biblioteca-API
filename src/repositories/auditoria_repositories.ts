import type { PoolClient } from 'pg';
import pool from '../config/db.js';
import type { EntradaAuditoria, EventoAuditoria } from '../types/dominio.js';

// Recibe el client: así un cambio y su registro de auditoría pueden ir en la MISMA transacción
export const insertar = async (client: PoolClient, evento: EventoAuditoria): Promise<void> => {
    await client.query(
        `INSERT INTO audit_log (accion, actor_id, objetivo_id, ip, request_id, detalle)
         VALUES ($1, $2, $3, $4, $5, $6::jsonb)`,
        [
            evento.accion,
            evento.actorId ?? null,
            evento.objetivoId ?? null,
            evento.contexto.ip,
            evento.contexto.requestId,
            JSON.stringify(evento.detalle ?? {}),
        ],
    );
};

// Pide limite + 1 filas (ver paginarPorCursor). Orden: del más reciente al más viejo.
export const listar = async (
    accion: string | null,
    actorId: number | null,
    cursorId: number | null,
    limite: number,
): Promise<EntradaAuditoria[]> => {
    const condiciones: string[] = [];
    const params: unknown[] = [];
    if (accion !== null) {
        params.push(accion);
        condiciones.push(`a.accion = $${params.length}`);
    }
    if (actorId !== null) {
        params.push(actorId);
        condiciones.push(`a.actor_id = $${params.length}`);
    }
    if (cursorId !== null) {
        params.push(cursorId);
        condiciones.push(`a.id < $${params.length}`);
    }
    const where = condiciones.length ? `WHERE ${condiciones.join(' AND ')}` : '';
    params.push(limite + 1);
    const { rows } = await pool.query<EntradaAuditoria>(
        `SELECT a.id, a.creado_en, a.accion,
                a.actor_id, ua.nombre AS actor_nombre,
                a.objetivo_id, uo.nombre AS objetivo_nombre,
                a.ip, a.request_id, a.detalle
         FROM audit_log a
         LEFT JOIN usuarios ua ON ua.id = a.actor_id
         LEFT JOIN usuarios uo ON uo.id = a.objetivo_id
         ${where}
         ORDER BY a.id DESC
         LIMIT $${params.length}`,
        params,
    );
    return rows;
};
