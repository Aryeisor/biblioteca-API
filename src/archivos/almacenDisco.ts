import { randomUUID } from 'node:crypto';
import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { AlmacenArchivos } from './almacen.js';

// Guarda los archivos en una carpeta. Sirve con UNA sola instancia y un disco que sobreviva a los
// despliegues; si falta cualquiera de las dos cosas, toca S3 (almacenS3.ts).
// `tipo` se ignora: en disco lo deduce express.static por la extensión.
export const crearAlmacenDisco = (carpeta: string): AlmacenArchivos => {
    const raiz = path.resolve(carpeta);

    // Las claves las genera la API, nunca el cliente. Esto es la segunda barrera: si un error futuro dejara
    // pasar "../../.env", falla aquí en vez de escribir o borrar fuera de la carpeta.
    const rutaDe = (clave: string): string => {
        const ruta = path.resolve(raiz, clave);
        if (!ruta.startsWith(raiz + path.sep)) throw new Error('Clave de archivo inválida');
        return ruta;
    };

    return {
        // Se escribe con otro nombre y al final se renombra: nadie puede leer un archivo a medias, aunque el
        // proceso se corte. Renombrar dentro de la misma carpeta es una sola operación del sistema.
        guardar: async (clave, datos) => {
            const ruta = rutaDe(clave);
            const temporal = `${ruta}.${randomUUID()}.tmp`;
            await mkdir(path.dirname(ruta), { recursive: true });
            try {
                await writeFile(temporal, datos);
                await rename(temporal, ruta);
            } catch (err) {
                await rm(temporal, { force: true });
                throw err;
            }
        },
        // force: si no existe, no falla
        eliminar: async (clave) => {
            await rm(rutaDe(clave), { force: true });
        },
    };
};
