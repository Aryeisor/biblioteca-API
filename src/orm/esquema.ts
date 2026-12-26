import {
    integer,
    pgTable,
    primaryKey,
    smallint,
    text,
    timestamp,
    unique,
    varchar,
} from 'drizzle-orm/pg-core';

// ESQUEMA SOLO PARA TIPOS (PR 6: autores, PR 7: libros).
// La fuente de verdad sigue siendo db/migrations/*.sql: Drizzle NO crea ni modifica tablas aquí.
// Esta definición solo le dice a TypeScript cómo es la tabla; si una migración cambia la tabla
// y esto no se actualiza, nadie avisa (ver docs/evaluacion-orm.md, "dos fuentes de verdad").
//
// Se omiten created_at (en libros) y updated_at a propósito: la API no los expone y updated_at lo mantiene
// un trigger (migración 005).
// Tampoco se declaran aquí el UNIQUE de isbn, el CHECK de stock ni la llave foránea: los hace cumplir
// la base (migración 000) y Drizzle no los necesita para generar el SQL de estas consultas.
// Con el nombre de propiedad igual al de la columna (created_at), el tipo inferido coincide con `Autor`.
export const autores = pgTable('autores', {
    id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
    nombre: varchar('nombre', { length: 100 }).notNull(),
    created_at: timestamp('created_at', { withTimezone: true, mode: 'date' })
        .notNull()
        .defaultNow(),
});

export type FilaAutor = typeof autores.$inferSelect;

// Los nombres de propiedad son snake_case, igual que las columnas, para que el resultado de una consulta
// tenga la misma forma que el tipo `Libro` (el contrato con el frontend no cambia).
export const libros = pgTable('libros', {
    id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
    titulo: varchar('titulo', { length: 200 }).notNull(),
    isbn: varchar('isbn', { length: 20 }), // admite NULL
    autor_id: integer('autor_id').notNull(),
    stock: integer('stock').notNull().default(0),
    descripcion: text('descripcion'),
    portada: text('portada'), // clave del archivo, no la URL (migración 017)
});

// Géneros (los iniciales los siembra la migración 013; la 016 hace el nombre único sin distinguir tildes).
export const generos = pgTable('generos', {
    id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
    nombre: varchar('nombre', { length: 50 }).notNull(),
});

// Favoritos de cada usuario (migración 014). FKs y CASCADE los hace cumplir la base.
export const favoritos = pgTable(
    'favoritos',
    {
        usuario_id: integer('usuario_id').notNull(),
        libro_id: integer('libro_id').notNull(),
        creado_en: timestamp('creado_en', { withTimezone: true, mode: 'date' })
            .notNull()
            .defaultNow(),
    },
    (t) => [primaryKey({ columns: [t.usuario_id, t.libro_id] })],
);

// Reseñas (migración 015). CHECKs, FKs y CASCADE los hace cumplir la base.
export const resenas = pgTable(
    'resenas',
    {
        id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
        usuario_id: integer('usuario_id').notNull(),
        libro_id: integer('libro_id').notNull(),
        puntuacion: smallint('puntuacion').notNull(),
        texto: text('texto'),
        creado_en: timestamp('creado_en', { withTimezone: true, mode: 'date' })
            .notNull()
            .defaultNow(),
        actualizado_en: timestamp('actualizado_en', { withTimezone: true, mode: 'date' })
            .notNull()
            .defaultNow(),
    },
    (t) => [unique('uq_resenas_usuario_libro').on(t.usuario_id, t.libro_id)],
);

export const libro_generos = pgTable(
    'libro_generos',
    {
        libro_id: integer('libro_id').notNull(),
        genero_id: integer('genero_id').notNull(),
    },
    (t) => [primaryKey({ columns: [t.libro_id, t.genero_id] })],
);
