import * as repo from '../repositories/libros_repositories.js';
import * as autoresRepo from '../repositories/autores_repositories.js';
import * as generosRepo from '../repositories/generos_repositories.js';
import { AppError } from '../utils/AppError.js';
import { validarId, parsear } from '../schemas/comunes.js';
import { esquemaLibro, esquemaStockObligatorio, esquemaFiltroLibros } from '../schemas/libros.js';
import { paginarOffset, type ParametrosPagina } from '../utils/paginacion.js';

const verificarAutor = async (autorId: number) => {
    const autor = await autoresRepo.buscarPorId(autorId);
    if (!autor) throw new AppError(404, 'El autor indicado no existe');
};

// Antes de escribir: así el usuario recibe un 404 claro. La FK de libro_generos queda como red de seguridad
// (daría 23503 -> 409, un mensaje que no explica nada). Con [] no hay nada que comprobar; los ids ya vienen
// sin repetidos (Zod), por eso basta comparar cantidades.
const verificarGeneros = async (generoIds: number[] | undefined) => {
    if (!generoIds?.length) return;
    if ((await generosRepo.contarExistentes(generoIds)) !== generoIds.length)
        throw new AppError(404, 'Algún género indicado no existe');
};

export const actualizarStock = async (id: unknown, stock: unknown) => {
    const libroId = validarId(id);
    const stockNum = parsear(esquemaStockObligatorio, stock, 'stock');

    const actualizado = await repo.actualizarStock(libroId, { stock: stockNum });
    if (!actualizado) throw new AppError(404, 'Libro no encontrado');

    return repo.buscarPorId(libroId);
};

// Lo que llega de la query string, sin validar (por eso unknown)
type EntradaListarLibros = ParametrosPagina & {
    titulo?: unknown;
    q?: unknown;
    isbn?: unknown;
    autorId?: unknown;
    genero?: unknown;
    disponible?: unknown;
    ordenar?: unknown;
    direccion?: unknown;
};

export const listar = ({ pagina, limite, ...filtros }: EntradaListarLibros = {}) => {
    // Un filtro repetido (?q=a&q=b) llega como arreglo: el esquema lo rechaza con 400 (no 500).
    const filtro = parsear(esquemaFiltroLibros, filtros);
    return paginarOffset({ pagina, limite }, (lim, offset) => repo.listar(filtro, lim, offset));
};

export const obtener = async (id: unknown) => {
    const libro = await repo.buscarPorId(validarId(id));
    if (!libro) throw new AppError(404, 'Libro no encontrado');
    return libro;
};

export const crear = async (datos: unknown) => {
    const libro = parsear(esquemaLibro, datos);
    await verificarAutor(libro.autorId);
    await verificarGeneros(libro.generoIds);
    const { id } = await repo.crear(libro);
    return repo.buscarPorId(id);
};

export const actualizar = async (id: unknown, datos: unknown) => {
    const libroId = validarId(id);
    const libro = parsear(esquemaLibro, datos);
    await verificarAutor(libro.autorId);
    await verificarGeneros(libro.generoIds);
    const actualizado = await repo.actualizar(libroId, libro);
    if (!actualizado) throw new AppError(404, 'Libro no encontrado');
    return repo.buscarPorId(libroId);
};

export const eliminar = async (id: unknown) => {
    const eliminado = await repo.eliminar(validarId(id));
    if (!eliminado) throw new AppError(404, 'Libro no encontrado');
};
