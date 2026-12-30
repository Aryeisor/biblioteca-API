import pg from 'pg';
import { config } from './env.js';
import { logger } from './logger.js';

const pool = new pg.Pool({
    host: config.db.host,
    port: config.db.port,
    user: config.db.user,
    password: config.db.password,
    database: config.db.name,
});

// La base puede cortar una conexión (se reinicia o se suspende). El pool la descarta y abre otra, pero en Node un
// evento "error" sin oyente cierra el proceso. Va en cada conexión y no solo en el pool: pg deja de escuchar las
// que están prestadas (pool.connect), así que un corte en mitad de una transacción cerraría la API.
pool.on('connect', (client) => {
    client.on('error', (err) => logger.warn({ err }, 'la base cortó una conexión'));
});
// Si estaba en reposo, el pool repite aquí el mismo aviso, que ya quedó en el log
pool.on('error', () => undefined);

export default pool;
