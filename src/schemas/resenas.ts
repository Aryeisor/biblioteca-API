import { z } from 'zod';
import { ERROR_CUERPO } from './comunes.js';

const MENSAJE_PUNTUACION = 'La puntuación debe ser un entero de 1 a 5';

// Cuerpo de PUT /libros/:id/resena. Es reemplazo completo: texto ausente, null o "" -> null.
export const esquemaResena = z.object(
    {
        // Sin coerce, a propósito: "5" no es una puntuación válida
        puntuacion: z
            .number(MENSAJE_PUNTUACION)
            .int(MENSAJE_PUNTUACION)
            .min(1, MENSAJE_PUNTUACION)
            .max(5, MENSAJE_PUNTUACION),
        texto: z
            .string('El texto debe ser texto')
            .trim()
            .max(1000, 'El texto no puede superar 1000 caracteres')
            .refine((v) => !v.includes('\0'), 'El texto tiene caracteres no válidos')
            .nullish()
            .transform((valor) => valor || null),
    },
    ERROR_CUERPO,
);

export type DatosResena = z.infer<typeof esquemaResena>;
