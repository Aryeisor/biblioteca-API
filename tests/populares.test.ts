import { describe, it, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { createClient } from 'redis';
import pool from '../src/config/db.js';
import { cacheNula, usarCache, type Cache } from '../src/cache/cache.js';
import { crearCacheRedis, PREFIJO_CACHE } from '../src/cache/cacheRedis.js';
import {
    api,
    cerrarPool,
    crearAutor,
    crearLibro,
    crearUsuarioConToken,
    limpiarTablas,
} from './helpers.js';
import type { Libro, LibroPopular } from '../src/types/dominio.js';

after(cerrarPool);

const cacheMemoria = () => {
    const datos = new Map<string, string>();
    const ttls: number[] = [];
    const cache: Cache = {
        obtener: (clave) => Promise.resolve(datos.get(clave) ?? null),
        guardar: (clave, valor, ttl) => {
            datos.set(clave, valor);
            ttls.push(ttl);
            return Promise.resolve();
        },
        borrar: (clave) => {
            datos.delete(clave);
            return Promise.resolve();
        },
    };
    return { cache, datos, ttls };
};

describe('GET /libros/populares', () => {
    let usuarios: number[];
    let a: Libro, b: Libro, c: Libro;

    // dias: antigüedad del préstamo. Devuelto por defecto: el activo es único por usuario y libro.
    const prestar = (libro: Libro, usuario: number, { dias = 0, devuelto = true } = {}) =>
        pool.query(
            `INSERT INTO prestamos (libro_id, usuario_id, fecha_prestamo, fecha_devolucion)
             VALUES ($1, $2, NOW() - make_interval(days => $3::int), CASE WHEN $4 THEN NOW() END)`,
            [libro.id, usuarios[usuario], dias, devuelto],
        );

    const populares = async (query = '') => {
        const res = await api.get(`/libros/populares${query}`).expect(200);
        return res.body.data as LibroPopular[];
    };
    const resumen = (filas: LibroPopular[]) => filas.map((l) => [l.id, l.prestamos_recientes]);

    before(async () => {
        await limpiarTablas();
        const admin = await crearUsuarioConToken(
            'Admin',
            'admin@correo.com',
            'clave12345',
            'admin',
        );
        const ana = await crearUsuarioConToken('Ana', 'ana@correo.com');
        const beto = await crearUsuarioConToken('Beto', 'beto@correo.com');
        usuarios = [admin.id, ana.id, beto.id];
        const autor = await crearAutor(admin.token, 'Autor');
        const libro = (titulo: string) =>
            crearLibro(admin.token, { titulo, autorId: autor.id, stock: 1 });
        a = await libro('A');
        b = await libro('B');
        c = await libro('C');
    });

    beforeEach(async () => {
        usarCache(cacheNula);
        await pool.query('DELETE FROM prestamos');
    });

    after(() => usarCache(cacheNula));

    it('sin préstamos: data vacío', async () => {
        assert.deepEqual(await populares(), []);
    });

    it('ordena por cantidad, desempata por id y cuenta devueltos y activos', async () => {
        await prestar(c, 0);
        await prestar(b, 0);
        await prestar(a, 0);
        await prestar(a, 1);
        await prestar(a, 2, { devuelto: false });
        const filas = await populares();
        assert.deepEqual(resumen(filas), [
            [a.id, 3],
            [b.id, 1],
            [c.id, 1],
        ]);
        assert.equal(filas[0]?.autor, 'Autor');
        assert.deepEqual(filas[0]?.generos, []);
    });

    it('un préstamo de hace 40 días no cuenta; uno de hace 29 sí', async () => {
        await prestar(a, 0, { dias: 40 });
        await prestar(b, 0, { dias: 29 });
        assert.deepEqual(resumen(await populares()), [[b.id, 1]]);
    });

    it('limite recorta; 0, 21 y abc dan 400 sin Cache-Control', async () => {
        for (const libro of [a, b, c]) await prestar(libro, 0);
        assert.equal((await populares('?limite=2')).length, 2);
        assert.equal((await populares('?limite=')).length, 3);
        for (const limite of ['0', '21', 'abc']) {
            const res = await api.get(`/libros/populares?limite=${limite}`).expect(400);
            assert.equal(res.headers['cache-control'], undefined);
        }
        const ok = await api.get('/libros/populares').expect(200);
        assert.equal(ok.headers['cache-control'], 'public, max-age=60');
    });

    it('con caché: una sola clave para cualquier limite, TTL 300 y sirve lo guardado', async () => {
        const { cache, datos, ttls } = cacheMemoria();
        usarCache(cache);
        await prestar(a, 0);
        await prestar(b, 0);
        assert.equal((await populares('?limite=1')).length, 1);
        await prestar(b, 1);
        // Se guardó el Top completo (no el recorte) y el préstamo nuevo todavía no se ve
        assert.deepEqual(resumen(await populares('?limite=5')), [
            [a.id, 1],
            [b.id, 1],
        ]);
        assert.deepEqual([...datos.keys()], ['populares:v2']);
        assert.deepEqual(ttls, [300]);

        usarCache(cacheNula);
        assert.deepEqual(resumen(await populares()), [
            [b.id, 2],
            [a.id, 1],
        ]);
    });

    it('contenido corrupto en la caché: responde desde la base', async () => {
        await prestar(a, 0);
        for (const basura of ['no es json', '{"data":1}']) {
            const { cache, datos } = cacheMemoria();
            datos.set('populares:v2', basura);
            usarCache(cache);
            assert.deepEqual(resumen(await populares()), [[a.id, 1]]);
        }
    });

    it('falla abierta: caché que lanza error', async () => {
        await prestar(a, 0);
        const fallo = () => Promise.reject(new Error('Redis caído'));
        usarCache({ obtener: fallo, guardar: fallo, borrar: fallo });
        assert.deepEqual(resumen(await populares()), [[a.id, 1]]);
    });

    it('falla abierta: caché colgada', { timeout: 5000 }, async () => {
        await prestar(a, 0);
        const colgada = () => new Promise<never>(() => {});
        usarCache({ obtener: colgada, guardar: colgada, borrar: colgada });
        assert.deepEqual(resumen(await populares()), [[a.id, 1]]);
    });
});

const REDIS_URL = process.env.REDIS_URL;

describe('Caché en Redis', { skip: REDIS_URL ? false : 'REDIS_URL no está definida' }, () => {
    it('guarda con prefijo y TTL, y lee lo guardado', async () => {
        const cliente = createClient({ url: REDIS_URL });
        await cliente.connect();
        const clave = `test:${process.pid}`;
        try {
            const cache = crearCacheRedis(cliente);
            assert.equal(await cache.obtener(clave), null);
            await cache.guardar(clave, 'hola', 30);
            assert.equal(await cache.obtener(clave), 'hola');
            const ttl = await cliente.ttl(`${PREFIJO_CACHE}${clave}`);
            assert.ok(ttl > 0 && ttl <= 30);
        } finally {
            await cliente.del(`${PREFIJO_CACHE}${clave}`);
            await cliente.close();
        }
    });
});
