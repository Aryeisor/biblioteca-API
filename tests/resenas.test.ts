import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as esperar } from 'node:timers/promises';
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

after(cerrarPool);

describe('Reseñas', () => {
    let admin: Sesion;
    let ana: Sesion;
    let beto: Sesion;
    let libro: number;
    let autorId: number;

    before(async () => {
        await limpiarTablas();
        admin = await crearUsuarioConToken('Admin', 'admin@correo.com', 'clave12345', 'admin');
        ana = await crearUsuarioConToken('Ana', 'ana@correo.com');
        beto = await crearUsuarioConToken('Beto', 'beto@correo.com');
        autorId = (await crearAutor(admin.token, 'Gabo')).id;
        libro = (await crearLibro(admin.token, { titulo: 'Cien años', autorId, stock: 5 })).id;
    });

    const con = (s: Sesion) => ({ Authorization: `Bearer ${s.token}` });
    const prestar = (usuarioId: number, libroId: number, devuelto = false) =>
        pool.query(
            `INSERT INTO prestamos (usuario_id, libro_id, fecha_vencimiento, fecha_devolucion)
             VALUES ($1, $2, NOW() + INTERVAL '14 days', ${devuelto ? 'NOW()' : 'NULL'})`,
            [usuarioId, libroId],
        );
    const guardar = (s: Sesion, cuerpo: object, id = libro) =>
        api.put(`/libros/${id}/resena`).set(con(s)).send(cuerpo);
    const contarResenas = async (): Promise<number> =>
        (await pool.query<{ n: number }>('SELECT COUNT(*)::int AS n FROM resenas')).rows[0]!.n;
    const auditorias = async () =>
        (
            await pool.query(
                "SELECT actor_id, objetivo_id, detalle FROM audit_log WHERE accion = 'resena_eliminada'",
            )
        ).rows;

    it('sin token: 401 en PUT, GET propia y DELETE', async () => {
        await api.put(`/libros/${libro}/resena`).send({ puntuacion: 5 }).expect(401);
        await api.get(`/libros/${libro}/resena`).expect(401);
        await api.delete('/resenas/1').expect(401);
    });

    it('libro inexistente: 404 antes que 400 y 403', async () => {
        await guardar(ana, {}, 999999).expect(404);
        await api.get('/libros/999999/resenas').expect(404);
    });

    it('sin préstamo: 403; la propia responde 404 con code propio', async () => {
        const res = await guardar(ana, { puntuacion: 5 }).expect(403);
        assert.equal(res.body.code, 'RESENA_REQUIERE_PRESTAMO');
        const mia = await api.get(`/libros/${libro}/resena`).set(con(ana)).expect(404);
        assert.equal(mia.body.code, 'RESENA_NO_ENCONTRADA');
    });

    it('con préstamo devuelto o activo se puede; el usuarioId del body se ignora', async () => {
        await prestar(ana.id, libro, true);
        await prestar(beto.id, libro);
        await guardar(ana, { puntuacion: 4, texto: '  Bueno  ', usuarioId: beto.id }).expect(200);
        const { body } = await guardar(beto, { puntuacion: 2, texto: '' }).expect(200);
        assert.equal(body.texto, null);
        const mia = await api.get(`/libros/${libro}/resena`).set(con(ana)).expect(200);
        assert.equal(mia.body.usuario_id, ana.id);
        assert.equal(mia.body.texto, 'Bueno');
        assert.equal(mia.headers['cache-control'], 'private, no-store');
    });

    it('PUT repetido reemplaza: una fila, mismo creado_en, texto a null', async () => {
        const antes = (await api.get(`/libros/${libro}/resena`).set(con(ana))).body;
        await esperar(20);
        const { body } = await guardar(ana, { puntuacion: 5 }).expect(200);
        assert.equal(body.id, antes.id);
        assert.equal(body.puntuacion, 5);
        assert.equal(body.texto, null);
        assert.equal(body.creado_en, antes.creado_en);
        assert.ok(body.actualizado_en > antes.actualizado_en);
        assert.equal(await contarResenas(), 2);
    });

    it('validación: 400', async () => {
        for (const cuerpo of [
            {},
            { puntuacion: 0 },
            { puntuacion: 6 },
            { puntuacion: 2.5 },
            { puntuacion: '5' },
            { puntuacion: 5, texto: 'a'.repeat(1001) },
            { puntuacion: 5, texto: 'a\0b' },
        ]) {
            await guardar(ana, cuerpo).expect(400);
        }
    });

    it('listado público: recientes primero, paginado, sin email ni usuario_id', async () => {
        const res = await api.get(`/libros/${libro}/resenas?limite=1`).expect(200);
        assert.equal(res.body.paginacion.total, 2);
        assert.equal(res.body.data[0].autor_nombre, 'Beto');
        assert.ok(!('email' in res.body.data[0]));
        assert.ok(!('usuario_id' in res.body.data[0]));
        assert.notEqual(res.headers['cache-control'], 'private, no-store');
        const dos = await api.get(`/libros/${libro}/resenas?limite=1&pagina=2`).expect(200);
        assert.equal(dos.body.data[0].autor_nombre, 'Ana');
    });

    it('B no borra la de A; el admin sí y queda auditado; id inexistente 404', async () => {
        const { body } = await api.get(`/libros/${libro}/resena`).set(con(ana));
        await api.delete(`/resenas/${body.id}`).set(con(beto)).expect(403);
        assert.equal(await contarResenas(), 2);
        await api.delete(`/resenas/${body.id}`).set(con(admin)).expect(204);
        assert.deepEqual(await auditorias(), [
            {
                actor_id: admin.id,
                objetivo_id: ana.id,
                detalle: { resenaId: body.id, libroId: libro },
            },
        ]);
        await api.delete(`/resenas/${body.id}`).set(con(admin)).expect(404);
    });

    it('borrar la propia (lector o admin) no genera auditoría', async () => {
        await prestar(admin.id, libro, true);
        const propia = (await guardar(admin, { puntuacion: 3 }).expect(200)).body;
        await api.delete(`/resenas/${propia.id}`).set(con(admin)).expect(204);
        const deBeto = (await api.get(`/libros/${libro}/resena`).set(con(beto))).body;
        await api.delete(`/resenas/${deBeto.id}`).set(con(beto)).expect(204);
        assert.equal((await auditorias()).length, 1);
    });

    // Reseñas insertadas sin préstamo: con préstamo, RESTRICT impediría borrar el libro o el usuario
    it('cascada: borrar el libro o el usuario elimina sus reseñas', async () => {
        const otro = (await crearLibro(admin.token, { titulo: 'Otro', autorId })).id;
        const caro = await crearUsuarioConToken('Caro', 'caro@correo.com');
        await pool.query(
            'INSERT INTO resenas (usuario_id, libro_id, puntuacion) VALUES ($1, $2, 3), ($3, $4, 3)',
            [ana.id, otro, caro.id, libro],
        );
        await pool.query('DELETE FROM libros WHERE id = $1', [otro]);
        await pool.query('DELETE FROM usuarios WHERE id = $1', [caro.id]);
        assert.equal(await contarResenas(), 0);
    });
});
