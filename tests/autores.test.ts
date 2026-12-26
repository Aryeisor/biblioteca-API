import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
    api,
    limpiarTablas,
    cerrarPool,
    crearUsuarioConToken,
    crearAutor,
    crearLibro,
} from './helpers.js';

let token: string;
let tokenAdmin: string;

before(async () => {
    await limpiarTablas();
    ({ token } = await crearUsuarioConToken(
        'Bibliotecario',
        'biblio@correo.com',
        undefined,
        'bibliotecario',
    ));
    ({ token: tokenAdmin } = await crearUsuarioConToken(
        'Admin',
        'admin@correo.com',
        undefined,
        'admin',
    ));
});
after(cerrarPool);

// Estos tests cubren el repositorio de autores (reescrito con Drizzle en el PR 6):
// mismas respuestas HTTP que cuando usaba SQL a mano.
describe('Autores', () => {
    it('POST /autores sin body da 400', async () => {
        const res = await api.post('/autores').set('Authorization', `Bearer ${token}`);
        assert.equal(res.status, 400);
    });

    it('POST /autores crea y devuelve id, nombre y created_at (sin updated_at)', async () => {
        const res = await api
            .post('/autores')
            .set('Authorization', `Bearer ${token}`)
            .send({ nombre: 'Julio Cortázar' });
        assert.equal(res.status, 201);
        assert.equal(res.body.nombre, 'Julio Cortázar');
        assert.equal(typeof res.body.id, 'number');
        assert.ok(!Number.isNaN(Date.parse(res.body.created_at)));
        assert.equal('updated_at' in res.body, false);
    });

    it('GET /autores lista ordenado por id y GET /autores/:id da 404 si no existe', async () => {
        const a = await crearAutor(token, 'Ana');
        const b = await crearAutor(token, 'Beto');
        const lista = await api.get('/autores');
        assert.equal(lista.status, 200);
        const ids: number[] = lista.body.data.map((x: { id: number }) => x.id);
        assert.deepEqual(
            ids,
            [...ids].sort((x, y) => x - y),
        );
        assert.ok(ids.includes(a.id) && ids.includes(b.id));
        assert.equal((await api.get('/autores/999999')).status, 404);
    });

    it('PUT /autores/:id actualiza y da 404 si no existe', async () => {
        const a = await crearAutor(token, 'Nombre viejo');
        const ok = await api
            .put(`/autores/${a.id}`)
            .set('Authorization', `Bearer ${token}`)
            .send({ nombre: 'Nombre nuevo' });
        assert.equal(ok.status, 200);
        assert.equal(ok.body.nombre, 'Nombre nuevo');
        const noExiste = await api
            .put('/autores/999999')
            .set('Authorization', `Bearer ${token}`)
            .send({ nombre: 'X' });
        assert.equal(noExiste.status, 404);
    });

    it('DELETE /autores/:id da 204 y luego 404', async () => {
        const a = await crearAutor(token, 'Para borrar');
        const primero = await api
            .delete(`/autores/${a.id}`)
            .set('Authorization', `Bearer ${tokenAdmin}`);
        assert.equal(primero.status, 204);
        const segundo = await api
            .delete(`/autores/${a.id}`)
            .set('Authorization', `Bearer ${tokenAdmin}`);
        assert.equal(segundo.status, 404);
    });

    // Cubre el riesgo de Drizzle: envuelve el error de pg y errorHandler debe seguir leyendo el código 23503
    it('DELETE de un autor con libros da 409 REGISTRO_RELACIONADO', async () => {
        const a = await crearAutor(token, 'Con libros');
        await crearLibro(token, { titulo: 'Un libro', autorId: a.id });
        const res = await api
            .delete(`/autores/${a.id}`)
            .set('Authorization', `Bearer ${tokenAdmin}`);
        assert.equal(res.status, 409);
        assert.equal(res.body.code, 'REGISTRO_RELACIONADO');
    });
});

describe('Autores: búsqueda y paginación', () => {
    it('GET /autores devuelve { data, paginacion } y no expone total en las filas', async () => {
        const res = await api.get('/autores');
        assert.equal(res.status, 200);
        assert.ok(Array.isArray(res.body.data));
        assert.ok(res.body.data.every((a: object) => !('total' in a)));
        assert.equal(res.body.paginacion.pagina, 1);
        assert.equal(res.body.paginacion.limite, 20);
    });

    it('?q= busca en el nombre sin distinguir mayúsculas y pagina con el total del filtro', async () => {
        await crearAutor(token, 'Zzyzx Uno');
        await crearAutor(token, 'zzyzx dos');
        await crearAutor(token, 'Otro Nombre');
        const todos = await api.get('/autores').query({ q: 'ZZYZX' });
        assert.equal(todos.status, 200);
        assert.deepEqual(todos.body.data.map((a: { nombre: string }) => a.nombre).sort(), [
            'Zzyzx Uno',
            'zzyzx dos',
        ]);
        assert.equal(todos.body.paginacion.total, 2);

        const pagina2 = await api.get('/autores').query({ q: 'zzyzx', limite: 1, pagina: 2 });
        assert.equal(pagina2.body.data.length, 1);
        assert.deepEqual(pagina2.body.paginacion, {
            pagina: 2,
            limite: 1,
            total: 2,
            totalPaginas: 2,
        });
    });

    it('los comodines de LIKE se buscan como texto: ?q=% no devuelve todo', async () => {
        const res = await api.get('/autores').query({ q: '%' });
        assert.equal(res.status, 200);
        assert.deepEqual(res.body.data, []);
        assert.equal(res.body.paginacion.total, 0);
    });

    // La regla vive en textoObligatorio: vale también para títulos, géneros y nombres de usuario
    it('un nombre con el carácter nulo da 400 (no 500)', async () => {
        const res = await api
            .post('/autores')
            .set('Authorization', `Bearer ${token}`)
            .send({ nombre: 'Ana\0' });
        assert.equal(res.status, 400);
        assert.equal(res.body.code, 'VALIDACION_FALLIDA');
    });

    it('?q= repetido (arreglo) da 400 y limite fuera de rango da 400', async () => {
        assert.equal((await api.get('/autores?q=a&q=b')).status, 400);
        assert.equal((await api.get('/autores').query({ limite: 5000 })).status, 400);
    });
    it('GET /autores trae libros_count numércio y actualizado al borra un libro', async () => {
        const con = await crearAutor(token, 'Qwertyu con libros');
        const sin = await crearAutor(token, 'Qwertyu sin libros');
        const l1 = await crearLibro(token, {
            titulo: 'L1',
            autorId: con.id,
            isbn: '9780000000011',
        });
        await crearLibro(token, { titulo: 'L2', autorId: con.id, isbn: '9780000000028' });

        const buscar = async () => {
            const res = await api.get('/autores').query({ q: 'qwertyu' });
            assert.equal(res.status, 200);
            const porId = (id: number) => res.body.data.find((a: { id: number }) => a.id === id);
            return { con: porId(con.id), sin: porId(sin.id) };
        };

        const antes = await buscar();
        assert.equal(antes.con.libros_count, 2);
        assert.equal(antes.sin.libros_count, 0);
        assert.equal(typeof antes.con.libros_count, 'number');

        const del = await api
            .delete(`/libros/${l1.id}`)
            .set('Authorization', `Bearer ${tokenAdmin}`);
        assert.equal(del.status, 204);
        assert.equal((await buscar()).con.libros_count, 1);
    });
});

describe('Autores: la búsqueda ignora tildes', () => {
    it('?q= encuentra el nombre con o sin tildes y conserva el nombre original', async () => {
        await crearAutor(token, 'Wálter Ibáñez');
        for (const q of ['walter ibanez', 'IBÁÑEZ', 'wàlter']) {
            const res = await api.get('/autores').query({ q });
            assert.equal(res.status, 200);
            assert.deepEqual(
                res.body.data.map((a: { nombre: string }) => a.nombre),
                ['Wálter Ibáñez'],
                q,
            );
        }
    });
});
