import { asc, eq, sql } from 'drizzle-orm';
import { db } from '../orm/cliente.js';
import { autores, libros } from '../orm/esquema.js';
import type { Autor, AutorConLibros, FilaConTotal } from '../types/dominio.js';
import { patronContiene } from '../utils/busqueda.js';
import { primeraFila } from '../utils/filas.js';

// Solo acceso a datos, nada de reglas de negocio.
// Experimento PR 6: este repositorio usa Drizzle; los demás siguen con SQL a mano.
// En el experimento las firmas eran idénticas a las de la versión con pg; después `listar` cambió para
// filtrar y paginar.
// Los tipos de retorno (Autor) comprueban que lo inferido desde el esquema coincide con el tipo del dominio.

// count(*) over(): total de autores que cumplen el filtro ANTES del limit, repetido en cada fila
// (lo lee paginarOffset). q undefined = sin filtro. pg devuelve el bigint como string.
export const listar = async (
    q: string | undefined,
    limite: number,
    offset: number,
): Promise<FilaConTotal<AutorConLibros>[]> => {
    return db
        .select({
            id: autores.id,
            nombre: autores.nombre,
            created_at: autores.created_at,
            total: sql<string>`count(*) over()`,
            libros_count: sql<number>`(select count(*)::int from ${libros} where ${libros.autor_id} = "autores"."id")`,
        })
        .from(autores)
        .where(
            q ? sql`unaccent(${autores.nombre}) ilike unaccent(${patronContiene(q)})` : undefined,
        )
        .orderBy(asc(autores.id))
        .limit(limite)
        .offset(offset);
};

// La desestructuración da "Autor | undefined" (noUncheckedIndexedAccess): el servicio decide si es un 404
export const buscarPorId = async (id: number): Promise<Autor | undefined> => {
    const [autor] = await db.select().from(autores).where(eq(autores.id, id));
    return autor;
};

export const crear = async (nombre: string): Promise<Autor> => {
    const filas = await db.insert(autores).values({ nombre }).returning();
    return primeraFila(filas, 'INSERT autores');
};

export const actualizar = async (id: number, nombre: string): Promise<Autor | undefined> => {
    const [autor] = await db.update(autores).set({ nombre }).where(eq(autores.id, id)).returning();
    return autor;
};

export const eliminar = async (id: number): Promise<boolean> => {
    const filas = await db.delete(autores).where(eq(autores.id, id)).returning({ id: autores.id });
    return filas.length > 0;
};
