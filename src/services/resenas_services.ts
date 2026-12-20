import * as repo from '../repositories/resenas_repositories.js';
import * as librosRepo from '../repositories/libros_repositories.js';
import { AppError } from '../utils/AppError.js';
import { parsear, validarId } from '../schemas/comunes.js';
import { esquemaResena } from '../schemas/resenas.js';
import { paginarOffset, type ParametrosPagina } from '../utils/paginacion.js';
import { enTransaccion } from '../utils/transaccion.js';
import { registrarEn } from './auditoria_services.js';
import type { ContextoAuditoria, UsuarioAutenticado } from '../types/dominio.js';

const libroExistente = async (libroId: unknown): Promise<number> => {
    const id = validarId(libroId);
    if (!(await librosRepo.buscarPorId(id))) throw new AppError(404, 'Libro no encontrado');
    return id;
};

export const listar = async (libroId: unknown, { pagina, limite }: ParametrosPagina = {}) => {
    const id = await libroExistente(libroId);
    return paginarOffset({ pagina, limite }, (lim, offset) => repo.listarPorLibro(id, lim, offset));
};

export const propia = async (usuarioId: number, libroId: unknown) => {
    const id = await libroExistente(libroId);
    const resena = await repo.buscarPropia(usuarioId, id);
    // code propio: el frontend distingue "aún no reseñaste" de "el libro no existe"
    if (!resena) throw new AppError(404, 'Aún no has reseñado este libro', 'RESENA_NO_ENCONTRADA');
    return resena;
};

// El orden de las comprobaciones es parte de la API: 404, 400, 403
export const guardar = async (usuarioId: number, libroId: unknown, datos: unknown) => {
    const id = await libroExistente(libroId);
    const resena = parsear(esquemaResena, datos);
    if (!(await repo.tuvoPrestado(usuarioId, id)))
        throw new AppError(
            403,
            'Solo puedes reseñar libros que hayas tenido prestados',
            'RESENA_REQUIERE_PRESTAMO',
        );
    return repo.guardar(usuarioId, id, resena);
};

const noEncontrada = () => new AppError(404, 'Reseña no encontrada');

export const eliminar = async (
    resenaId: unknown,
    user: UsuarioAutenticado,
    contexto: ContextoAuditoria,
) => {
    const id = validarId(resenaId);
    const resena = await repo.buscarPorId(id);
    if (!resena) throw noEncontrada();
    const esAutor = resena.usuario_id === user.id;
    if (!esAutor && user.rol !== 'admin')
        throw new AppError(403, 'Solo puedes borrar tus propias reseñas', 'PERMISO_DENEGADO');

    await enTransaccion(async (client) => {
        // Si otra petición la borró entre la lectura y aquí, no se audita nada
        if (!(await repo.eliminar(client, id))) throw noEncontrada();
        if (!esAutor) {
            await registrarEn(client, {
                accion: 'resena_eliminada',
                actorId: user.id,
                objetivoId: resena.usuario_id,
                detalle: { resenaId: id, libroId: resena.libro_id },
                contexto,
            });
        }
    });
};
