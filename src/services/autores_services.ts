//Reglas de negocio y validaciones. No conoce req, res ni SQL

import * as repo from '../repositories/autores_repositories.js';
import { AppError } from '../utils/AppError.js';
import { validarId, parsear } from '../schemas/comunes.js';
import { esquemaNombreAutor, esquemaFiltroAutores } from '../schemas/autores.js';
import { paginarOffset, type ParametrosPagina } from '../utils/paginacion.js';

// Paginado y con búsqueda por nombre (?q=). Antes devolvía un arreglo con todos los autores.
export const listar = ({ q, pagina, limite }: ParametrosPagina & { q?: unknown } = {}) => {
    const { q: nombre } = parsear(esquemaFiltroAutores, { q });
    return paginarOffset({ pagina, limite }, (lim, offset) =>
        repo.listar(nombre || undefined, lim, offset),
    );
};

export const obtener = async (id: unknown) => {
    const autor = await repo.buscarPorId(validarId(id));
    if (!autor) throw new AppError(404, 'Autor no encontrado');
    return autor;
};

export const crear = (nombre: unknown) => repo.crear(parsear(esquemaNombreAutor, nombre, 'nombre'));

export const actualizar = async (id: unknown, nombre: unknown) => {
    const autor = await repo.actualizar(
        validarId(id),
        parsear(esquemaNombreAutor, nombre, 'nombre'),
    );
    if (!autor) throw new AppError(404, 'Autor no encontrado');
    return autor;
};

export const eliminar = async (id: unknown) => {
    const eliminado = await repo.eliminar(validarId(id));
    if (!eliminado) throw new AppError(404, 'Autor no encontrado');
};
