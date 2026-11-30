import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
    api,
    limpiarTablas,
    cerrarPool,
    crearUsuarioConToken,
    crearAutor,
    crearLibro,
    type Sesion,
} from './helpers.js';
import pool from '../src/config/db.js';
import { config } from '../src/config/env.js';
import type { Libro } from '../src/types/dominio.js';

type PrestamoApi = { id: number };

let ana: Sesion;
let beto: Sesion;
let biblio: Sesion;
let libro: Libro;
let sinStock: Libro;
let otroLibro: Libro;
let prestamo: PrestamoApi;
let prestamoBeto: PrestamoApi;

before(async () => {
    await limpiarTablas();
    ana = await crearUsuarioConToken('Ana', 'ana@correo.com');
    beto = await crearUsuarioConToken('Beto', 'beto@correo.com');
    biblio = await crearUsuarioConToken(
        'Bibliotecario',
        'biblio@correo.com',
        undefined,
        'bibliotecario',
    );
    const autor = await crearAutor(biblio.token, 'Jorge Luis Borges');
    libro = await crearLibro(biblio.token, { titulo: 'Ficciones', autorId: autor.id, stock: 2 });
    sinStock = await crearLibro(biblio.token, { titulo: 'El Aleph', autorId: autor.id, stock: 0 });
    otroLibro = await crearLibro(biblio.token, {
        titulo: 'El libro de arena',
        autorId: autor.id,
        stock: 5,
    });
});
after(cerrarPool);

const bearer = (u: Sesion) => ({ Authorization: `Bearer ${u.token}` });
const stockDe = async (id: number): Promise<number> => (await api.get(`/libros/${id}`)).body.stock;

describe('Préstamos', () => {
    it('presta un libro: 201, usuario del token y el stock baja en 1', async () => {
        const res = await api.post('/prestamos').set(bearer(ana)).send({ libroId: libro.id });
        assert.equal(res.status, 201);
        assert.equal(res.body.usuario_id, ana.id);
        assert.equal(res.body.libro_id, libro.id);
        assert.equal(res.body.fecha_devolucion, null);
        assert.equal(await stockDe(libro.id), 1);
        prestamo = res.body;
    });

    it('prestar un libro sin stock da 409', async () => {
        const res = await api.post('/prestamos').set(bearer(ana)).send({ libroId: sinStock.id });
        assert.equal(res.status, 409);
    });

    it('prestar un libro inexistente da 404', async () => {
        const res = await api.post('/prestamos').set(bearer(ana)).send({ libroId: 9999 });
        assert.equal(res.status, 404);
    });

    it('prestar con libroId inválido da 400', async () => {
        const res = await api.post('/prestamos').set(bearer(ana)).send({ libroId: 'abc' });
        assert.equal(res.status, 400);
    });

    it('POST /prestamos sin body da 400', async () => {
        const res = await api.post('/prestamos').set(bearer(ana));
        assert.equal(res.status, 400);
    });

    it('un lector no puede devolver, ni su propio préstamo (403)', async () => {
        const res = await api.patch(`/prestamos/${prestamo.id}/devolver`).set(bearer(ana));
        assert.equal(res.status, 403);
        assert.equal(res.body.code, 'PERMISO_DENEGADO');
        assert.equal(await stockDe(libro.id), 1);
    });

    it('GET /prestamos?activos=true solo lista los no devueltos', async () => {
        // préstamo de Beto que se devuelve, para que haya uno activo y uno devuelto
        const otro = await api.post('/prestamos').set(bearer(beto)).send({ libroId: libro.id });
        prestamoBeto = otro.body;
        await api.patch(`/prestamos/${otro.body.id}/devolver`).set(bearer(biblio)).expect(200);

        const todos = await api.get('/prestamos').set(bearer(biblio));
        const activos = await api.get('/prestamos').query({ activos: 'true' }).set(bearer(biblio));
        assert.equal(activos.status, 200);
        assert.equal(todos.body.data.length, 2);
        assert.deepEqual(
            activos.body.data.map((p: PrestamoApi) => p.id),
            [prestamo.id],
        );
        assert.ok(
            activos.body.data.every(
                (p: { fecha_devolucion: string | null }) => p.fecha_devolucion === null,
            ),
        );
    });

    it('un lector que lista préstamos solo ve los suyos', async () => {
        const res = await api.get('/prestamos').set(bearer(ana));
        assert.equal(res.status, 200);
        assert.deepEqual(
            res.body.data.map((p: PrestamoApi) => p.id),
            [prestamo.id],
        );
    });

    it('GET /prestamos/:id: el lector ve el suyo (200) pero no el ajeno (403)', async () => {
        const propio = await api.get(`/prestamos/${prestamo.id}`).set(bearer(ana));
        const ajeno = await api.get(`/prestamos/${prestamoBeto.id}`).set(bearer(ana));
        assert.equal(propio.status, 200);
        assert.equal(ajeno.status, 403);
    });

    it('devuelve un préstamo: 200, fecha_devolucion llena y el stock sube en 1', async () => {
        const antes = await stockDe(libro.id);
        const res = await api.patch(`/prestamos/${prestamo.id}/devolver`).set(bearer(biblio));
        assert.equal(res.status, 200);
        assert.notEqual(res.body.fecha_devolucion, null);
        assert.equal(await stockDe(libro.id), antes + 1);
    });

    it('devolver dos veces da 409 y el stock no vuelve a subir', async () => {
        const antes = await stockDe(libro.id);
        const res = await api.patch(`/prestamos/${prestamo.id}/devolver`).set(bearer(biblio));
        assert.equal(res.status, 409);
        assert.equal(await stockDe(libro.id), antes);
    });

    it('si un lector envía usuarioId, se ignora y el préstamo queda a su nombre', async () => {
        const res = await api
            .post('/prestamos')
            .set(bearer(ana))
            .send({ libroId: otroLibro.id, usuarioId: beto.id });
        assert.equal(res.status, 201);
        assert.equal(res.body.usuario_id, ana.id);
    });

    it('el bibliotecario puede prestar a nombre de otro usuario', async () => {
        const res = await api
            .post('/prestamos')
            .set(bearer(biblio))
            .send({ libroId: otroLibro.id, usuarioId: beto.id });
        assert.equal(res.status, 201);
        assert.equal(res.body.usuario_id, beto.id);
    });

    it('prestar a un usuario que no existe da 404', async () => {
        const res = await api
            .post('/prestamos')
            .set(bearer(biblio))
            .send({ libroId: otroLibro.id, usuarioId: 999999 });
        assert.equal(res.status, 404);
        assert.equal(res.body.message, 'Usuario no encontrado');
    });

    it('prestar el mismo libro dos veces da 409 PRESTAMO_DUPLICADO y el stock baja solo 1', async () => {
        const autor = await api.get('/autores').then((r) => r.body.data[0]);
        const repetido = await crearLibro(biblio.token, {
            titulo: 'Otras inquisiciones',
            autorId: autor.id,
            stock: 3,
        });

        await api.post('/prestamos').set(bearer(ana)).send({ libroId: repetido.id }).expect(201);
        const res = await api.post('/prestamos').set(bearer(ana)).send({ libroId: repetido.id });
        assert.equal(res.status, 409);
        assert.equal(res.body.code, 'PRESTAMO_DUPLICADO');
        // el segundo intento descontó stock antes del INSERT: si queda en 2, el ROLLBACK lo deshizo
        assert.equal(await stockDe(repetido.id), 2);
    });

    it('concurrencia: el mismo préstamo dos veces en paralelo da un 201 y un 409 PRESTAMO_DUPLICADO', async () => {
        const autor = await api.get('/autores').then((r) => r.body.data[0]);
        // stock 3: que el 409 solo pueda venir del índice único, no de la falta de stock
        const paralelo = await crearLibro(biblio.token, {
            titulo: 'Discusión',
            autorId: autor.id,
            stock: 3,
        });

        const respuestas = await Promise.all([
            api.post('/prestamos').set(bearer(beto)).send({ libroId: paralelo.id }),
            api.post('/prestamos').set(bearer(beto)).send({ libroId: paralelo.id }),
        ]);
        assert.deepEqual(respuestas.map((r) => r.status).sort(), [201, 409]);
        assert.equal(respuestas.find((r) => r.status === 409)?.body.code, 'PRESTAMO_DUPLICADO');
        assert.equal(await stockDe(paralelo.id), 2);
    });

    it('concurrencia: con stock 1, dos préstamos en paralelo dan un 201 y un 409', async () => {
        const autor = await api.get('/autores').then((r) => r.body.data[0]);
        const unico = await crearLibro(biblio.token, {
            titulo: 'El jardín de senderos',
            autorId: autor.id,
            stock: 1,
        });

        const respuestas = await Promise.all([
            api.post('/prestamos').set(bearer(ana)).send({ libroId: unico.id }),
            api.post('/prestamos').set(bearer(beto)).send({ libroId: unico.id }),
        ]);
        const codigos = respuestas.map((r) => r.status).sort();
        assert.deepEqual(codigos, [201, 409]);
        assert.equal(await stockDe(unico.id), 0);
    });
});

describe('Préstamos: paginación con cursor', () => {
    // Sigue siguienteCursor hasta null y devuelve todos los ids en el orden recibido.
    const recorrer = async (
        usuario: Sesion,
        query: { limite: number; activos?: string },
    ): Promise<number[]> => {
        const ids: number[] = [];
        let cursor: string | undefined;
        for (let i = 0; i < 50; i++) {
            // tope de seguridad: un bug no debe colgar la prueba
            const res = await api
                .get('/prestamos')
                .query({ ...query, cursor })
                .set(bearer(usuario));
            assert.equal(res.status, 200);
            assert.ok(res.body.data.length > 0, 'con limite + 1 nunca debe salir una página vacía');
            assert.ok(res.body.data.length <= query.limite);
            ids.push(...res.body.data.map((p: PrestamoApi) => p.id));
            cursor = res.body.paginacion.siguienteCursor;
            if (cursor === null) return ids;
        }
        assert.fail('siguienteCursor nunca llegó a null');
    };

    // La verdad sale de la base, no de la API que estamos probando.
    const idsEnBase = async (where = 'TRUE', params: unknown[] = []): Promise<number[]> =>
        (
            await pool.query<{ id: number }>(
                `SELECT id FROM prestamos WHERE ${where} ORDER BY id DESC`,
                params,
            )
        ).rows.map((r) => r.id);

    before(async () => {
        const autor = await api.get('/autores').then((r) => r.body.data[0]);
        const usuarios = [ana, beto, ana, ana, beto, ana, beto, ana];
        for (const [i, u] of usuarios.entries()) {
            // un libro por préstamo: uq_prestamo_activo no deja repetir un préstamo activo de la misma pareja
            const libroN = await crearLibro(biblio.token, {
                titulo: `Historia universal de la infamia ${i}`,
                autorId: autor.id,
                stock: 1,
            });
            const { body } = await api
                .post('/prestamos')
                .set(bearer(u))
                .send({ libroId: libroN.id })
                .expect(201);
            if (body.id % 3 === 0)
                await api.patch(`/prestamos/${body.id}/devolver`).set(bearer(biblio)).expect(200);
        }
    });

    it('recorre todas las páginas sin repetidos ni faltantes, del más reciente al más viejo', async () => {
        const ids = await recorrer(biblio, { limite: 3 });
        assert.equal(new Set(ids).size, ids.length);
        assert.deepEqual(ids, await idsEnBase());
    });

    it('el cursor se combina con ?activos=true', async () => {
        const ids = await recorrer(biblio, { limite: 2, activos: 'true' });
        assert.deepEqual(ids, await idsEnBase('fecha_devolucion IS NULL'));
    });

    it('un lector pagina solo sus préstamos', async () => {
        const ids = await recorrer(ana, { limite: 2 });
        assert.deepEqual(ids, await idsEnBase('usuario_id = $1', [ana.id]));
    });

    it('siguienteCursor es null cuando todo cabe en una página', async () => {
        const res = await api.get('/prestamos').query({ limite: 100 }).set(bearer(biblio));
        assert.equal(res.body.paginacion.siguienteCursor, null);
    });

    const invalidos = [
        'abc',
        Buffer.from('{"id":"x"}').toString('base64url'),
        Buffer.from('{"id":-1}').toString('base64url'),
    ];
    for (const cursor of invalidos) {
        it(`cursor inválido ${JSON.stringify(cursor)} da 400 CURSOR_INVALIDO`, async () => {
            const res = await api.get('/prestamos').query({ cursor }).set(bearer(biblio));
            assert.equal(res.status, 400);
            assert.equal(res.body.code, 'CURSOR_INVALIDO');
        });
    }

    it('limite inválido da 400', async () => {
        const res = await api.get('/prestamos').query({ limite: 5000 }).set(bearer(biblio));
        assert.equal(res.status, 400);
    });
});

describe('Préstamos: filtros por usuario y libro', () => {
    let libroFiltro: Libro;
    let deAna: number;
    let deBeto: number;

    before(async () => {
        const autor = await crearAutor(biblio.token, 'Autor de filtros');
        libroFiltro = await crearLibro(biblio.token, {
            titulo: 'Libro de filtros',
            autorId: autor.id,
            stock: 5,
        });
        deAna = (
            await api
                .post('/prestamos')
                .set(bearer(ana))
                .send({ libroId: libroFiltro.id })
                .expect(201)
        ).body.id;
        deBeto = (
            await api
                .post('/prestamos')
                .set(bearer(beto))
                .send({ libroId: libroFiltro.id })
                .expect(201)
        ).body.id;
    });

    const ids = (res: { body: { data: PrestamoApi[] } }) => res.body.data.map((p) => p.id);

    it('el bibliotecario filtra por libroId', async () => {
        const res = await api
            .get('/prestamos')
            .query({ libroId: libroFiltro.id })
            .set(bearer(biblio));
        assert.equal(res.status, 200);
        assert.deepEqual(ids(res), [deBeto, deAna]);
    });

    it('el bibliotecario combina libroId y usuarioId', async () => {
        const res = await api
            .get('/prestamos')
            .query({ libroId: libroFiltro.id, usuarioId: ana.id })
            .set(bearer(biblio));
        assert.deepEqual(ids(res), [deAna]);
    });

    it('el lector con libroId ve solo sus préstamos de ese libro', async () => {
        const res = await api.get('/prestamos').query({ libroId: libroFiltro.id }).set(bearer(ana));
        assert.deepEqual(ids(res), [deAna]);
    });

    it('el lector puede pedir su propio usuarioId pero el de otro da 403 PERMISO_DENEGADO', async () => {
        const propio = await api.get('/prestamos').query({ usuarioId: ana.id }).set(bearer(ana));
        assert.equal(propio.status, 200);
        const ajeno = await api.get('/prestamos').query({ usuarioId: beto.id }).set(bearer(ana));
        assert.equal(ajeno.status, 403);
        assert.equal(ajeno.body.code, 'PERMISO_DENEGADO');
    });

    it('un libroId o usuarioId inválido da 400 VALIDACION_FALLIDA', async () => {
        const res = await api.get('/prestamos').query({ libroId: 'abc' }).set(bearer(biblio));
        assert.equal(res.status, 400);
        assert.equal(res.body.code, 'VALIDACION_FALLIDA');
        assert.equal(
            (await api.get('/prestamos').query({ usuarioId: 0 }).set(bearer(biblio))).status,
            400,
        );
    });
});

describe('Préstamos: validación de ?activos=', () => {
    const pedir = (query: string) => api.get(`/prestamos${query}`).set(bearer(biblio));

    it('activos=false no filtra: responde igual que sin el parámetro', async () => {
        const sinFiltro = await pedir('');
        const conFalse = await pedir('?activos=false');
        assert.equal(conFalse.status, 200);
        assert.deepEqual(conFalse.body, sinFiltro.body);
    });

    for (const query of [
        '?activos=abc',
        '?activos=1',
        '?activos=TRUE',
        '?activos=true&activos=false',
    ]) {
        it(`${query} da 400 VALIDACION_FALLIDA`, async () => {
            const res = await pedir(query);
            assert.equal(res.status, 400);
            assert.equal(res.body.code, 'VALIDACION_FALLIDA');
            assert.equal(res.body.errores[0].campo, 'activos');
        });
    }
});

describe('Préstamos: vencimiento', () => {
    const DIA_MS = 24 * 60 * 60 * 1000;
    let autor: { id: number };

    before(async () => {
        autor = await crearAutor(biblio.token, 'Autor de vencimientos');
    });

    const nuevoLibro = (titulo: string) =>
        crearLibro(biblio.token, { titulo, autorId: autor.id, stock: 5 });

    it('un préstamo nuevo vence PRESTAMO_DIAS días después y no figura como vencido', async () => {
        const l = await nuevoLibro('Vence en plazo');
        const { body } = await api
            .post('/prestamos')
            .set(bearer(ana))
            .send({ libroId: l.id })
            .expect(201);
        const dias =
            (Date.parse(body.fecha_vencimiento) - Date.parse(body.fecha_prestamo)) / DIA_MS;
        assert.equal(Math.round(dias), config.prestamoDias);
        assert.equal(body.vencido, false);
    });

    it('un préstamo activo con la fecha límite pasada figura como vencido y sale en ?vencidos=true', async () => {
        const l = await nuevoLibro('Ya vencido');
        const { body } = await api
            .post('/prestamos')
            .set(bearer(beto))
            .send({ libroId: l.id })
            .expect(201);
        await pool.query(
            `UPDATE prestamos
             SET fecha_prestamo = NOW() - INTERVAL '30 days', fecha_vencimiento = NOW() - INTERVAL '16 days'
             WHERE id = $1`,
            [body.id],
        );

        const uno = await api.get(`/prestamos/${body.id}`).set(bearer(beto));
        assert.equal(uno.body.vencido, true);

        const lista = await api.get('/prestamos').query({ vencidos: 'true' }).set(bearer(biblio));
        assert.equal(lista.status, 200);
        assert.ok(lista.body.data.map((p: PrestamoApi) => p.id).includes(body.id));
        assert.ok(lista.body.data.every((p: { vencido: boolean }) => p.vencido === true));

        // un lector con ?vencidos=true ve solo los suyos vencidos
        const deAna = await api.get('/prestamos').query({ vencidos: 'true' }).set(bearer(ana));
        assert.ok(!deAna.body.data.map((p: PrestamoApi) => p.id).includes(body.id));
        const deBeto = await api.get('/prestamos').query({ vencidos: 'true' }).set(bearer(beto));
        assert.ok(deBeto.body.data.map((p: PrestamoApi) => p.id).includes(body.id));

        // al devolverlo deja de estar vencido
        const devuelto = await api.patch(`/prestamos/${body.id}/devolver`).set(bearer(biblio));
        assert.equal(devuelto.body.vencido, false);
        const despues = await api.get('/prestamos').query({ vencidos: 'true' }).set(bearer(biblio));
        assert.ok(!despues.body.data.map((p: PrestamoApi) => p.id).includes(body.id));
    });

    it('?vencidos= con un valor que no es true/false da 400 VALIDACION_FALLIDA', async () => {
        const res = await api.get('/prestamos').query({ vencidos: 'quizas' }).set(bearer(biblio));
        assert.equal(res.status, 400);
        assert.equal(res.body.code, 'VALIDACION_FALLIDA');
    });
});

describe('Préstamos: máximo de préstamos activos', () => {
    let autor: { id: number };

    before(async () => {
        autor = await crearAutor(biblio.token, 'Autor del límite');
    });

    // El límite real se sube en helpers.ts para los demás tests; aquí se baja y se restaura.
    const conLimite = async (max: number, prueba: () => Promise<void>) => {
        const original = config.prestamosMaxActivos;
        config.prestamosMaxActivos = max;
        try {
            await prueba();
        } finally {
            config.prestamosMaxActivos = original;
        }
    };

    const librosNuevos = (prefijo: string, cantidad: number) =>
        Promise.all(
            Array.from({ length: cantidad }, (_, i) =>
                crearLibro(biblio.token, {
                    titulo: `${prefijo} ${i}`,
                    autorId: autor.id,
                    stock: 5,
                }),
            ),
        );

    const prestar = (u: Sesion, libroId: number, usuarioId?: number) =>
        api.post('/prestamos').set(bearer(u)).send({ libroId, usuarioId });

    it('al llegar al máximo el siguiente préstamo da 409 LIMITE_PRESTAMOS y no toca el stock', async () => {
        const lector = await crearUsuarioConToken('Limitado', 'limitado@correo.com');
        const [a, b, c] = await librosNuevos('Límite', 3);
        await conLimite(2, async () => {
            await prestar(lector, a!.id).expect(201);
            await prestar(lector, b!.id).expect(201);
            const res = await prestar(lector, c!.id);
            assert.equal(res.status, 409);
            assert.equal(res.body.code, 'LIMITE_PRESTAMOS');
            assert.equal(await stockDe(c!.id), 5);

            // devolver uno libera un cupo
            const { body } = await api
                .get('/prestamos')
                .query({ usuarioId: lector.id, libroId: a!.id })
                .set(bearer(biblio));
            await api
                .patch(`/prestamos/${body.data[0].id}/devolver`)
                .set(bearer(biblio))
                .expect(200);
            await prestar(lector, c!.id).expect(201);
        });
    });

    it('en el máximo, repetir un libro que ya tiene da PRESTAMO_DUPLICADO y no toca el stock', async () => {
        const lector = await crearUsuarioConToken('Repetido', 'repetido@correo.com');
        const [a] = await librosNuevos('Límite repetido', 1);
        await conLimite(1, async () => {
            await prestar(lector, a!.id).expect(201);
            const res = await prestar(lector, a!.id);
            assert.equal(res.status, 409);
            assert.equal(res.body.code, 'PRESTAMO_DUPLICADO');
            assert.equal(await stockDe(a!.id), 4);
        });
    });

    it('el límite también se aplica cuando un bibliotecario presta a nombre de otro usuario', async () => {
        const lector = await crearUsuarioConToken('Limitado dos', 'limitado2@correo.com');
        const [a, b] = await librosNuevos('Límite staff', 2);
        await conLimite(1, async () => {
            await prestar(lector, a!.id).expect(201);
            const res = await prestar(biblio, b!.id, lector.id);
            assert.equal(res.status, 409);
            assert.equal(res.body.code, 'LIMITE_PRESTAMOS');
        });
    });

    it('concurrencia: 4 préstamos en paralelo con máximo 2 dan dos 201 y dos 409 LIMITE_PRESTAMOS', async () => {
        const lector = await crearUsuarioConToken('Paralelo', 'paralelo@correo.com');
        const libros = await librosNuevos('Límite paralelo', 4);
        await conLimite(2, async () => {
            const respuestas = await Promise.all(libros.map((l) => prestar(lector, l.id)));
            assert.deepEqual(respuestas.map((r) => r.status).sort(), [201, 201, 409, 409]);
            for (const r of respuestas.filter((r) => r.status === 409))
                assert.equal(r.body.code, 'LIMITE_PRESTAMOS');
            const { rows } = await pool.query<{ total: number }>(
                'SELECT COUNT(*)::int AS total FROM prestamos WHERE usuario_id = $1 AND fecha_devolucion IS NULL',
                [lector.id],
            );
            assert.equal(rows[0]?.total, 2);
        });
    });
});
