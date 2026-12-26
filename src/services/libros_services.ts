import * as repo from '../repositories/libros_repositories.js';
import * as autoresRepo from '../repositories/autores_repositories.js';
import * as generosRepo from '../repositories/generos_repositories.js';
import { AppError } from '../utils/AppError.js';
import { validarId, parsear } from '../schemas/comunes.js';
import {
    esquemaLibro,
    esquemaStockObligatorio,
    esquemaFiltroLibros,
    esquemaPopulares,
} from '../schemas/libros.js';
import { cache, CLAVE_POPULARES } from '../cache/cache.js';
import { descartarPortada } from '../portadas/archivos.js';
import { logger } from '../config/logger.js';
import { conTope } from '../utils/tope.js';
import type { LibroPopular } from '../types/dominio.js';
import { paginarOffset, type ParametrosPagina } from '../utils/paginacion.js';

export const DIAS_VENTANA = 30;
export const TOPE = 20;
export const TTL_SEGUNDOS = 300;
export { CLAVE_POPULARES };
const TIEMPO_MAXIMO_CACHE_MS = 500;

// Cualquier fallo de la caché (caída, colgada, contenido corrupto) equivale a "no está".
const leerPopulares = async (): Promise<LibroPopular[] | undefined> => {
    try {
        const crudo = await conTope(cache().obtener(CLAVE_POPULARES), TIEMPO_MAXIMO_CACHE_MS);
        if (crudo === null) return undefined;
        const valor: unknown = JSON.parse(crudo);
        if (Array.isArray(valor)) return valor as LibroPopular[];
        logger.warn('caché de populares: contenido inesperado');
    } catch (err) {
        logger.warn({ err }, 'caché de populares: no se pudo leer');
    }
    return undefined;
};

const calcularPopulares = async (): Promise<LibroPopular[]> => {
    const filas = await repo.populares(DIAS_VENTANA, TOPE);
    try {
        await conTope(
            cache().guardar(CLAVE_POPULARES, JSON.stringify(filas), TTL_SEGUNDOS),
            TIEMPO_MAXIMO_CACHE_MS,
        );
    } catch (err) {
        logger.warn({ err }, 'caché de populares: no se pudo guardar');
    }
    return filas;
};

// Al vencer el TTL llegan muchas peticiones a la vez: comparten un solo cálculo (por instancia).
let calculoEnCurso: Promise<LibroPopular[]> | undefined;

export const populares = async ({ limite }: { limite?: unknown } = {}) => {
    const filtro = parsear(esquemaPopulares, { limite });
    let filas = await leerPopulares();
    if (!filas) {
        calculoEnCurso ??= calcularPopulares().finally(() => {
            calculoEnCurso = undefined;
        });
        filas = await calculoEnCurso;
    }
    return { data: filas.slice(0, filtro.limite) };
};

// Al cambiar algo que se ve en el Top y no puede esperar 5 minutos (una portada, el nombre de un género).
// Si falla no pasa nada grave: la clave vence sola.
// shortcut: un cálculo que ya iba en curso puede volver a guardar lo viejo; dura como mucho el TTL.
export const olvidarPopulares = async (): Promise<void> => {
    try {
        await conTope(cache().borrar(CLAVE_POPULARES), TIEMPO_MAXIMO_CACHE_MS);
    } catch (err) {
        logger.warn({ err }, 'caché de populares: no se pudo borrar');
    }
};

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
    await descartarPortada(eliminado.portada);
};
