import { describe, it, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { readdir, rm } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { almacenArchivos, usarAlmacenArchivos } from '../src/archivos/almacen.js';
import { crearAlmacenDisco } from '../src/archivos/almacenDisco.js';
import { cacheNula, usarCache } from '../src/cache/cache.js';
import pool from '../src/config/db.js';
import { config } from '../src/config/env.js';
import { cambiarPortada } from '../src/repositories/libros_repositories.js';
import type { Libro } from '../src/types/dominio.js';
import {
    api,
    cerrarPool,
    crearAutor,
    crearLibro,
    crearUsuarioConToken,
    limpiarTablas,
} from './helpers.js';

// Estos tests borran la carpeta: nunca debe ser la de desarrollo
if (!config.archivosDir.endsWith('-test'))
    throw new Error(
        `ARCHIVOS_DIR debe terminar en "-test" (valor actual: "${config.archivosDir}"). Revisa .env.test.example`,
    );

const imagen = (background: string, ancho = 600, alto = 900) =>
    sharp({ create: { width: ancho, height: alto, channels: 3, background } })
        .jpeg()
        .toBuffer();

describe('Portadas de los libros', () => {
    let token: string;
    let tokenAdmin: string;
    let tokenLector: string;
    let autorId: number;
    let libro: Libro;
    let roja: Buffer;
    let azul: Buffer;

    before(async () => {
        await limpiarTablas();
        usarAlmacenArchivos(crearAlmacenDisco(config.archivosDir));
        ({ token } = await crearUsuarioConToken('B', 'b@correo.com', undefined, 'bibliotecario'));
        ({ token: tokenAdmin } = await crearUsuarioConToken('A', 'a@c.com', undefined, 'admin'));
        ({ token: tokenLector } = await crearUsuarioConToken('L', 'l@correo.com'));
        ({ id: autorId } = await crearAutor(token, 'Autora'));
        [roja, azul] = await Promise.all([imagen('red'), imagen('blue')]);
    });

    beforeEach(async () => {
        await rm(config.archivosDir, { recursive: true, force: true });
        libro = await crearLibro(token, { titulo: 'Libro', autorId });
    });

    after(async () => {
        await rm(config.archivosDir, { recursive: true, force: true });
        await cerrarPool();
    });

    const subir = (datos: Buffer, { id = libro.id, t = token, tipo = 'image/jpeg' } = {}) =>
        api
            .put(`/libros/${id}/portada`)
            .set('Authorization', `Bearer ${t}`)
            .set('Content-Type', tipo)
            .send(datos);
    const quitar = (id = libro.id, t = token) =>
        api.delete(`/libros/${id}/portada`).set('Authorization', `Bearer ${t}`);
    const archivos = (id = libro.id) =>
        readdir(path.join(config.archivosDir, 'portadas', String(id))).catch(() => []);
    // De la dirección completa a la ruta que entiende supertest
    const ruta = (url: string) => new URL(url).pathname;

    it('sube la portada y las dos direcciones entregan la imagen', async () => {
        assert.equal(libro.portada, null);
        const res = await subir(roja);
        assert.equal(res.status, 200);
        assert.equal(res.body.titulo, 'Libro');
        const { mini, grande } = res.body.portada;
        assert.ok(mini.startsWith(`${config.archivosUrl}/portadas/${libro.id}/`));

        for (const [url, ancho] of [
            [mini, 300],
            [grande, 600],
        ] as const) {
            const archivo = await api.get(ruta(url)).expect(200);
            assert.equal(archivo.headers['content-type'], 'image/webp');
            assert.equal(archivo.headers['cache-control'], 'public, max-age=31536000, immutable');
            // Sin esto el navegador no la muestra en el frontend
            assert.equal(archivo.headers['cross-origin-resource-policy'], 'cross-origin');
            assert.equal((await sharp(archivo.body).metadata()).width, ancho);
        }
        // ...y el resto de la API sigue cerrado
        const detalle = await api.get(`/libros/${libro.id}`);
        assert.equal(detalle.headers['cross-origin-resource-policy'], 'same-origin');
        assert.deepEqual(detalle.body.portada, { mini, grande });
    });

    it('todos los listados traen la portada con la misma forma', async () => {
        const { portada } = (await subir(roja)).body;
        const auth = ['Authorization', `Bearer ${tokenLector}`] as const;
        const { body: yo } = await api.get('/auth/me').set(...auth);
        await api.put(`/favoritos/${libro.id}`).set(...auth);
        await pool.query(
            'INSERT INTO prestamos (libro_id, usuario_id, fecha_devolucion) VALUES ($1, $2, NOW())',
            [libro.id, yo.id],
        );
        for (const url of ['/libros?limite=100', '/libros/populares', '/favoritos']) {
            const { body } = await api.get(url).set(...auth);
            const fila = body.data.find((l: Libro) => l.id === libro.id);
            assert.deepEqual(fila.portada, portada, url);
        }
    });

    it('los préstamos traen la portada del libro, o null si no tiene', async () => {
        const conStock = await crearLibro(token, { titulo: 'Prestado', autorId, stock: 1 });
        const { portada } = (await subir(roja, { id: conStock.id })).body;
        const auth = ['Authorization', `Bearer ${token}`] as const;

        const prestado = await api
            .post('/prestamos')
            .set(...auth)
            .send({ libroId: conStock.id })
            .expect(201);
        assert.deepEqual(prestado.body.portada, portada);
        const { id } = prestado.body;
        const lista = await api.get(`/prestamos?libroId=${conStock.id}`).set(...auth);
        assert.deepEqual(lista.body.data[0].portada, portada);
        const uno = await api.get(`/prestamos/${id}`).set(...auth);
        assert.deepEqual(uno.body.portada, portada);

        await quitar(conStock.id);
        const devuelto = await api
            .patch(`/prestamos/${id}/devolver`)
            .set(...auth)
            .expect(200);
        assert.equal(devuelto.body.portada, null);
        const vacia = await api.get(`/prestamos?libroId=${conStock.id}`).set(...auth);
        assert.equal(vacia.body.data[0].portada, null);
    });

    it('cambiarla estrena dirección y borra los archivos anteriores', async () => {
        const primera = (await subir(roja)).body.portada;
        const segunda = (await subir(azul)).body.portada;
        assert.notEqual(primera.mini, segunda.mini);
        assert.equal((await archivos()).length, 2);
        const vieja = await api.get(ruta(primera.mini));
        assert.equal(vieja.status, 404);
        assert.equal(vieja.headers['cache-control'], 'no-store');
    });

    it('varias subidas a la vez al mismo libro no dejan archivos sueltos', async () => {
        const respuestas = await Promise.all([roja, azul, roja, azul].map((i) => subir(i)));
        assert.deepEqual(
            respuestas.map((r) => r.status),
            [200, 200, 200, 200],
        );
        const { portada } = (await api.get(`/libros/${libro.id}`)).body;
        const esperados = [portada.mini, portada.grande].map((u: string) => path.basename(u));
        assert.deepEqual((await archivos()).sort(), esperados.sort());
    });

    // Directo al repositorio: por HTTP casi nunca coinciden en el mismo instante y el test pasaría sin el bloqueo
    it('cada cambio simultáneo recibe una clave anterior distinta (FOR UPDATE)', async () => {
        const claves = Array.from({ length: 8 }, (_, i) => `portadas/prueba/${i}`);
        const anteriores = await Promise.all(claves.map((c) => cambiarPortada(libro.id, c)));
        assert.equal(new Set(anteriores.map((a) => a?.portada)).size, claves.length);
    });

    it('editar el libro conserva la portada', async () => {
        const { portada } = (await subir(roja)).body;
        const res = await api
            .put(`/libros/${libro.id}`)
            .set('Authorization', `Bearer ${token}`)
            .send({ titulo: 'Otro título', autorId });
        assert.deepEqual(res.body.portada, portada);
    });

    it('quitarla borra los archivos y se puede repetir (204); sin libro, 404', async () => {
        await subir(roja);
        assert.equal((await quitar()).status, 204);
        assert.deepEqual(await archivos(), []);
        assert.equal((await api.get(`/libros/${libro.id}`)).body.portada, null);
        assert.equal((await quitar()).status, 204);
        assert.equal((await quitar(999999)).status, 404);
    });

    it('borrar el libro borra sus archivos', async () => {
        await subir(roja);
        await api
            .delete(`/libros/${libro.id}`)
            .set('Authorization', `Bearer ${tokenAdmin}`)
            .expect(204);
        assert.deepEqual(await archivos(), []);
    });

    it('un libro que no existe da 404 y no guarda nada', async () => {
        assert.equal((await subir(roja, { id: 999999 })).status, 404);
        assert.deepEqual(await archivos(999999), []);
    });

    it('400 si falta la imagen, no es válida o es pequeña; 415 si el tipo no se acepta', async () => {
        const casos: [Buffer, string, number, string][] = [
            [Buffer.alloc(0), 'image/jpeg', 400, 'PORTADA_INVALIDA'],
            [Buffer.from('no soy una imagen'), 'image/png', 400, 'PORTADA_INVALIDA'],
            [await imagen('red', 200, 300), 'image/jpeg', 400, 'PORTADA_PEQUENA'],
            [Buffer.from('<svg/>'), 'image/svg+xml', 415, 'TIPO_NO_SOPORTADO'],
            [Buffer.from('{}'), 'application/json', 415, 'TIPO_NO_SOPORTADO'],
        ];
        for (const [datos, tipo, status, code] of casos) {
            const res = await subir(datos, { tipo });
            assert.deepEqual([res.status, res.body.code], [status, code], tipo);
        }
        assert.deepEqual(await archivos(), []);
    });

    it('más de 30 cambios por minuto del mismo usuario dan 429', async () => {
        for (let i = 0; i < 30; i++) assert.equal((await quitar()).status, 204);
        const res = await subir(roja);
        assert.equal(res.status, 429);
        assert.equal(res.body.code, 'DEMASIADAS_PETICIONES');
        assert.equal((await quitar(libro.id, tokenAdmin)).status, 204); // el límite es por usuario
    });

    it('más de 5 MB da 413 con mensaje en español', async () => {
        const res = await subir(Buffer.alloc(5 * 1024 * 1024 + 1));
        assert.equal(res.status, 413);
        assert.equal(res.body.code, 'CUERPO_DEMASIADO_GRANDE');
    });

    it('sin sesión 401 y lector 403, antes de mirar la imagen', async () => {
        // Un tipo no aceptado: si la imagen se mirara antes que el rol, daría 415
        assert.equal((await api.put(`/libros/${libro.id}/portada`)).status, 401);
        const svg = { t: tokenLector, tipo: 'image/svg+xml' };
        assert.equal((await subir(Buffer.from('<svg/>'), svg)).status, 403);
        assert.equal((await quitar(libro.id, tokenLector)).status, 403);
    });

    it('si la base falla, borra los archivos nuevos y conserva la portada anterior', async () => {
        const { portada } = (await subir(roja)).body;
        // Una regla temporal que solo hace fallar el UPDATE de la portada
        await pool.query(
            'ALTER TABLE libros ADD CONSTRAINT prueba_falla CHECK (portada IS NULL) NOT VALID',
        );
        try {
            assert.equal((await subir(azul)).status, 500);
        } finally {
            await pool.query('ALTER TABLE libros DROP CONSTRAINT prueba_falla');
        }
        assert.equal((await archivos()).length, 2);
        assert.deepEqual((await api.get(`/libros/${libro.id}`)).body.portada, portada);
    });

    it('si no se pueden borrar los archivos viejos, la subida responde bien igual', async () => {
        await subir(roja);
        const anterior = usarAlmacenArchivos({
            ...almacenArchivos(),
            eliminar: () => Promise.reject(new Error('sin permiso')),
        });
        try {
            assert.equal((await subir(azul)).status, 200);
        } finally {
            usarAlmacenArchivos(anterior);
        }
    });

    it('cambiar la portada o renombrar un género borra la caché de populares', async () => {
        const borradas: string[] = [];
        usarCache({
            ...cacheNula,
            borrar: async (clave) => void borradas.push(clave),
        });
        try {
            await subir(roja);
            await quitar();
            await quitar(); // ya no tenía: no hay nada que olvidar
            assert.equal(borradas.length, 2);

            const { body } = await api.get('/generos');
            const { id, nombre } = body.data[0];
            await api
                .put(`/generos/${id}`)
                .set('Authorization', `Bearer ${token}`)
                .send({ nombre })
                .expect(200);
            assert.equal(borradas.length, 3);
        } finally {
            usarCache(cacheNula);
        }
    });

    it('/archivos no lista carpetas ni sale de la suya', async () => {
        await subir(roja);
        for (const url of ['/archivos', '/archivos/portadas/', '/archivos/..%2f.env.test']) {
            const res = await api.get(url);
            assert.ok(res.status === 404 || res.status === 403, `${url}: ${res.status}`);
        }
    });
});
