import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { PoolClient } from 'pg';
import { cerrarPool } from './helpers.js';
import pool from '../src/config/db.js';
import { enTransaccion } from '../src/utils/transaccion.js';

// Corta la conexión desde el lado de la base, como al suspenderse, y espera a que el cliente se entere
const cortar = async (client: PoolClient, antes = () => {}): Promise<void> => {
    const { rows } = await client.query<{ pid: number }>('SELECT pg_backend_pid() AS pid');
    // events.once no sirve: también escucha "error" y taparía justo lo que se prueba
    const cortada = new Promise<void>((listo) => client.once('end', listo));
    const otra = await pool.connect();
    try {
        antes();
        await otra.query('SELECT pg_terminate_backend($1)', [rows[0]?.pid]);
        await cortada;
    } finally {
        otra.release();
    }
};

const sigueRespondiendo = async () => {
    const { rows } = await pool.query<{ uno: number }>('SELECT 1 AS uno');
    assert.equal(rows[0]?.uno, 1);
};

// Sin oyente, el evento "error" de la conexión terminaría el proceso: aquí el test falla por excepción sin atender
describe('La base corta una conexión', () => {
    after(cerrarPool);

    it('en reposo: se descarta y la siguiente consulta usa otra', async () => {
        const client = await pool.connect();
        await cortar(client, () => client.release());
        await sigueRespondiendo();
    });

    it('en mitad de una transacción: falla esa operación, no la API', async () => {
        await assert.rejects(
            enTransaccion(async (client) => {
                await cortar(client);
                await client.query('SELECT 1');
            }),
        );
        await sigueRespondiendo();
    });
});
