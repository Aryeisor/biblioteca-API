import { describe, it, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import pool from '../src/config/db.js';
import {
    api,
    limpiarTablas,
    cerrarPool,
    crearAutor,
    crearLibro,
    crearUsuarioConToken,
} from './helpers.js';

after(cerrarPool);

describe('GET /generos', () => {
    it('es público y trae la lista sembrada como { data }, con id y nombre', async () => {
        const res = await api.get('/generos');
        assert.equal(res.status, 200);
        assert.ok(Array.isArray(res.body.data));
        assert.ok(res.body.data.length >= 8);
        for (const g of res.body.data) {
            assert.equal(typeof g.id, 'number');
            assert.equal(typeof g.nombre, 'string');
            assert.equal(typeof g.libros_count, 'number');
        }
    });

    it('viene ordenada por nombre', async () => {
        const { body } = await api.get('/generos');
        const nombres: string[] = body.data.map((g: { nombre: string }) => g.nombre);
        // "Cuento" < "Poesía" en cualquier colación; comparar contra sort() de JS no es fiable con tildes
        assert.ok(nombres.indexOf('Cuento') < nombres.indexOf('Poesía'));
        assert.ok(nombres.indexOf('Clásicos') < nombres.indexOf('Ensayo'));
    });
});

describe('CRUD de géneros', () => {
    let token: string;
    let tokenAdmin: string;
    let tokenLector: string;

    before(async () => {
        await limpiarTablas();
        ({ token } = await crearUsuarioConToken('B', 'b@correo.com', undefined, 'bibliotecario'));
        ({ token: tokenAdmin } = await crearUsuarioConToken(
            'A',
            'a@correo.com',
            undefined,
            'admin',
        ));
        ({ token: tokenLector } = await crearUsuarioConToken('L', 'l@correo.com'));
    });

    // limpiarTablas no toca los géneros sembrados: cada test usa el prefijo "Zz" y aquí se borran.
    afterEach(async () => {
        await pool.query('DELETE FROM libros');
        await pool.query("DELETE FROM generos WHERE nombre ILIKE 'zz%'");
    });

    const crear = (nombre: unknown, t = token) =>
        api.post('/generos').set('Authorization', `Bearer ${t}`).send({ nombre });

    it('crea, recorta espacios y aparece en la lista con 0 libros', async () => {
        const res = await crear('  Zz Terror  ');
        assert.equal(res.status, 201);
        assert.deepEqual(res.body, { id: res.body.id, nombre: 'Zz Terror' });
        const { body } = await api.get('/generos');
        const fila = body.data.find((g: { id: number }) => g.id === res.body.id);
        assert.deepEqual(fila, { id: res.body.id, nombre: 'Zz Terror', libros_count: 0 });
    });

    it('un nombre vacío, ausente o de más de 50 caracteres da 400', async () => {
        for (const nombre of [undefined, '', '   ', 'z'.repeat(51), 'Zz\0'])
            assert.equal((await crear(nombre)).status, 400);
    });

    it('un nombre repetido da 409, sin distinguir mayúsculas, tildes ni espacios repetidos', async () => {
        await crear('Zz Poesía').expect(201);
        for (const nombre of ['Zz Poesía', 'ZZ POESÍA', 'zz poesia', 'Zz   Poesía']) {
            const res = await crear(nombre);
            assert.equal(res.status, 409);
            assert.equal(res.body.code, 'REGISTRO_DUPLICADO');
        }
    });

    it('renombra: el libro muestra el nombre nuevo', async () => {
        const { body: genero } = await crear('Zz Viejo');
        const autor = await crearAutor(token, 'Autora');
        const libro = await crearLibro(token, { titulo: 'Libro', autorId: autor.id });
        await api
            .put(`/libros/${libro.id}`)
            .set('Authorization', `Bearer ${token}`)
            .send({ titulo: 'Libro', autorId: autor.id, generoIds: [genero.id] })
            .expect(200);
        const res = await api
            .put(`/generos/${genero.id}`)
            .set('Authorization', `Bearer ${token}`)
            .send({ nombre: 'Zz Nuevo' });
        assert.equal(res.status, 200);
        const { body } = await api.get(`/libros/${libro.id}`);
        assert.deepEqual(body.generos, [{ id: genero.id, nombre: 'Zz Nuevo' }]);

        const lista = await api.get('/generos');
        const fila = lista.body.data.find((g: { id: number }) => g.id === genero.id);
        assert.equal(fila.libros_count, 1);

        // Con libros no se borra
        const borrar = await api
            .delete(`/generos/${genero.id}`)
            .set('Authorization', `Bearer ${tokenAdmin}`);
        assert.equal(borrar.status, 409);
        assert.equal(borrar.body.code, 'REGISTRO_RELACIONADO');
    });

    it('corregir solo una tilde o una mayúscula del propio nombre se permite', async () => {
        const { body: genero } = await crear('zz ficcion');
        const res = await api
            .put(`/generos/${genero.id}`)
            .set('Authorization', `Bearer ${token}`)
            .send({ nombre: 'Zz Ficción' });
        assert.equal(res.status, 200);
        assert.equal(res.body.nombre, 'Zz Ficción');
    });

    it('renombrar a un nombre que ya usa otro género da 409 y no cambia nada', async () => {
        await crear('Zz Ocupado').expect(201);
        const { body: genero } = await crear('Zz Libre');
        const res = await api
            .put(`/generos/${genero.id}`)
            .set('Authorization', `Bearer ${token}`)
            .send({ nombre: 'zz ocupado' });
        assert.equal(res.status, 409);
        assert.equal(res.body.code, 'REGISTRO_DUPLICADO');
        const { body } = await api.get('/generos');
        const fila = body.data.find((g: { id: number }) => g.id === genero.id);
        assert.equal(fila.nombre, 'Zz Libre');
    });

    it('sin libros se borra (204) y después da 404', async () => {
        const { body: genero } = await crear('Zz Borrar');
        const borrar = () =>
            api.delete(`/generos/${genero.id}`).set('Authorization', `Bearer ${tokenAdmin}`);
        assert.equal((await borrar()).status, 204);
        assert.equal((await borrar()).status, 404);
        const put = await api
            .put(`/generos/${genero.id}`)
            .set('Authorization', `Bearer ${token}`)
            .send({ nombre: 'Zz Nada' });
        assert.equal(put.status, 404);
    });

    it('permisos: sin sesión 401, lector 403 y solo el admin borra', async () => {
        assert.equal((await api.post('/generos').send({ nombre: 'Zz' })).status, 401);
        assert.equal((await crear('Zz', tokenLector)).status, 403);
        const { body: genero } = await crear('Zz Permisos');
        const res = await api
            .delete(`/generos/${genero.id}`)
            .set('Authorization', `Bearer ${token}`);
        assert.equal(res.status, 403);
    });
});
