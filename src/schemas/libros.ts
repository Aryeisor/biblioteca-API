import { z } from 'zod';
import {
    ERROR_CUERPO,
    booleanoFiltro,
    esquemaEntero,
    esquemaId,
    textoFiltro,
    textoObligatorio,
    vacioComoAusente,
} from './comunes.js';

const MENSAJE_STOCK = 'El stock debe ser un entero mayor o igual a 0';
const esquemaStock = z.coerce.number(MENSAJE_STOCK).int(MENSAJE_STOCK).min(0, MENSAJE_STOCK);

// Cuerpo de POST y PUT /libros. El orden de las claves es el orden en que se reporta el primer error.
export const esquemaLibro = z.object(
    {
        titulo: textoObligatorio(
            'El título es obligatorio',
            200,
            'El título no puede superar 200 caracteres',
        ),
        // ausente, null o "" (o solo espacios) -> null; si viene, debe ser texto de máximo 20
        isbn: z
            .string('ISBN inválido (máximo 20 caracteres)')
            .trim()
            .max(20, 'ISBN inválido (máximo 20 caracteres)')
            .nullish()
            .transform((valor) => valor || null),
        stock: esquemaStock.default(0),
        autorId: esquemaId('autorId'),
        descripcion: z
            .string('La descripción debe ser texto')
            .trim()
            .max(2000, 'La descripción no puede superar 2000 caracteres')
            .refine((v) => !v.includes('\0'), 'La descripción tiene caracteres no válidos')
            .nullish()
            .transform((valor) => (valor === undefined ? undefined : valor || null)),
        // ausente = conserva los géneros; [] = los quita todos; un arreglo = reemplaza el conjunto.
        // Sin .default: ausente y vacío NO son lo mismo. Los repetidos se quitan para que [2, 2] no choque
        // con la clave primaria de libro_generos (sería un 409 confuso).
        generoIds: z
            .array(esquemaId('generoId'), 'generoIds debe ser un arreglo de ids')
            .max(10, 'Un libro puede tener como máximo 10 géneros')
            .transform((ids) => [...new Set(ids)])
            .optional(),
    },
    ERROR_CUERPO,
);

// El tipo NO se escribe a mano: sale del esquema. Si cambia una regla, cambia el tipo.
export type DatosLibro = z.infer<typeof esquemaLibro>;

// PATCH /libros/:id/stock: aquí el stock es obligatorio (ausente, null o "" -> 400).
export const esquemaStockObligatorio = z
    .unknown()
    .refine(
        (valor) => valor !== undefined && valor !== null && valor !== '',
        'El stock es obligatorio',
    )
    .pipe(esquemaStock);

// Columnas por las que se puede ordenar GET /libros. El repositorio las traduce a SQL con una lista
// cerrada: lo que escribe el cliente nunca se pega en el ORDER BY.
export const ORDENES_LIBRO = ['id', 'titulo', 'autor', 'stock'] as const;

// GET /libros?titulo=&q=&isbn=&autorId=&genero=&disponible=&ordenar=&direccion=
// (un filtro repetido, ej. ?q=a&q=b, llega como arreglo: se rechaza con 400)
export const esquemaFiltroLibros = z.object(
    {
        titulo: textoFiltro('titulo'),
        // q busca a la vez en título, nombre del autor e ISBN (la caja de búsqueda del frontend)
        q: textoFiltro('q'),
        isbn: textoFiltro('isbn'),
        autorId: vacioComoAusente(esquemaId('autorId').optional()),
        genero: vacioComoAusente(esquemaId('genero').optional()),
        disponible: booleanoFiltro('disponible'),
        ordenar: vacioComoAusente(
            z.enum(ORDENES_LIBRO, `ordenar debe ser: ${ORDENES_LIBRO.join(', ')}`).default('id'),
        ),
        direccion: vacioComoAusente(
            z.enum(['asc', 'desc'], 'direccion debe ser asc o desc').default('asc'),
        ),
    },
    ERROR_CUERPO,
);

export type FiltroLibros = z.output<typeof esquemaFiltroLibros>;

// GET /libros/populares?limite= (solo recorta el Top que ya está calculado)
export const esquemaPopulares = z.object(
    { limite: esquemaEntero('limite', 1, 20, 10) },
    ERROR_CUERPO,
);
