import { z } from 'zod';
import { ERROR_CUERPO, textoFiltro, textoObligatorio } from './comunes.js';

export const esquemaNombreAutor = textoObligatorio(
    'El nombre es obligatorio',
    100,
    'El nombre no puede superar 100 caracteres',
);

// GET /autores?q=...  (busca en el nombre; ?q=a&q=b llega como arreglo y se rechaza con 400)
export const esquemaFiltroAutores = z.object({ q: textoFiltro('q') }, ERROR_CUERPO);
