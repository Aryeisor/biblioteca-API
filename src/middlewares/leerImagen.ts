import express, { type RequestHandler } from 'express';
import { AppError } from '../utils/AppError.js';

const TIPOS = ['image/jpeg', 'image/png', 'image/webp'];
const PESO_MAXIMO = '5mb';

// Con otro tipo, express.raw no da error: deja el cuerpo sin leer y sigue. Por eso el 415 va aparte.
// req.is devuelve null si no hay cuerpo (eso es un 400 del servicio) y false si el tipo no está en la lista.
const exigirTipo: RequestHandler = (req, _res, next) => {
    if (req.is(TIPOS) === false)
        throw new AppError(415, 'La portada debe ser JPEG, PNG o WebP', 'TIPO_NO_SOPORTADO');
    next();
};

// El Content-Type lo escribe el cliente: aquí solo filtra errores honestos. Quien decide de verdad si es una
// imagen es sharp (src/portadas/procesar.ts).
// Va DESPUÉS de auth y del límite: nadie sin permiso debe hacer que la API lea 5 MB.
export const leerImagen: RequestHandler[] = [
    exigirTipo,
    express.raw({ type: TIPOS, limit: PESO_MAXIMO }),
];
