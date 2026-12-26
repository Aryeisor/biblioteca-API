import { config } from '../config/env.js';
import type { Portada } from '../types/dominio.js';
import { archivosDe } from './archivos.js';

// La base guarda la clave; la API entrega las direcciones. Este es el único lugar que hace la conversión: lo
// usan todas las consultas que devuelven un libro, para que ninguna se quede con otra forma.
const urlsPortada = (clave: string): Portada => {
    const { mini, grande } = archivosDe(clave);
    return { mini: `${config.archivosUrl}/${mini}`, grande: `${config.archivosUrl}/${grande}` };
};

// Genérico: conserva las demás columnas de la fila (total, prestamos_recientes, descripcion...).
export const conPortada = <T extends { portada: string | null }>(
    fila: T,
): Omit<T, 'portada'> & { portada: Portada | null } => ({
    ...fila,
    portada: fila.portada === null ? null : urlsPortada(fila.portada),
});
