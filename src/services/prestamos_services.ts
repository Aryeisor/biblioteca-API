import { AppError } from '../utils/AppError.js';
import { validarId, parsear } from '../schemas/comunes.js';
import { esquemaFiltroPrestamos, esquemaLimitePrestamos } from '../schemas/prestamos.js';
import { decodificarCursor, paginarPorCursor } from '../utils/cursor.js';
import pool from '../config/db.js';
import { config } from '../config/env.js';
import * as librosrepo from '../repositories/libros_repositories.js';
import * as usuariosrepo from '../repositories/usuarios_repositories.js';
import * as repo from '../repositories/prestamos_repositories.js';
import type { UsuarioAutenticado } from '../types/dominio.js';

//validar libro id y usuario id

export const prestar = async (
    libroId: unknown,
    usuarioIdBody: unknown,
    user: UsuarioAutenticado,
) => {
    const lid = validarId(libroId, 'libroId');
    const uid = user.rol === 'lector' ? user.id : validarId(usuarioIdBody ?? user.id, 'usuarioId');

    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        // Turno del usuario (ver bloquearParaPrestar) y luego el límite de préstamos activos
        if (!(await usuariosrepo.bloquearParaPrestar(client, uid)))
            throw new AppError(404, 'Usuario no encontrado');
        const { total, tieneElLibro } = await repo.resumenActivos(client, uid, lid);
        // Si ya tiene este libro, sigue de largo: uq_prestamo_activo responde PRESTAMO_DUPLICADO
        if (total >= config.prestamosMaxActivos && !tieneElLibro)
            throw new AppError(
                409,
                `El usuario ya tiene el máximo de ${config.prestamosMaxActivos} préstamos activos; debe devolver alguno antes`,
                'LIMITE_PRESTAMOS',
            );

        const libro = await librosrepo.bloquearPorId(client, lid);
        if (!libro) throw new AppError(404, 'Libro no encontrado');
        if (libro.stock < 1) throw new AppError(409, 'No hay stock suficiente');

        await librosrepo.cambiarStock(client, lid, -1);
        const { id } = await repo.crear(client, lid, uid, config.prestamoDias);

        await client.query('COMMIT');
        return repo.buscarPorId(id);
    } catch (err) {
        await client.query('ROLLBACK');
        throw err;
    } finally {
        client.release();
    }
};

type FiltroPrestamos = {
    activos?: unknown;
    usuarioId?: unknown;
    libroId?: unknown;
    vencidos?: unknown;
    cursor?: unknown;
    limite?: unknown;
};

export const listar = async (
    { activos, usuarioId, libroId, vencidos, cursor, limite }: FiltroPrestamos = {},
    user: UsuarioAutenticado,
) => {
    const limiteNum = parsear(esquemaLimitePrestamos, limite, 'limite');
    const cursorId = decodificarCursor(cursor);
    const filtro = parsear(esquemaFiltroPrestamos, { activos, vencidos, usuarioId, libroId });

    // El lector solo ve lo suyo: pedir los préstamos de otro usuario es un 403, no un resultado vacío.
    if (user.rol === 'lector' && filtro.usuarioId !== undefined && filtro.usuarioId !== user.id)
        throw new AppError(403, 'Solo puedes ver tus propios préstamos', 'PERMISO_DENEGADO');

    const filas = await repo.listar({
        soloActivos: filtro.activos === true,
        soloVencidos: filtro.vencidos === true,
        usuarioId: user.rol === 'lector' ? user.id : (filtro.usuarioId ?? null),
        libroId: filtro.libroId ?? null,
        cursorId,
        limite: limiteNum,
    });

    return paginarPorCursor(filas, limiteNum);
};

// solo bibliotecario/admin llegan aquí (lo filtra la ruta) y pueden devolver cualquiera
export const devolver = async (id: unknown) => {
    // 1. validar el id
    const pid = validarId(id, 'ID');

    // 2. pedir una conexión al pool
    const client = await pool.connect();
    try {
        // 3. BEGIN
        await client.query('BEGIN');

        // 4. bloquear el préstamo
        const prestamo = await repo.bloquearPorId(client, pid);

        // 5. si no existe -> 404
        if (!prestamo) throw new AppError(404, 'Préstamo no encontrado');

        // 6. si ya tiene fecha_devolucion -> 409
        if (prestamo.fecha_devolucion !== null) {
            throw new AppError(409, 'El préstamo ya fue devuelto');
        }

        // 7. marcarlo como devuelto
        await repo.marcarDevuelto(client, pid);

        // 8. subir el stock del libro en +1
        await librosrepo.cambiarStock(client, prestamo.libro_id, 1);

        // 9. COMMIT
        await client.query('COMMIT');

        // 10. devolver el préstamo actualizado
        return repo.buscarPorId(pid);
    } catch (err) {
        await client.query('ROLLBACK');
        throw err;
    } finally {
        client.release();
    }
};

export const obtener = async (id: unknown, user: UsuarioAutenticado) => {
    const prestamo = await repo.buscarPorId(validarId(id, 'ID'));
    if (!prestamo) throw new AppError(404, 'Prestamo no encontrado');
    if (user.rol === 'lector' && prestamo.usuario_id !== user.id) {
        throw new AppError(403, 'Solo puedes ver tus propios préstamos', 'PERMISO_DENEGADO');
    }
    return prestamo;
};
