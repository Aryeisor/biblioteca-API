import { asc, count, inArray } from 'drizzle-orm';
import { db } from '../orm/cliente.js';
import { generos } from '../orm/esquema.js';
import type { GeneroLibro } from '../types/dominio.js';
import { primeraFila } from '../utils/filas.js';

export const listar = (): Promise<GeneroLibro[]> =>
    db
        .select({ id: generos.id, nombre: generos.nombre })
        .from(generos)
        .orderBy(asc(generos.nombre), asc(generos.id));

// Cuántos de estos ids existen (el servicio los compara con los pedidos). No llamar con un arreglo vacío.
export const contarExistentes = async (ids: number[]): Promise<number> => {
    const filas = await db.select({ n: count() }).from(generos).where(inArray(generos.id, ids));
    return primeraFila(filas, 'COUNT generos').n;
};
