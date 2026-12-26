// El servicio solo conoce esta forma: no sabe si detrás hay Redis o nada.
// La caché es una optimización, nunca un requisito: quien la usa debe tolerar que falle.

export type Cache = {
    obtener: (clave: string) => Promise<string | null>;
    guardar: (clave: string, valor: string, ttlSegundos: number) => Promise<void>;
    borrar: (clave: string) => Promise<void>;
};

// Aquí y no en el servicio: db/e2e.ts la borra al re-sembrar.
// v2 (agrega portada): si cambia la forma del dato, subir la versión para que el código nuevo no lea la caché vieja.
export const CLAVE_POPULARES = 'populares:v2';

// Por defecto (sin REDIS_URL): no guarda nada y todo se lee de la base.
export const cacheNula: Cache = {
    obtener: () => Promise.resolve(null),
    guardar: () => Promise.resolve(),
    borrar: () => Promise.resolve(),
};

let actual: Cache = cacheNula;

export const cache = (): Cache => actual;

// Devuelve la anterior para poder restaurarla (los tests lo usan).
export const usarCache = (nueva: Cache): Cache => {
    const anterior = actual;
    actual = nueva;
    return anterior;
};
