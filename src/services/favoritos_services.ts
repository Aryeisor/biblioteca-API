import * as repo from '../repositories/favoritos_repositories.js';
import * as librosRepo from '../repositories/libros_repositories.js';
import { AppError } from '../utils/AppError.js';
import { validarId } from '../schemas/comunes.js';
import { paginarOffset, type ParametrosPagina } from '../utils/paginacion.js';

// Tope por usuario: hace que GET /favoritos/ids sea SIEMPRE completo (no se trunca en silencio) y acota
// la lista, por lo que la paginación por offset basta.
export const MAX_FAVORITOS = 1000;

// El usuario viene siempre del token (nunca de la URL ni del cuerpo): no hay forma de tocar los de otro.
export const marcar = async (usuarioId: number, libroId: unknown) => {
    const id = validarId(libroId, 'libroId');
    // 404 claro aquí; si se dejara a la FK saldría 409 REGISTRO_RELACIONADO. La FK queda como red de
    // seguridad (libro borrado justo después, o usuario borrado con el token aún vigente).
    if (!(await librosRepo.buscarPorId(id))) throw new AppError(404, 'Libro no encontrado');
    // Marcar de nuevo uno que ya está no cuenta contra el tope (sigue siendo idempotente).
    if ((await repo.contar(usuarioId)) >= MAX_FAVORITOS && !(await repo.existe(usuarioId, id)))
        throw new AppError(
            409,
            `Alcanzaste el máximo de ${MAX_FAVORITOS} favoritos`,
            'LIMITE_FAVORITOS',
        );
    await repo.agregar(usuarioId, id);
};

// Sin 404: si el libro no existe o no era favorito, el resultado final es el mismo.
export const desmarcar = async (usuarioId: number, libroId: unknown) => {
    await repo.quitar(usuarioId, validarId(libroId, 'libroId'));
};

export const listar = (usuarioId: number, { pagina, limite }: ParametrosPagina = {}) =>
    paginarOffset({ pagina, limite }, (lim, offset) => repo.listar(usuarioId, lim, offset));

export const ids = async (usuarioId: number) => ({
    data: await repo.ids(usuarioId, MAX_FAVORITOS),
});
