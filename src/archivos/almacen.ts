// Dónde se guardan los archivos subidos. El servicio solo conoce esta forma: no sabe si detrás hay una
// carpeta o S3 (mismo patrón que cache.ts y limites/almacen.ts).
//
// La clave identifica al archivo ("portadas/12/3f9c...-300.webp") y es lo que se guarda en la base: no es una
// ruta del disco ni una URL, así no cambia al mudarse a S3.

export type AlmacenArchivos = {
    guardar: (clave: string, datos: Buffer, tipo: string) => Promise<void>;
    // Borrar algo que no existe no es un error (en S3 tampoco lo es)
    eliminar: (clave: string) => Promise<void>;
};

// A diferencia de la caché, aquí no hay un "nulo" por defecto: descartar el archivo de alguien en silencio
// sería peor que fallar.
const sinConfigurar = (): Promise<never> =>
    Promise.reject(new Error('El almacén de archivos no está configurado'));

let actual: AlmacenArchivos = { guardar: sinConfigurar, eliminar: sinConfigurar };

export const almacenArchivos = (): AlmacenArchivos => actual;

// Devuelve el anterior para poder restaurarlo (los tests lo usan).
export const usarAlmacenArchivos = (nuevo: AlmacenArchivos): AlmacenArchivos => {
    const anterior = actual;
    actual = nuevo;
    return anterior;
};
