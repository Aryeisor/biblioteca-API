import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import jwt from 'jsonwebtoken';
import type { Response } from 'supertest';
import pool from '../src/config/db.js';
import { api, limpiarTablas, cerrarPool } from './helpers.js';

before(limpiarTablas);
after(cerrarPool);

const PASSWORD = 'clave12345';
let contador = 0;

// Registra un usuario con email único y devuelve su login
const nuevoUsuario = async () => {
    const email = `sesion${++contador}@correo.com`;
    const { body } = await api
        .post('/auth/registrar')
        .send({ nombre: 'Sesion', email, password: PASSWORD })
        .expect(201);
    return { id: body.id as number, email };
};

const iniciarSesion = (email: string) =>
    api.post('/auth/login').send({ email, password: PASSWORD });

// "refresh_token=abc; Path=/auth; HttpOnly; ..." → la línea completa del Set-Cookie
const setCookieRefresh = (res: Response): string => {
    const cabecera = res.headers['set-cookie'];
    const lista: string[] = Array.isArray(cabecera) ? cabecera : [];
    const linea = lista.find((c) => c.startsWith('refresh_token='));
    assert.ok(linea, 'la respuesta debería traer la cookie refresh_token');
    return linea;
};

// Solo "refresh_token=abc": lo que el navegador reenvía en el header Cookie
const cookieParaEnviar = (res: Response): string => setCookieRefresh(res).split(';')[0] ?? '';

const refrescar = (cookie: string) => api.post('/auth/refresh').set('Cookie', cookie);

const huella = (cookie: string): string =>
    createHash('sha256').update(cookie.replace('refresh_token=', '')).digest('hex');

describe('Login y cookie del refresh token', () => {
    it('devuelve el access token en el body y el refresh token solo en una cookie segura', async () => {
        const { email } = await nuevoUsuario();
        const res = await iniciarSesion(email);

        assert.equal(res.status, 200);
        assert.equal(res.headers['cache-control'], 'private, no-store');
        assert.ok(res.body.token);
        assert.equal('refreshToken' in res.body, false);

        const cookie = setCookieRefresh(res);
        assert.match(cookie, /HttpOnly/i);
        assert.match(cookie, /SameSite=Strict/i);
        assert.match(cookie, /Path=\/auth(;|$)/i);
        assert.match(cookie, /Max-Age=\d+/i);
    });

    it('en la base solo se guarda la huella, nunca el token', async () => {
        const { email, id } = await nuevoUsuario();
        const res = await iniciarSesion(email);
        const cookie = cookieParaEnviar(res);

        const { rows } = await pool.query<{ token_hash: string }>(
            'SELECT token_hash FROM refresh_tokens WHERE usuario_id = $1',
            [id],
        );
        assert.equal(rows.length, 1);
        assert.equal(rows[0]?.token_hash, huella(cookie));
        assert.equal(cookie.includes(rows[0]?.token_hash ?? 'x'), false);
    });
});

describe('POST /auth/refresh', () => {
    it('rota: devuelve un access token nuevo y una cookie distinta', async () => {
        const { email } = await nuevoUsuario();
        const login = await iniciarSesion(email);
        const cookieVieja = cookieParaEnviar(login);

        const res = await refrescar(cookieVieja);

        assert.equal(res.status, 200);
        assert.ok(res.body.token);
        assert.notEqual(cookieParaEnviar(res), cookieVieja);
        // el access token nuevo sirve
        await api.get('/prestamos').set('Authorization', `Bearer ${res.body.token}`).expect(200);
    });

    it('sin cookie o con una cookie mal formada responde 401 SESION_INVALIDA', async () => {
        const sinCookie = await api.post('/auth/refresh');
        assert.equal(sinCookie.status, 401);
        assert.equal(sinCookie.body.code, 'SESION_INVALIDA');

        const malFormada = await refrescar('refresh_token=esto-no-es-un-token');
        assert.equal(malFormada.status, 401);
        assert.equal(malFormada.body.code, 'SESION_INVALIDA');
    });

    it('con un token que no existe responde 401 y borra la cookie', async () => {
        const res = await refrescar(`refresh_token=${'a'.repeat(43)}`);
        assert.equal(res.status, 401);
        assert.match(setCookieRefresh(res), /refresh_token=;/);
    });

    it('un token vencido responde 401', async () => {
        const { email, id } = await nuevoUsuario();
        const cookie = cookieParaEnviar(await iniciarSesion(email));
        await pool.query(
            "UPDATE refresh_tokens SET expira_en = NOW() - INTERVAL '1 second' WHERE usuario_id = $1",
            [id],
        );
        assert.equal((await refrescar(cookie)).status, 401);
    });

    it('vuelve a leer el rol: un cambio de rol llega con el siguiente refresh', async () => {
        const { email, id } = await nuevoUsuario();
        const cookie = cookieParaEnviar(await iniciarSesion(email));
        await pool.query("UPDATE usuarios SET rol = 'admin' WHERE id = $1", [id]);

        const res = await refrescar(cookie);

        const payload = jwt.decode(res.body.token);
        assert.ok(payload && typeof payload === 'object');
        assert.equal(payload.rol, 'admin');
    });

    it('si el usuario se elimina, su sesión deja de valer', async () => {
        const { email, id } = await nuevoUsuario();
        const cookie = cookieParaEnviar(await iniciarSesion(email));
        await pool.query('DELETE FROM usuarios WHERE id = $1', [id]);
        assert.equal((await refrescar(cookie)).status, 401);
    });
});

describe('Reutilización de un refresh token (robo)', () => {
    it('dentro de los 10 s de gracia responde 409 y no revoca la sesión legítima', async () => {
        const { email } = await nuevoUsuario();
        const cookieVieja = cookieParaEnviar(await iniciarSesion(email));
        const rotada = await refrescar(cookieVieja);

        const repetida = await refrescar(cookieVieja);
        assert.equal(repetida.status, 409);
        assert.equal(repetida.body.code, 'REFRESH_EN_CURSO');
        // no borra la cookie: pisaría la nueva que acaba de guardar la otra petición
        const cabecera = repetida.headers['set-cookie'];
        assert.equal(Array.isArray(cabecera) ? cabecera.length : 0, 0);

        // el token nuevo sigue vivo
        assert.equal((await refrescar(cookieParaEnviar(rotada))).status, 200);
    });

    it('pasada la gracia revoca TODA la familia, incluido el token nuevo', async () => {
        const { email, id } = await nuevoUsuario();
        const cookieVieja = cookieParaEnviar(await iniciarSesion(email));
        const rotada = await refrescar(cookieVieja);
        const cookieNueva = cookieParaEnviar(rotada);

        // como si el token viejo se hubiera usado hace un minuto
        await pool.query(
            "UPDATE refresh_tokens SET usado_en = NOW() - INTERVAL '1 minute' WHERE usuario_id = $1 AND usado_en IS NOT NULL",
            [id],
        );

        const ladron = await refrescar(cookieVieja);
        assert.equal(ladron.status, 401);

        // el dueño legítimo también queda fuera: tiene que volver a iniciar sesión
        assert.equal((await refrescar(cookieNueva)).status, 401);
    });

    it('dos refresh simultáneos con el mismo token: uno gana y el otro recibe 409', async () => {
        const { email } = await nuevoUsuario();
        const cookie = cookieParaEnviar(await iniciarSesion(email));

        const respuestas = await Promise.all([refrescar(cookie), refrescar(cookie)]);

        const estados = respuestas.map((r) => r.status).sort();
        assert.deepEqual(estados, [200, 409]);
    });

    it('otra sesión del mismo usuario no se ve afectada', async () => {
        const { email, id } = await nuevoUsuario();
        const cookieA = cookieParaEnviar(await iniciarSesion(email));
        const cookieB = cookieParaEnviar(await iniciarSesion(email));

        await refrescar(cookieA);
        await pool.query(
            "UPDATE refresh_tokens SET usado_en = NOW() - INTERVAL '1 minute' WHERE usuario_id = $1 AND usado_en IS NOT NULL",
            [id],
        );
        assert.equal((await refrescar(cookieA)).status, 401); // reuso en la familia A

        assert.equal((await refrescar(cookieB)).status, 200); // la familia B sigue
    });
});

describe('Cerrar sesión', () => {
    it('logout: 204, borra la cookie y el token ya no sirve', async () => {
        const { email } = await nuevoUsuario();
        const cookie = cookieParaEnviar(await iniciarSesion(email));

        const res = await api.post('/auth/logout').set('Cookie', cookie);

        assert.equal(res.status, 204);
        assert.match(setCookieRefresh(res), /refresh_token=;/);
        assert.equal((await refrescar(cookie)).status, 401);
    });

    it('logout sin sesión también responde 204', async () => {
        assert.equal((await api.post('/auth/logout')).status, 204);
    });

    it('logout-todo cierra todas las sesiones del usuario y exige estar autenticado', async () => {
        const { email } = await nuevoUsuario();
        const a = await iniciarSesion(email);
        const b = await iniciarSesion(email);

        assert.equal((await api.post('/auth/logout-todo')).status, 401);

        const res = await api
            .post('/auth/logout-todo')
            .set('Authorization', `Bearer ${a.body.token}`);
        assert.equal(res.status, 204);

        assert.equal((await refrescar(cookieParaEnviar(a))).status, 401);
        assert.equal((await refrescar(cookieParaEnviar(b))).status, 401);
    });
});

describe('POST /auth/cambiar-password', () => {
    const NUEVA = 'otraClave9876';

    // Cambia la contraseña con la sesión `res` (access token en el header, refresh token en la cookie)
    const cambiar = (
        res: Response,
        cuerpo: object,
        { conCookie = true }: { conCookie?: boolean } = {},
    ) => {
        const peticion = api
            .post('/auth/cambiar-password')
            .set('Authorization', `Bearer ${res.body.token}`);
        if (conCookie) peticion.set('Cookie', cookieParaEnviar(res));
        return peticion.send(cuerpo);
    };

    it('sin token da 401', async () => {
        const res = await api
            .post('/auth/cambiar-password')
            .send({ passwordActual: PASSWORD, passwordNueva: NUEVA });
        assert.equal(res.status, 401);
    });

    it('cambia la contraseña: 204, la vieja deja de servir y la nueva entra', async () => {
        const { email } = await nuevoUsuario();
        const sesion = await iniciarSesion(email);
        const res = await cambiar(sesion, { passwordActual: PASSWORD, passwordNueva: NUEVA });
        assert.equal(res.status, 204);

        assert.equal((await iniciarSesion(email)).status, 401);
        const nueva = await api.post('/auth/login').send({ email, password: NUEVA });
        assert.equal(nueva.status, 200);
    });

    it('con la contraseña actual incorrecta da 400 PASSWORD_ACTUAL_INCORRECTA (no 401) y no cambia nada', async () => {
        const { email } = await nuevoUsuario();
        const sesion = await iniciarSesion(email);
        const res = await cambiar(sesion, { passwordActual: 'equivocada1', passwordNueva: NUEVA });
        assert.equal(res.status, 400);
        assert.equal(res.body.code, 'PASSWORD_ACTUAL_INCORRECTA');
        assert.equal(res.body.errores[0].campo, 'passwordActual');

        assert.equal((await iniciarSesion(email)).status, 200);
    });

    it('rechaza una nueva igual a la actual, demasiado corta o un body incompleto con 400', async () => {
        const { email } = await nuevoUsuario();
        const sesion = await iniciarSesion(email);

        const igual = await cambiar(sesion, { passwordActual: PASSWORD, passwordNueva: PASSWORD });
        assert.equal(igual.status, 400);
        assert.equal(igual.body.code, 'VALIDACION_FALLIDA');
        assert.equal(igual.body.errores[0].campo, 'passwordNueva');

        const corta = await cambiar(sesion, { passwordActual: PASSWORD, passwordNueva: 'corta' });
        assert.equal(corta.status, 400);
        assert.equal(corta.body.errores[0].campo, 'passwordNueva');

        const sinActual = await cambiar(sesion, { passwordNueva: NUEVA });
        assert.equal(sinActual.status, 400);
        assert.equal(sinActual.body.errores[0].campo, 'passwordActual');
    });

    it('cierra las demás sesiones y conserva la de este dispositivo', async () => {
        const { email } = await nuevoUsuario();
        const actual = await iniciarSesion(email);
        const otra = await iniciarSesion(email);

        await cambiar(actual, { passwordActual: PASSWORD, passwordNueva: NUEVA }).expect(204);

        assert.equal((await refrescar(cookieParaEnviar(actual))).status, 200);
        const cerrada = await refrescar(cookieParaEnviar(otra));
        assert.equal(cerrada.status, 401);
        assert.equal(cerrada.body.code, 'SESION_INVALIDA');
    });

    it('sin la cookie no hay sesión que conservar: se cierran todas', async () => {
        const { email } = await nuevoUsuario();
        const a = await iniciarSesion(email);
        const b = await iniciarSesion(email);

        await cambiar(
            a,
            { passwordActual: PASSWORD, passwordNueva: NUEVA },
            { conCookie: false },
        ).expect(204);

        assert.equal((await refrescar(cookieParaEnviar(a))).status, 401);
        assert.equal((await refrescar(cookieParaEnviar(b))).status, 401);
    });

    it('con la cookie de otro usuario cierra todas las propias y no toca la ajena', async () => {
        const { email } = await nuevoUsuario();
        const propia = await iniciarSesion(email);
        const ajena = await iniciarSesion((await nuevoUsuario()).email);

        await api
            .post('/auth/cambiar-password')
            .set('Authorization', `Bearer ${propia.body.token}`)
            .set('Cookie', cookieParaEnviar(ajena))
            .send({ passwordActual: PASSWORD, passwordNueva: NUEVA })
            .expect(204);

        assert.equal((await refrescar(cookieParaEnviar(propia))).status, 401);
        assert.equal((await refrescar(cookieParaEnviar(ajena))).status, 200);
    });

    it('si la cookie ya se usó fuera del plazo de gracia, no conserva esa sesión', async () => {
        const { email } = await nuevoUsuario();
        const victima = await iniciarSesion(email);
        // otro renueva con una copia de la cookie y se queda con el token nuevo
        const copia = await refrescar(cookieParaEnviar(victima));
        await pool.query(
            "UPDATE refresh_tokens SET usado_en = NOW() - INTERVAL '1 minute' WHERE token_hash = $1",
            [huella(cookieParaEnviar(victima))],
        );

        await cambiar(victima, { passwordActual: PASSWORD, passwordNueva: NUEVA }).expect(204);

        assert.equal((await refrescar(cookieParaEnviar(copia))).status, 401);
    });

    it('cierra también el token de una renovación que termina durante el cambio', async () => {
        const { email, id } = await nuevoUsuario();
        const actual = await iniciarSesion(email);
        const otra = await iniciarSesion(email);

        // Renovación a medias de la otra sesión, a mano para controlar cuándo hace COMMIT
        const client = await pool.connect();
        try {
            await client.query('BEGIN');
            const { rows } = await client.query<{ familia_id: string }>(
                'UPDATE refresh_tokens SET usado_en = NOW() WHERE token_hash = $1 RETURNING familia_id',
                [huella(cookieParaEnviar(otra))],
            );
            await client.query(
                `INSERT INTO refresh_tokens (usuario_id, familia_id, token_hash, expira_en)
                 VALUES ($1, $2, $3, NOW() + INTERVAL '1 day')`,
                [id, rows[0]?.familia_id, huella('renovacion-en-curso')],
            );

            // then() dispara la petición ya, sin esperar la respuesta
            const cambio = cambiar(actual, { passwordActual: PASSWORD, passwordNueva: NUEVA }).then(
                (res) => res,
            );
            let bloqueado = false;
            for (let i = 0; i < 100 && !bloqueado; i++) {
                await new Promise((r) => setTimeout(r, 50));
                const espera = await pool.query(
                    "SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'",
                );
                bloqueado = espera.rows.length > 0;
            }
            assert.ok(bloqueado, 'el cambio debería esperar a la renovación en curso');
            await client.query('COMMIT');
            assert.equal((await cambio).status, 204);
        } finally {
            client.release();
        }

        const { rows } = await pool.query<{ revocado: boolean }>(
            'SELECT revocado_en IS NOT NULL AS revocado FROM refresh_tokens WHERE token_hash = $1',
            [huella('renovacion-en-curso')],
        );
        assert.equal(rows[0]?.revocado, true);
    });

    it('queda auditado con cuántas sesiones se cerraron y sin guardar contraseñas', async () => {
        const { email, id } = await nuevoUsuario();
        const actual = await iniciarSesion(email);
        await iniciarSesion(email);
        await cambiar(actual, { passwordActual: PASSWORD, passwordNueva: NUEVA }).expect(204);

        const { rows } = await pool.query<{ actor_id: number; detalle: Record<string, unknown> }>(
            "SELECT actor_id, detalle FROM audit_log WHERE accion = 'password_cambiada' AND objetivo_id = $1",
            [id],
        );
        assert.equal(rows.length, 1);
        assert.equal(rows[0]?.actor_id, id);
        assert.deepEqual(rows[0]?.detalle, { sesiones_cerradas: 1, sesion_conservada: true });
    });

    it('el 6º intento en 15 minutos da 429 DEMASIADOS_CAMBIOS_PASSWORD', async () => {
        const { email } = await nuevoUsuario();
        const sesion = await iniciarSesion(email);
        for (let i = 0; i < 5; i++) {
            const res = await cambiar(sesion, {
                passwordActual: 'equivocada1',
                passwordNueva: NUEVA,
            });
            assert.equal(res.status, 400);
        }
        const res = await cambiar(sesion, { passwordActual: PASSWORD, passwordNueva: NUEVA });
        assert.equal(res.status, 429);
        assert.equal(res.body.code, 'DEMASIADOS_CAMBIOS_PASSWORD');
    });
});
