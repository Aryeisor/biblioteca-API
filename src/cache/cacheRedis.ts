import type { ClienteRedis } from '../config/redis.js';
import type { Cache } from './cache.js';

// En Redis las claves comparten servidor con los contadores del rate limiting (rl:).
export const PREFIJO_CACHE = 'cache:';

export const crearCacheRedis = (cliente: ClienteRedis): Cache => ({
    obtener: (clave) => cliente.get(`${PREFIJO_CACHE}${clave}`),
    guardar: async (clave, valor, ttlSegundos) => {
        await cliente.set(`${PREFIJO_CACHE}${clave}`, valor, {
            expiration: { type: 'EX', value: ttlSegundos },
        });
    },
    borrar: async (clave) => {
        await cliente.del(`${PREFIJO_CACHE}${clave}`);
    },
});
