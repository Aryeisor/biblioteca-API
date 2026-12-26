import { randomUUID } from 'node:crypto';
import { logger } from '../config/logger.js';
import { almacenArchivos } from '../archivos/almacen.js';
import { ANCHO_GRANDE, ANCHO_MINI, type PortadaProcesada } from './procesar.js';

// Una portada son dos archivos con la misma clave base. Solo aquí se sabe cómo se llaman.
export const archivosDe = (clave: string) => ({
    mini: `${clave}-${ANCHO_MINI}.webp`,
    grande: `${clave}-${ANCHO_GRANDE}.webp`,
});

// Devuelve la clave base, que es lo que se guarda en la base de datos. Cada portada estrena clave: su URL nunca
// cambia de contenido y el navegador puede guardarla un año.
export const guardarPortada = async (
    libroId: number,
    { mini, grande }: PortadaProcesada,
): Promise<string> => {
    const clave = `portadas/${libroId}/${randomUUID()}`;
    const archivos = archivosDe(clave);
    try {
        await almacenArchivos().guardar(archivos.mini, mini, 'image/webp');
        await almacenArchivos().guardar(archivos.grande, grande, 'image/webp');
    } catch (err) {
        // Media portada no sirve. Si limpiar también falla, importa más el error original.
        await eliminarPortada(clave).catch(() => undefined);
        throw err;
    }
    return clave;
};

export const eliminarPortada = async (clave: string): Promise<void> => {
    const { mini, grande } = archivosDe(clave);
    // Los dos a la vez: si uno falla, el otro se borra igual
    await Promise.all([almacenArchivos().eliminar(mini), almacenArchivos().eliminar(grande)]);
};

// Para cuando la respuesta ya no depende del borrado: un archivo de más no molesta a nadie, un 500 sí.
export const descartarPortada = async (clave: string | null): Promise<void> => {
    if (clave === null) return;
    try {
        await eliminarPortada(clave);
    } catch (err) {
        logger.error({ err, clave }, 'portadas: quedaron archivos sin borrar');
    }
};
