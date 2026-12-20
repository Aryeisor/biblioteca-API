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

after(cerrarPool);

const CEROS = { '1': 0, '2': 0, '3': 0, '4': 0, '5': 0 };

describe('Libros: resenas_resumen en el detalle', () => {
    let admin: Sesion;
    let usuarios: Sesion[];
    let autorId: number;

    const con = (s: Sesion) => ({ Authorization: `Bearer ${s.token}` });
    const nuevoLibro = async (titulo: string) =>
        (await crearLibro(admin.token, { titulo, autorId, stock: 5 })).id;
    // Directo a la base: se salta la regla del préstamo (no es lo que se prueba aquí)
    const resenar = (usuarioId: number, libroId: number, puntuacion: number) =>
        pool.query('INSERT INTO resenas (usuario_id, libro_id, puntuacion) VALUES ($1, $2, $3)', [
            usuarioId,
            libroId,
            puntuacion,
        ]);
    const resumen = async (libroId: number) =>
        (await api.get(`/libros/${libroId}`).expect(200)).body.resenas_resumen;

    before(async () => {
        await limpiarTablas();
        admin = await crearUsuarioConToken('Admin', 'admin@correo.com', 'clave12345', 'admin');
        usuarios = [];
        for (const n of ['a', 'b', 'c'])
            usuarios.push(await crearUsuarioConToken(`U${n}`, `${n}@correo.com`));
        autorId = (await crearAutor(admin.token, 'Gabo')).id;
    });

    it('sin reseñas: total 0, promedio null (nunca 0) y distribución en ceros', async () => {
        const id = await nuevoLibro('Vacío');
        assert.deepEqual(await resumen(id), { total: 0, promedio: null, distribucion: CEROS });
    });

    it('5, 4 y 4: total 3, promedio 4.3 como número y distribución correcta', async () => {
        const id = await nuevoLibro('Tres');
        await resenar(usuarios[0]!.id, id, 5);
        await resenar(usuarios[1]!.id, id, 4);
        await resenar(usuarios[2]!.id, id, 4);
        const r = await resumen(id);
        assert.equal(typeof r.promedio, 'number'); // no llegó como string de numeric
        assert.deepEqual(r, {
            total: 3,
            promedio: 4.3,
            distribucion: { ...CEROS, '4': 2, '5': 1 },
        });
    });

    it('5 y 4: promedio 4.5', async () => {
        const id = await nuevoLibro('Dos');
        await resenar(usuarios[0]!.id, id, 5);
        await resenar(usuarios[1]!.id, id, 4);
        assert.equal((await resumen(id)).promedio, 4.5);
    });

    it('las reseñas de otro libro no cuentan', async () => {
        const a = await nuevoLibro('A');
        const b = await nuevoLibro('B');
        await resenar(usuarios[0]!.id, a, 1);
        assert.deepEqual(await resumen(b), { total: 0, promedio: null, distribucion: CEROS });
    });

    it('cambiar una con PUT y borrar otra como admin actualiza el resumen al instante', async () => {
        const id = await nuevoLibro('Cambios');
        const [u0, u1] = [usuarios[0]!, usuarios[1]!];
        for (const u of [u0, u1])
            await pool.query(
                `INSERT INTO prestamos (usuario_id, libro_id, fecha_vencimiento)
                 VALUES ($1, $2, NOW() + INTERVAL '14 days')`,
                [u.id, id],
            );
        await api.put(`/libros/${id}/resena`).set(con(u0)).send({ puntuacion: 5 }).expect(200);
        const { body } = await api
            .put(`/libros/${id}/resena`)
            .set(con(u1))
            .send({ puntuacion: 3 })
            .expect(200);
        assert.equal((await resumen(id)).promedio, 4);

        await api.put(`/libros/${id}/resena`).set(con(u0)).send({ puntuacion: 1 }).expect(200);
        assert.deepEqual(await resumen(id), {
            total: 2,
            promedio: 2,
            distribucion: { ...CEROS, '1': 1, '3': 1 },
        });

        await api.delete(`/resenas/${body.id}`).set(con(admin)).expect(204);
        assert.deepEqual(await resumen(id), {
            total: 1,
            promedio: 1,
            distribucion: { ...CEROS, '1': 1 },
        });
    });

    it('POST, PUT y PATCH stock también traen resenas_resumen', async () => {
        const creado = await api
            .post('/libros')
            .set(con(admin))
            .send({ titulo: 'Nuevo', autorId })
            .expect(201);
        const vacio = { total: 0, promedio: null, distribucion: CEROS };
        assert.deepEqual(creado.body.resenas_resumen, vacio);
        const id = creado.body.id;
        await resenar(usuarios[0]!.id, id, 2);
        const esperado = { total: 1, promedio: 2, distribucion: { ...CEROS, '2': 1 } };
        const put = await api
            .put(`/libros/${id}`)
            .set(con(admin))
            .send({ titulo: 'Nuevo 2', autorId })
            .expect(200);
        assert.deepEqual(put.body.resenas_resumen, esperado);
        const patch = await api
            .patch(`/libros/${id}/stock`)
            .set(con(admin))
            .send({ stock: 3 })
            .expect(200);
        assert.deepEqual(patch.body.resenas_resumen, esperado);
    });

    it('los listados no lo traen (el cambio es aditivo)', async () => {
        const lista = await api.get('/libros').expect(200);
        assert.ok(lista.body.data.length > 0);
        for (const l of lista.body.data) assert.equal(l.resenas_resumen, undefined);
        await api.put(`/favoritos/${lista.body.data[0].id}`).set(con(usuarios[0]!)).expect(204);
        const favs = await api.get('/favoritos').set(con(usuarios[0]!)).expect(200);
        for (const l of favs.body.data) assert.equal(l.resenas_resumen, undefined);
    });
});
