import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { api, limpiarTablas, cerrarPool, crearUsuarioConToken, type Sesion } from './helpers.js';

let ana: Sesion;
let beto: Sesion;
let biblio: Sesion;
let admin: Sesion;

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
    admin = await crearUsuarioConToken('Admin', 'admin@correo.com', undefined, 'admin');
});
after(cerrarPool);

const bearer = (u: Sesion) => ({ Authorization: `Bearer ${u.token}` });

describe('Usuarios', () => {
    it('todas las rutas sin token dan 401', async () => {
        const respuestas = await Promise.all([
            api.get('/usuarios'),
            api.get(`/usuarios/${ana.id}`),
            api.put(`/usuarios/${ana.id}`).send({ nombre: 'X', email: 'x@correo.com' }),
            api.delete(`/usuarios/${ana.id}`),
        ]);
        assert.deepEqual(
            respuestas.map((r) => r.status),
            [401, 401, 401, 401],
        );
    });

    it('GET /usuarios como lector da 403', async () => {
        const res = await api.get('/usuarios').set(bearer(ana));
        assert.equal(res.status, 403);
        assert.equal(res.body.code, 'PERMISO_DENEGADO');
    });

    it('GET /usuarios como bibliotecario da 200 y sin campo password', async () => {
        const res = await api.get('/usuarios').set(bearer(biblio));
        assert.equal(res.status, 200);
        assert.equal(res.body.data.length, 4);
        assert.ok(res.body.data.every((u: object) => !('password' in u) && !('total' in u)));
        assert.deepEqual(res.body.paginacion, { pagina: 1, limite: 20, total: 4, totalPaginas: 1 });
    });

    it('GET /usuarios pagina: la página 1 y la 2 traen usuarios distintos', async () => {
        const p1 = await api.get('/usuarios').query({ pagina: 1, limite: 3 }).set(bearer(biblio));
        const p2 = await api.get('/usuarios').query({ pagina: 2, limite: 3 }).set(bearer(biblio));
        assert.deepEqual(
            p1.body.data.map((u: { id: number }) => u.id),
            [ana.id, beto.id, biblio.id],
        );
        assert.deepEqual(
            p2.body.data.map((u: { id: number }) => u.id),
            [admin.id],
        );
        assert.deepEqual(p2.body.paginacion, { pagina: 2, limite: 3, total: 4, totalPaginas: 2 });
    });

    it('GET /usuarios con una página que no existe da data vacía y el total real', async () => {
        const res = await api.get('/usuarios').query({ pagina: 99 }).set(bearer(biblio));
        assert.equal(res.status, 200);
        assert.deepEqual(res.body.data, []);
        assert.equal(res.body.paginacion.total, 4);
    });

    for (const query of [{ limite: 5000 }, { limite: 0 }, { pagina: 0 }, { pagina: 'abc' }]) {
        it(`GET /usuarios rechaza ${JSON.stringify(query)} con 400`, async () => {
            const res = await api.get('/usuarios').query(query).set(bearer(biblio));
            assert.equal(res.status, 400);
        });
    }

    it('GET /usuarios/:id del propio lector da 200', async () => {
        const res = await api.get(`/usuarios/${ana.id}`).set(bearer(ana));
        assert.equal(res.status, 200);
        assert.equal(res.body.email, 'ana@correo.com');
    });

    it('GET /usuarios/:id de otro usuario como lector da 403', async () => {
        const res = await api.get(`/usuarios/${beto.id}`).set(bearer(ana));
        assert.equal(res.status, 403);
    });

    it('GET /usuarios/:id de otro usuario como bibliotecario da 200 y sin campo password', async () => {
        const res = await api.get(`/usuarios/${beto.id}`).set(bearer(biblio));
        assert.equal(res.status, 200);
        assert.equal(res.body.email, 'beto@correo.com');
        assert.equal('password' in res.body, false);
    });

    it('PUT sobre el propio usuario da 200', async () => {
        const res = await api
            .put(`/usuarios/${ana.id}`)
            .set(bearer(ana))
            .send({ nombre: 'Ana María', email: 'ana.maria@correo.com' });
        assert.equal(res.status, 200);
        assert.equal(res.body.nombre, 'Ana María');
        assert.equal(res.body.email, 'ana.maria@correo.com');
    });

    it('PUT sobre el propio usuario sin body da 400', async () => {
        const res = await api.put(`/usuarios/${ana.id}`).set(bearer(ana));
        assert.equal(res.status, 400);
    });

    it('PUT sobre otro usuario da 403', async () => {
        const res = await api
            .put(`/usuarios/${beto.id}`)
            .set(bearer(ana))
            .send({ nombre: 'Hackeado', email: 'hack@correo.com' });
        assert.equal(res.status, 403);
    });

    it('DELETE sobre otro usuario da 403', async () => {
        const res = await api.delete(`/usuarios/${beto.id}`).set(bearer(ana));
        assert.equal(res.status, 403);
    });

    it('PUT de bibliotecario sobre otro usuario da 403', async () => {
        const res = await api
            .put(`/usuarios/${beto.id}`)
            .set(bearer(biblio))
            .send({ nombre: 'Hackeado', email: 'hack@correo.com' });
        assert.equal(res.status, 403);
    });

    it('DELETE de un admin sobre sí mismo da 400 y el admin sigue existiendo', async () => {
        const res = await api.delete(`/usuarios/${admin.id}`).set(bearer(admin));
        assert.equal(res.status, 400);
        const sigue = await api.get(`/usuarios/${admin.id}`).set(bearer(admin));
        assert.equal(sigue.status, 200);
    });

    it('DELETE de un lector sobre sí mismo da 204', async () => {
        const carla = await crearUsuarioConToken('Carla', 'carla@correo.com');
        const res = await api.delete(`/usuarios/${carla.id}`).set(bearer(carla));
        assert.equal(res.status, 204);
    });

    it('DELETE de admin sobre otro usuario da 204', async () => {
        const res = await api.delete(`/usuarios/${beto.id}`).set(bearer(admin));
        assert.equal(res.status, 204);
    });

    it('PATCH /usuarios/:id/rol como admin cambia el rol (200)', async () => {
        const res = await api
            .patch(`/usuarios/${ana.id}/rol`)
            .set(bearer(admin))
            .send({ rol: 'bibliotecario' });
        assert.equal(res.status, 200);
        assert.equal(res.body.rol, 'bibliotecario');
        assert.equal('password' in res.body, false);
    });

    it('PATCH /usuarios/:id/rol como bibliotecario da 403', async () => {
        const res = await api
            .patch(`/usuarios/${ana.id}/rol`)
            .set(bearer(biblio))
            .send({ rol: 'admin' });
        assert.equal(res.status, 403);
        assert.equal(res.body.code, 'PERMISO_DENEGADO');
    });

    it('PATCH /usuarios/:id/rol con rol inválido da 400', async () => {
        const res = await api
            .patch(`/usuarios/${ana.id}/rol`)
            .set(bearer(admin))
            .send({ rol: 'superadmin' });
        assert.equal(res.status, 400);
    });

    it('PATCH /usuarios/:id/rol: el admin no puede quitarse el rol a sí mismo (400)', async () => {
        const res = await api
            .patch(`/usuarios/${admin.id}/rol`)
            .set(bearer(admin))
            .send({ rol: 'lector' });
        assert.equal(res.status, 400);
    });

    it('PATCH /usuarios/:id/rol de un usuario inexistente da 404', async () => {
        const res = await api
            .patch('/usuarios/9999/rol')
            .set(bearer(admin))
            .send({ rol: 'lector' });
        assert.equal(res.status, 404);
    });

    it('POST /usuarios ya no existe (404)', async () => {
        const res = await api
            .post('/usuarios')
            .set(bearer(ana))
            .send({ nombre: 'Nuevo', email: 'nuevo@correo.com' });
        assert.equal(res.status, 404);
    });
});

describe('Contrato para el frontend', () => {
    it('GET /auth/me sin token da 401', async () => {
        const res = await api.get('/auth/me');
        assert.equal(res.status, 401);
    });

    it('GET /auth/me devuelve el usuario con su rol, sin password', async () => {
        const res = await api.get('/auth/me').set(bearer(biblio));
        assert.equal(res.status, 200);
        assert.equal(res.body.id, biblio.id);
        assert.equal(res.body.email, 'biblio@correo.com');
        assert.equal(res.body.rol, 'bibliotecario');
        assert.equal('password' in res.body, false);
    });

    it('GET /auth/me refleja el rol actual de la base, no el del token', async () => {
        const res = await api.get('/auth/me').set(bearer(admin));
        assert.equal(res.body.rol, 'admin');
    });

    it('las respuestas de usuarios incluyen el rol', async () => {
        // usuario propio: tests anteriores le cambian el rol a ana
        const carla = await crearUsuarioConToken('Carla', 'carla@correo.com');
        const uno = await api.get(`/usuarios/${carla.id}`).set(bearer(carla));
        assert.equal(uno.body.rol, 'lector');
        const lista = await api.get('/usuarios').set(bearer(biblio));
        assert.ok(lista.body.data.every((u: { rol?: string }) => typeof u.rol === 'string'));
        const editado = await api
            .put(`/usuarios/${carla.id}`)
            .set(bearer(carla))
            .send({ nombre: 'Carla', email: 'carla@correo.com' });
        assert.equal(editado.body.rol, 'lector');
    });

    it('un body inválido da 400 VALIDACION_FALLIDA con los errores por campo', async () => {
        const res = await api
            .put(`/usuarios/${ana.id}`)
            .set(bearer(ana))
            .send({ nombre: '', email: 'no-es-email' });
        assert.equal(res.status, 400);
        assert.equal(res.body.code, 'VALIDACION_FALLIDA');
        assert.ok(Array.isArray(res.body.errores) && res.body.errores.length >= 1);
        for (const e of res.body.errores)
            assert.ok(typeof e.campo === 'string' && typeof e.mensaje === 'string');
        // message conserva el primer mensaje: los clientes que solo leen message siguen funcionando
        assert.equal(res.body.message, res.body.errores[0].mensaje);
    });

    it('errores[].campo nunca llega vacío, tampoco al validar un valor suelto', async () => {
        const casos = [
            ['id', () => api.get('/autores/abc')],
            ['nombre', () => api.post('/autores').set(bearer(admin)).send({ nombre: '' })],
            ['stock', () => api.patch('/libros/1/stock').set(bearer(admin)).send({})],
            ['libroId', () => api.post('/prestamos').set(bearer(admin)).send({})],
            [
                'usuarioId',
                () =>
                    api.post('/prestamos').set(bearer(admin)).send({ libroId: 1, usuarioId: 'x' }),
            ],
            ['limite', () => api.get('/prestamos?limite=0').set(bearer(admin))],
            ['body', () => api.post('/auth/registrar').send([])],
        ] as const;
        for (const [campo, pedir] of casos) {
            const res = await pedir();
            assert.equal(res.status, 400, campo);
            assert.equal(res.body.errores[0].campo, campo);
        }
    });
});

describe('Usuarios: filtros', () => {
    it('?q= busca en nombre o email sin distinguir mayúsculas', async () => {
        const res = await api.get('/usuarios').query({ q: 'BIBLIO' }).set(bearer(biblio));
        assert.equal(res.status, 200);
        const ids = res.body.data.map((u: { id: number }) => u.id);
        assert.ok(ids.includes(biblio.id));
        assert.ok(
            res.body.data.every((u: { nombre: string; email: string }) =>
                /biblio/i.test(`${u.nombre} ${u.email}`),
            ),
        );
        assert.equal(res.body.paginacion.total, res.body.data.length);
    });

    it('?rol= trae solo ese rol', async () => {
        const res = await api.get('/usuarios').query({ rol: 'admin' }).set(bearer(biblio));
        assert.equal(res.status, 200);
        assert.ok(res.body.data.map((u: { id: number }) => u.id).includes(admin.id));
        assert.ok(res.body.data.every((u: { rol: string }) => u.rol === 'admin'));
    });

    it('?q= y ?rol= se combinan: un lector no aparece al filtrar por admin', async () => {
        const res = await api
            .get('/usuarios')
            .query({ q: 'ana@', rol: 'admin' })
            .set(bearer(biblio));
        assert.deepEqual(res.body.data, []);
    });

    it('los comodines de LIKE se buscan como texto: ?q=% no devuelve todo', async () => {
        const res = await api.get('/usuarios').query({ q: '%' }).set(bearer(biblio));
        assert.equal(res.status, 200);
        assert.deepEqual(res.body.data, []);
    });

    it('un rol inexistente o un ?q= repetido dan 400', async () => {
        const rol = await api.get('/usuarios').query({ rol: 'superman' }).set(bearer(biblio));
        assert.equal(rol.status, 400);
        const repetido = await api.get('/usuarios?q=a&q=b').set(bearer(biblio));
        assert.equal(repetido.status, 400);
    });
});

describe('Usuarios: la búsqueda ignora tildes', () => {
    it('?q= encuentra el nombre con o sin tildes', async () => {
        const angela = await crearUsuarioConToken('Ángela Muñoz', 'amz@correo.com');
        for (const q of ['angela munoz', 'ángela', 'MUÑOZ']) {
            const res = await api.get('/usuarios').query({ q }).set(bearer(biblio));
            assert.equal(res.status, 200);
            assert.deepEqual(
                res.body.data.map((u: { id: number }) => u.id),
                [angela.id],
                q,
            );
        }
    });
});
