import { access, constants, mkdir } from 'node:fs/promises';
import app from './app.js';
import pool from './config/db.js';
import { config } from './config/env.js';
import { logger } from './config/logger.js';
import { estaApagando, marcarApagando } from './config/estado.js';
import { conectarRedis, cerrarRedis } from './config/redis.js';
import { usarAlmacenLimites } from './middlewares/rateLimit.js';
import { crearAlmacenRedis } from './limites/almacenRedis.js';
import { usarCache } from './cache/cache.js';
import { crearCacheRedis } from './cache/cacheRedis.js';
import { usarAlmacenArchivos } from './archivos/almacen.js';
import { crearAlmacenDisco } from './archivos/almacenDisco.js';
import { crearAlmacenS3 } from './archivos/almacenS3.js';

const PORT = config.port;
// Si las peticiones en curso no terminan en este tiempo, se fuerza la salida
const TIEMPO_MAXIMO_APAGADO_MS = 10_000;

// Comprobar la base antes de abrir el puerto: sin base, la API no sirve y es mejor no arrancar
try {
    await pool.query('SELECT 1');
    logger.info('conectado a la base de datos');
} catch (error) {
    logger.fatal({ err: error }, 'no se pudo conectar a la base de datos');
    process.exit(1);
}

// Redis guarda los contadores del rate limiting (así todas las instancias comparten el mismo límite) y la
// caché de libros populares. Sin REDIS_URL: contadores en memoria (solo una instancia) y sin caché.
try {
    const redis = await conectarRedis();
    if (redis) {
        usarAlmacenLimites(crearAlmacenRedis(redis));
        usarCache(crearCacheRedis(redis));
        logger.info('rate limiting y caché en Redis');
    } else {
        logger.warn(
            'REDIS_URL no definida: rate limiting en memoria (válido con una sola instancia) y sin caché',
        );
    }
} catch (error) {
    logger.fatal({ err: error }, 'no se pudo conectar a Redis');
    process.exit(1);
}

// Mejor no arrancar que descubrir en la primera subida que la carpeta es de otro usuario (pasa con los
// volúmenes) o que la credencial del almacén no sirve.
try {
    if (config.s3Bucket) {
        const almacen = crearAlmacenS3(config.s3Bucket);
        await almacen.comprobar();
        usarAlmacenArchivos(almacen);
        logger.info({ bucket: config.s3Bucket, url: config.archivosUrl }, 'portadas en S3');
    } else {
        await mkdir(config.archivosDir, { recursive: true });
        await access(config.archivosDir, constants.W_OK);
        usarAlmacenArchivos(crearAlmacenDisco(config.archivosDir));
        // La dirección se ve al arrancar: sin ARCHIVOS_URL apunta a localhost y fuera de tu equipo no se vería ninguna
        logger.info({ carpeta: config.archivosDir, url: config.archivosUrl }, 'portadas en disco');
    }
} catch (error) {
    logger.fatal({ err: error }, 'no se pueden guardar portadas: revisa S3_BUCKET o ARCHIVOS_DIR');
    process.exit(1);
}

const server = app.listen(PORT, () => {
    logger.info(`escuchando en el puerto ${PORT}`);
});

const apagar = (señal: string): void => {
    // Una segunda señal (ej. Ctrl+C dos veces) no repite el apagado
    if (estaApagando()) return;

    // 1. /health/ready empieza a responder 503
    marcarApagando();
    logger.info({ señal }, 'señal recibida: iniciando apagado');

    // Seguro: si algo se cuelga, salir igual. unref() evita que este temporizador mantenga vivo el proceso
    setTimeout(() => {
        logger.fatal(`apagado forzado: no terminó en ${TIEMPO_MAXIMO_APAGADO_MS} ms`);
        process.exit(1);
    }, TIEMPO_MAXIMO_APAGADO_MS).unref();

    // 2. Dejar de aceptar conexiones nuevas y esperar a que terminen las peticiones en curso
    server.close(async (err) => {
        if (err) {
            logger.error({ err }, 'error al cerrar el servidor HTTP');
            process.exit(1);
        }
        logger.info('servidor HTTP cerrado: no quedan peticiones en curso');

        // 3. Cerrar Redis y el pool de la base (después del servidor: las últimas peticiones aún los usan)
        await cerrarRedis();
        try {
            await pool.end();
            logger.info('pool de la base de datos cerrado');
        } catch (error) {
            logger.error({ err: error }, 'error al cerrar el pool de la base de datos');
            process.exit(1);
        }

        logger.info('apagado completo');
        process.exit(0);
    });
    // server.close() espera también a las conexiones keep-alive inactivas: cerrarlas ya (las que tienen una petición en curso terminan)
    server.closeIdleConnections();
};

process.on('SIGTERM', () => apagar('SIGTERM')); // lo que envía Docker en `docker stop`
process.on('SIGINT', () => apagar('SIGINT')); // Ctrl+C en tu terminal
