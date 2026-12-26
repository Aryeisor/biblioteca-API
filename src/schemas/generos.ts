import { textoObligatorio } from './comunes.js';

// 50: el mismo límite de la columna (VARCHAR(50), migración 013).
// Los espacios repetidos se juntan: "Ciencia  ficción" se ve igual que "Ciencia ficción" en pantalla y el
// índice único los tomaría como dos géneros.
export const esquemaNombreGenero = textoObligatorio(
    'El nombre es obligatorio',
    50,
    'El nombre no puede superar 50 caracteres',
).transform((v) => v.replace(/\s+/g, ' '));
