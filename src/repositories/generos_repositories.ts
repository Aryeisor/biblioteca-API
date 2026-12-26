import { asc, count, eq, inArray, sql } from 'drizzle-orm';
import { db } from '../orm/cliente.js';
import { generos, libro_generos } from '../orm/esquema.js';
import type { GeneroConLibros, GeneroLibro } from '../types/dominio.js';
import { primeraFila } from '../utils/filas.js';

// "generos"."id" a mano: en una consulta de una sola tabla Drizzle escribe "id" a secas y dentro de la
// subconsulta sería ambiguo (igual que en autores).
// shortcut: cuenta los libros de cada género en cada petición (idx_libro_generos_genero_id); si con un catálogo
// grande se mide lento, pasar a un contador guardado o a la caché.
export const listar = (): Promise<GeneroConLibros[]> =>
    db
        .select({
            id: generos.id,
            nombre: generos.nombre,
            libros_count: sql<number>`(select count(*)::int from ${libro_generos} where ${libro_generos.genero_id} = "generos"."id")`,
        })
        .from(generos)
        .orderBy(asc(generos.nombre), asc(generos.id));

// Cuántos de estos ids existen (el servicio los compara con los pedidos). No llamar con un arreglo vacío.
export const contarExistentes = async (ids: number[]): Promise<number> => {
    const filas = await db.select({ n: count() }).from(generos).where(inArray(generos.id, ids));
    return primeraFila(filas, 'COUNT generos').n;
};

export const crear = async (nombre: string): Promise<GeneroLibro> => {
    const filas = await db.insert(generos).values({ nombre }).returning();
    return primeraFila(filas, 'INSERT generos');
};

export const actualizar = async (id: number, nombre: string): Promise<GeneroLibro | undefined> => {
    const [genero] = await db.update(generos).set({ nombre }).where(eq(generos.id, id)).returning();
    return genero;
};

export const eliminar = async (id: number): Promise<boolean> => {
    const filas = await db.delete(generos).where(eq(generos.id, id)).returning({ id: generos.id });
    return filas.length > 0;
};
