import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import pool from '../src/config/db.js';
import {
    api,
    cerrarPool,
    crearAutor,
    crearLibro,
    crearUsuarioConToken,
    limpiarTablas,
    type Sesion,
} from './helpers.js';
import type { Libro } from '../src/types/dominio.js';

after(cerrarPool);

const bearer = (s: Sesion) => ({ Authorization: `Bearer ${s.token}` });
const filas = async (usuarioId: number) =>
    (await pool.query('SELECT libro_id FROM favoritos WHERE usuario_id = $1', [usuarioId])).rows;

describe('Favoritos', () => {
    let a: Sesion, b: Sesion, admin: Sesion, biblio: Sesion;
    let l1: Libro, l2: Libro, l3: Libro;

    before(async () => {
        await limpiarTablas();
        a = await crearUsuarioConToken('Ana', 'ana@correo.com');
        b = await crearUsuarioConToken('Beto', 'beto@correo.com');
        admin = await crearUsuarioConToken('Admin', 'admin@correo.com', 'clave12345', 'admin');
        biblio = await crearUsuarioConToken('Bib', 'bib@correo.com', 'clave12345', 'bibliotecario');
        const autor = await crearAutor(admin.token, 'Autor');
        l1 = await crearLibro(admin.token, { titulo: 'Uno', autorId: autor.id, stock: 1 });
        l2 = await crearLibro(admin.token, { titulo: 'Dos', autorId: autor.id, stock: 1 });
        l3 = await crearLibro(admin.token, { titulo: 'Tres', autorId: autor.id, stock: 1 });
    });

    it('sin token: 401 en las cuatro rutas', async () => {
        assert.equal((await api.get('/favoritos')).status, 401);
        assert.equal((await api.get('/favoritos/ids')).status, 401);
        assert.equal((await api.put(`/favoritos/${l1.id}`)).status, 401);
        assert.equal((await api.delete(`/favoritos/${l1.id}`)).status, 401);
    });

    it('PUT es idempotente (204, una sola fila) y GET /favoritos lo trae con autor y géneros', async () => {
        await api.put(`/favoritos/${l1.id}`).set(bearer(a)).expect(204);
        await api.put(`/favoritos/${l1.id}`).set(bearer(a)).expect(204);
        assert.equal((await filas(a.id)).length, 1);
        const res = await api.get('/favoritos').set(bearer(a)).expect(200);
        assert.equal(res.body.data.length, 1);
        assert.equal(res.body.data[0].id, l1.id);
        assert.equal(res.body.data[0].autor, 'Autor');
        assert.deepEqual(res.body.data[0].generos, []);
        assert.equal(res.headers['cache-control'], 'private, no-store');
    });

    it('PUT: libro inexistente 404; id abc o 0, 400', async () => {
        await api.put('/favoritos/999999').set(bearer(a)).expect(404);
        await api.put('/favoritos/abc').set(bearer(a)).expect(400);
        await api.put('/favoritos/0').set(bearer(a)).expect(400);
    });

    it('DELETE quita, repetirlo da 204 y un libro inexistente también', async () => {
        await api.put(`/favoritos/${l3.id}`).set(bearer(a)).expect(204);
        await api.delete(`/favoritos/${l3.id}`).set(bearer(a)).expect(204);
        assert.equal(
            (await filas(a.id)).some((f) => f.libro_id === l3.id),
            false,
        );
        await api.delete(`/favoritos/${l3.id}`).set(bearer(a)).expect(204);
        await api.delete('/favoritos/999999').set(bearer(a)).expect(204);
    });

    it('aislamiento: B no ve los de A, no puede borrarlos ni suplantar a A por cuerpo o query', async () => {
        const lista = await api.get('/favoritos').set(bearer(b)).expect(200);
        assert.deepEqual(lista.body.data, []);

        await api.delete(`/favoritos/${l1.id}`).set(bearer(b)).expect(204);
        assert.equal(
            (await filas(a.id)).some((f) => f.libro_id === l1.id),
            true,
        );

        await api
            .put(`/favoritos/${l2.id}?usuarioId=${a.id}`)
            .set(bearer(b))
            .send({ usuarioId: a.id })
            .expect(204);
        assert.deepEqual(
            (await filas(b.id)).map((f) => f.libro_id),
            [l2.id],
        );
        assert.equal(
            (await filas(a.id)).some((f) => f.libro_id === l2.id),
            false,
        );
        await api.delete(`/favoritos/${l2.id}`).set(bearer(b)).expect(204);
    });

    it('orden (más reciente primero), paginación e ids', async () => {
        await api.put(`/favoritos/${l2.id}`).set(bearer(a)).expect(204); // A ya tenía l1
        const lista = await api.get('/favoritos').set(bearer(a)).expect(200);
        assert.deepEqual(
            lista.body.data.map((l: Libro) => l.id),
            [l2.id, l1.id],
        );
        const p2 = await api.get('/favoritos?limite=1&pagina=2').set(bearer(a)).expect(200);
        assert.deepEqual(
            p2.body.data.map((l: Libro) => l.id),
            [l1.id],
        );
        assert.equal(p2.body.paginacion.total, 2);

        const ids = await api.get('/favoritos/ids').set(bearer(a)).expect(200);
        assert.deepEqual(ids.body, { data: [l2.id, l1.id] });
        const idsB = await api.get('/favoritos/ids').set(bearer(b)).expect(200);
        assert.deepEqual(idsB.body, { data: [] });
    });

    it('bibliotecario y admin también pueden marcar', async () => {
        await api.put(`/favoritos/${l1.id}`).set(bearer(biblio)).expect(204);
        await api.put(`/favoritos/${l1.id}`).set(bearer(admin)).expect(204);
    });

    it('rechaza el favorito número 1001 pero deja repetir uno existente', async () => {
        await pool.query(
            `INSERT INTO libros (titulo, autor_id, stock)
             SELECT 'Masivo ' || n, $1, 0 FROM generate_series(1, 1000) n`,
            [l1.autor_id],
        );
        await pool.query(
            `INSERT INTO favoritos (usuario_id, libro_id)
             SELECT $1, id FROM libros WHERE titulo LIKE 'Masivo %' ORDER BY id LIMIT 1000`,
            [b.id],
        );
        const res = await api.put(`/favoritos/${l1.id}`).set(bearer(b)).expect(409);
        assert.equal(res.body.code, 'LIMITE_FAVORITOS');
        const { rows } = await pool.query(
            "SELECT id FROM libros WHERE titulo = 'Masivo 1' LIMIT 1",
        );
        await api.put(`/favoritos/${rows[0].id}`).set(bearer(b)).expect(204);
        await pool.query('DELETE FROM favoritos WHERE usuario_id = $1', [b.id]);
    });

    it('borrar el libro lo quita de la lista; borrar al usuario deja 0 filas', async () => {
        await api.delete(`/libros/${l2.id}`).set(bearer(admin)).expect(204);
        const lista = await api.get('/favoritos').set(bearer(a)).expect(200);
        assert.deepEqual(
            lista.body.data.map((l: Libro) => l.id),
            [l1.id],
        );
        await api.delete(`/usuarios/${a.id}`).set(bearer(a)).expect(204);
        assert.equal((await filas(a.id)).length, 0);
    });
});
