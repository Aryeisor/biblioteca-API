import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
    api,
    limpiarTablas,
    cerrarPool,
    crearUsuarioConToken,
    crearAutor,
    crearLibro,
    type AutorApi,
} from './helpers.js';
import pool from '../src/config/db.js';
import * as repoLibros from '../src/repositories/libros_repositories.js';
import type { Libro } from '../src/types/dominio.js';

let token: string;
let autor: AutorApi;
let libro: Libro;

before(async () => {
    await limpiarTablas();
    ({ token } = await crearUsuarioConToken('Admin', 'admin@correo.com', undefined, 'admin'));
    autor = await crearAutor(token, 'Gabriel García Márquez');
    libro = await crearLibro(token, {
        titulo: 'Cien años de soledad',
        autorId: autor.id,
        stock: 3,
        isbn: '111',
    });
});
after(cerrarPool);

const auth = () => ({ Authorization: `Bearer ${token}` });

describe('Libros: lectura pública', () => {
    it('GET /libros es público y devuelve 200', async () => {
        const res = await api.get('/libros');
        assert.equal(res.status, 200);
        assert.ok(Array.isArray(res.body.data));
        assert.equal(res.body.data.length, 1);
        assert.equal(res.body.data[0].total, undefined);
        assert.deepEqual(res.body.paginacion, { pagina: 1, limite: 20, total: 1, totalPaginas: 1 });
    });

    it('GET /libros/:id es público y devuelve 200', async () => {
        const res = await api.get(`/libros/${libro.id}`);
        assert.equal(res.status, 200);
        assert.equal(res.body.titulo, 'Cien años de soledad');
    });

    it('GET /libros/:id inexistente da 404', async () => {
        const res = await api.get('/libros/9999');
        assert.equal(res.status, 404);
    });

    it('GET /libros/:id con id inválido da 400', async () => {
        const res = await api.get('/libros/abc');
        assert.equal(res.status, 400);
    });
});

describe('Libros: creación', () => {
    it('POST /libros sin token da 401', async () => {
        const res = await api.post('/libros').send({ titulo: 'X', autorId: autor.id });
        assert.equal(res.status, 401);
    });

    it('POST /libros con token da 201 e incluye el nombre del autor', async () => {
        const res = await api.post('/libros').set(auth()).send({
            titulo: 'El amor en los tiempos del cólera',
            autorId: autor.id,
            stock: 2,
            isbn: '222',
        });
        assert.equal(res.status, 201);
        assert.equal(res.body.autor, 'Gabriel García Márquez');
        assert.equal(res.body.stock, 2);
    });

    it('POST /libros sin body da 400', async () => {
        const res = await api.post('/libros').set(auth());
        assert.equal(res.status, 400);
    });

    it('un JSON mal formado da 400', async () => {
        const res = await api
            .post('/libros')
            .set('Content-Type', 'application/json')
            .send('{ "titulo": '); // string crudo, no un objeto
        assert.equal(res.status, 400);
    });

    it('POST /libros con autorId inexistente da 404', async () => {
        const res = await api
            .post('/libros')
            .set(auth())
            .send({ titulo: 'Huérfano', autorId: 9999 });
        assert.equal(res.status, 404);
    });

    it('POST /libros con stock negativo da 400', async () => {
        const res = await api
            .post('/libros')
            .set(auth())
            .send({ titulo: 'Negativo', autorId: autor.id, stock: -1 });
        assert.equal(res.status, 400);
    });

    it('POST /libros con ISBN repetido da 409', async () => {
        const res = await api
            .post('/libros')
            .set(auth())
            .send({ titulo: 'Copia', autorId: autor.id, isbn: '111' });
        assert.equal(res.status, 409);
    });
});

describe('Libros: PATCH /libros/:id/stock', () => {
    it('actualiza el stock con un valor válido (200)', async () => {
        const res = await api.patch(`/libros/${libro.id}/stock`).set(auth()).send({ stock: 10 });
        assert.equal(res.status, 200);
        assert.equal(res.body.stock, 10);
    });

    it('rechaza stock negativo (400)', async () => {
        const res = await api.patch(`/libros/${libro.id}/stock`).set(auth()).send({ stock: -5 });
        assert.equal(res.status, 400);
    });

    it('rechaza un body sin stock (400)', async () => {
        const res = await api.patch(`/libros/${libro.id}/stock`).set(auth()).send({});
        assert.equal(res.status, 400);
    });

    it('una petición sin body da 400', async () => {
        const res = await api.patch(`/libros/${libro.id}/stock`).set(auth());
        assert.equal(res.status, 400);
    });

    it('da 404 si el libro no existe', async () => {
        const res = await api.patch('/libros/9999/stock').set(auth()).send({ stock: 1 });
        assert.equal(res.status, 404);
    });
});

describe('Libros: filtro por título', () => {
    it('GET /libros?titulo= filtra sin distinguir mayúsculas', async () => {
        const res = await api.get('/libros').query({ titulo: 'CIEN' });
        assert.equal(res.status, 200);
        assert.equal(res.body.data.length, 1);
        assert.equal(res.body.data[0].titulo, 'Cien años de soledad');
    });

    it('GET /libros?titulo= sin coincidencias devuelve lista vacía', async () => {
        const res = await api.get('/libros').query({ titulo: 'no-existe' });
        assert.equal(res.status, 200);
        assert.deepEqual(res.body.data, []);
        assert.equal(res.body.paginacion.total, 0);
        assert.equal(res.body.paginacion.totalPaginas, 0);
    });

    it('GET /libros?titulo=a&titulo=b (arreglo) da 400, no 500', async () => {
        const res = await api.get('/libros?titulo=a&titulo=b');
        assert.equal(res.status, 400);
    });
});

describe('Libros: paginación', () => {
    // Para este punto ya hay 2 libros: el del before y el creado en "creación".
    it('la página 1 y la 2 traen libros distintos', async () => {
        const p1 = await api.get('/libros').query({ pagina: 1, limite: 1 });
        const p2 = await api.get('/libros').query({ pagina: 2, limite: 1 });
        assert.equal(p1.body.data.length, 1);
        assert.equal(p2.body.data.length, 1);
        assert.notEqual(p1.body.data[0].id, p2.body.data[0].id);
    });

    it('el total cuenta solo los libros que cumplen el filtro, no la página', async () => {
        const res = await api.get('/libros').query({ titulo: 'cien', limite: 1 });
        assert.equal(res.status, 200);
        assert.equal(res.body.paginacion.total, 1); // hay 2 libros, solo 1 coincide
        assert.equal(res.body.paginacion.totalPaginas, 1);
    });

    it('limite=1 parte los resultados en páginas', async () => {
        const res = await api.get('/libros').query({ pagina: 2, limite: 1 });
        assert.equal(res.status, 200);
        assert.equal(res.body.data.length, 1);
        assert.equal(res.body.data[0].titulo, 'El amor en los tiempos del cólera');
        assert.deepEqual(res.body.paginacion, { pagina: 2, limite: 1, total: 2, totalPaginas: 2 });
    });

    it('una página fuera de rango devuelve data vacía pero el total real', async () => {
        const res = await api.get('/libros').query({ pagina: 99, limite: 1 });
        assert.equal(res.status, 200);
        assert.deepEqual(res.body.data, []);
        assert.equal(res.body.paginacion.total, 2);
    });

    for (const query of [
        { limite: 5000 },
        { limite: 0 },
        { pagina: 0 },
        { pagina: 'abc' },
        { limite: 1.5 },
    ]) {
        it(`rechaza ${JSON.stringify(query)} con 400`, async () => {
            const res = await api.get('/libros').query(query);
            assert.equal(res.status, 400);
        });
    }
});

describe('Libros: PUT y DELETE', () => {
    // Van al final: crean y borran sus propios libros, así no alteran los conteos de la paginación.
    let propio: Libro;

    before(async () => {
        propio = await crearLibro(token, {
            titulo: 'Crónica de una muerte anunciada',
            autorId: autor.id,
            stock: 1,
            isbn: '333',
        });
    });

    it('PUT /libros/:id actualiza todos los campos (200)', async () => {
        const res = await api
            .put(`/libros/${propio.id}`)
            .set(auth())
            .send({ titulo: 'Crónica (edición nueva)', autorId: autor.id, stock: 7, isbn: null });
        assert.equal(res.status, 200);
        assert.equal(res.body.titulo, 'Crónica (edición nueva)');
        assert.equal(res.body.stock, 7);
        assert.equal(res.body.isbn, null);
        assert.equal(res.body.autor, 'Gabriel García Márquez');
    });

    // Lo que pasa en el panel: se abre el formulario, alguien pide el libro y luego se guarda.
    it('PUT sin stock no pisa el préstamo hecho mientras se editaba', async () => {
        const libroPrestado = await crearLibro(token, {
            titulo: 'Relato de un náufrago',
            autorId: autor.id,
            stock: 3,
        });
        await api.post('/prestamos').set(auth()).send({ libroId: libroPrestado.id }).expect(201);

        const res = await api
            .put(`/libros/${libroPrestado.id}`)
            .set(auth())
            .send({ titulo: 'Relato de un náufrago (1970)', autorId: autor.id });
        assert.equal(res.status, 200);
        assert.equal(res.body.titulo, 'Relato de un náufrago (1970)');
        assert.equal(res.body.stock, 2);

        // Se borra: los conteos de las pruebas siguientes no lo esperan.
        await pool.query('DELETE FROM prestamos WHERE libro_id = $1', [libroPrestado.id]);
        await api.delete(`/libros/${libroPrestado.id}`).set(auth()).expect(204);
    });

    // Number() convierte los cinco primeros en 0; el último no cabe en el INT de PostgreSQL.
    for (const stock of [null, '', '  ', [], false, 99_999_999_999]) {
        it(`stock ${JSON.stringify(stock)} da 400 en PUT y en PATCH`, async () => {
            const put = await api
                .put(`/libros/${propio.id}`)
                .set(auth())
                .send({ titulo: 'Nada', autorId: autor.id, stock });
            const patch = await api.patch(`/libros/${propio.id}/stock`).set(auth()).send({ stock });
            for (const res of [put, patch]) {
                assert.equal(res.status, 400);
                assert.equal(res.body.errores?.[0]?.campo, 'stock');
            }
        });
    }

    it('POST sin stock lo crea con 0', async () => {
        const nuevo = await crearLibro(token, { titulo: 'Sin ejemplares', autorId: autor.id });
        assert.equal(nuevo.stock, 0);
        await api.delete(`/libros/${nuevo.id}`).set(auth()).expect(204);
    });

    it('PUT /libros/:id inexistente da 404', async () => {
        const res = await api
            .put('/libros/9999')
            .set(auth())
            .send({ titulo: 'Nada', autorId: autor.id });
        assert.equal(res.status, 404);
    });

    it('PUT /libros/:id con el ISBN de otro libro da 409', async () => {
        const res = await api
            .put(`/libros/${propio.id}`)
            .set(auth())
            .send({ titulo: 'Choque', autorId: autor.id, isbn: '111' });
        assert.equal(res.status, 409);
    });

    it('DELETE /libros/:id borra el libro (204) y luego da 404', async () => {
        const borrado = await api.delete(`/libros/${propio.id}`).set(auth());
        assert.equal(borrado.status, 204);

        const otraVez = await api.delete(`/libros/${propio.id}`).set(auth());
        assert.equal(otraVez.status, 404);
    });
});

describe('Libros: filtros, búsqueda y orden', () => {
    let cortazar: AutorApi;
    let rayuela: Libro;
    let bestiario: Libro;

    before(async () => {
        cortazar = await crearAutor(token, 'Julio Cortázar');
        rayuela = await crearLibro(token, {
            titulo: 'Rayuela',
            autorId: cortazar.id,
            stock: 0,
            isbn: 'ISBN-RAY-1',
        });
        bestiario = await crearLibro(token, {
            titulo: 'Bestiario',
            autorId: cortazar.id,
            stock: 2,
            isbn: 'ISBN-BES-1',
        });
    });

    const titulos = (res: { body: { data: { titulo: string }[] } }) =>
        res.body.data.map((l) => l.titulo);

    it('?autorId= trae solo los libros de ese autor', async () => {
        const res = await api.get('/libros').query({ autorId: cortazar.id });
        assert.equal(res.status, 200);
        assert.deepEqual(titulos(res), ['Rayuela', 'Bestiario']);
        assert.equal(res.body.paginacion.total, 2);
    });

    it('?q= busca en título, nombre del autor e ISBN, sin distinguir mayúsculas', async () => {
        const porAutor = await api.get('/libros').query({ q: 'CORTÁZAR' });
        assert.deepEqual(titulos(porAutor).sort(), ['Bestiario', 'Rayuela']);
        const porTitulo = await api.get('/libros').query({ q: 'bestia' });
        assert.deepEqual(titulos(porTitulo), ['Bestiario']);
        const porIsbn = await api.get('/libros').query({ q: 'isbn-ray' });
        assert.deepEqual(titulos(porIsbn), ['Rayuela']);
    });

    it('?isbn= busca dentro del ISBN', async () => {
        const res = await api.get('/libros').query({ isbn: 'bes-1' });
        assert.deepEqual(titulos(res), ['Bestiario']);
    });

    it('?disponible=true trae solo con stock y false solo sin stock', async () => {
        const hay = await api.get('/libros').query({ autorId: cortazar.id, disponible: 'true' });
        assert.deepEqual(titulos(hay), ['Bestiario']);
        const agotados = await api
            .get('/libros')
            .query({ autorId: cortazar.id, disponible: 'false' });
        assert.deepEqual(titulos(agotados), ['Rayuela']);
    });

    it('los filtros se combinan con AND y el total cuenta solo lo filtrado', async () => {
        const res = await api
            .get('/libros')
            .query({ autorId: cortazar.id, q: 'rayuela', disponible: 'true' });
        assert.deepEqual(res.body.data, []);
        assert.equal(res.body.paginacion.total, 0);
    });

    it('?ordenar= y ?direccion= ordenan (con desempate por id)', async () => {
        const base = { autorId: cortazar.id };
        const porTituloDesc = await api
            .get('/libros')
            .query({ ...base, ordenar: 'titulo', direccion: 'desc' });
        assert.deepEqual(titulos(porTituloDesc), ['Rayuela', 'Bestiario']);
        const porTituloAsc = await api.get('/libros').query({ ...base, ordenar: 'titulo' });
        assert.deepEqual(titulos(porTituloAsc), ['Bestiario', 'Rayuela']);
        const porStockDesc = await api
            .get('/libros')
            .query({ ...base, ordenar: 'stock', direccion: 'desc' });
        assert.deepEqual(titulos(porStockDesc), ['Bestiario', 'Rayuela']);
        const porIdDesc = await api.get('/libros').query({ ...base, direccion: 'desc' });
        assert.deepEqual(
            porIdDesc.body.data.map((l: Libro) => l.id),
            [bestiario.id, rayuela.id],
        );
    });

    it('los comodines de LIKE se buscan como texto: ?titulo=% no devuelve todo', async () => {
        for (const comodin of ['%', '_']) {
            const res = await api.get('/libros').query({ titulo: comodin });
            assert.equal(res.status, 200);
            assert.deepEqual(res.body.data, []);
        }
    });

    for (const query of [
        { ordenar: 'password' },
        { ordenar: 'id; DROP TABLE libros' },
        { direccion: 'arriba' },
        { disponible: 'quizas' },
        { autorId: 'abc' },
    ]) {
        it(`rechaza ${JSON.stringify(query)} con 400 VALIDACION_FALLIDA`, async () => {
            const res = await api.get('/libros').query(query);
            assert.equal(res.status, 400);
            assert.equal(res.body.code, 'VALIDACION_FALLIDA');
        });
    }

    it('un filtro repetido (?q=a&q=b) da 400, no 500', async () => {
        assert.equal((await api.get('/libros?q=a&q=b')).status, 400);
        assert.equal((await api.get('/libros?isbn=a&isbn=b')).status, 400);
    });
});

describe('Filtros: valores que la base no admite', () => {
    for (const url of [
        '/libros?autorId=99999999999',
        '/libros/99999999999',
        '/libros?q=%00',
        '/libros?titulo=%00',
        '/libros?isbn=%00',
        '/autores?q=%00',
        '/usuarios?q=%00',
        '/prestamos?libroId=99999999999',
        '/prestamos?usuarioId=99999999999',
    ]) {
        it(`GET ${url} da 400 VALIDACION_FALLIDA, no 500`, async () => {
            const res = await api.get(url).set('Authorization', `Bearer ${token}`);
            assert.equal(res.status, 400);
            assert.equal(res.body.code, 'VALIDACION_FALLIDA');
        });
    }
});

describe('Libros: la búsqueda ignora tildes', () => {
    let autorId: number;

    before(async () => {
        ({ id: autorId } = await crearAutor(token, 'Ramón Núñez'));
        await crearLibro(token, { titulo: 'Árbol de la canción', autorId });
    });

    for (const query of [
        { titulo: 'arbol de la cancion' },
        { titulo: 'ÁRBOL' },
        { titulo: 'cánción' },
        { q: 'cancion' },
        { q: 'ramon nunez' },
    ]) {
        it(`${JSON.stringify(query)} encuentra el libro`, async () => {
            const res = await api.get('/libros').query(query);
            assert.equal(res.status, 200);
            assert.deepEqual(
                res.body.data.map((l: Libro) => l.titulo),
                ['Árbol de la canción'],
            );
            assert.equal(res.body.paginacion.total, 1);
        });
    }
});

describe('Parámetros vacíos en la query: equivalen a no enviarlos', () => {
    for (const url of [
        '/libros?q=&titulo=&isbn=&autorId=&disponible=&ordenar=&direccion=&pagina=&limite=',
        '/autores?q=&pagina=&limite=',
        '/usuarios?q=&rol=&pagina=&limite=',
        '/prestamos?activos=&usuarioId=&libroId=&cursor=&limite=',
        '/auditoria?accion=&actorId=&cursor=&limite=',
    ]) {
        it(`GET ${url} responde igual que sin parámetros`, async () => {
            const auth = { Authorization: `Bearer ${token}` };
            const sinParametros = await api.get(url.split('?')[0]!).set(auth);
            const vacios = await api.get(url).set(auth);
            assert.equal(vacios.status, 200);
            assert.deepEqual(vacios.body, sinParametros.body);
        });
    }

    it('un body con un id vacío sigue siendo un error', async () => {
        const res = await api
            .post('/libros')
            .set('Authorization', `Bearer ${token}`)
            .send({ titulo: 'Sin autor', autorId: '' });
        assert.equal(res.status, 400);
        assert.equal(res.body.errores[0].campo, 'autorId');
    });
});

describe('Libros: descripción', () => {
    const nuevo = (extra: object = {}) =>
        api
            .post('/libros')
            .set(auth())
            .send({ titulo: 'Con descripción', autorId: autor.id, ...extra });

    it('POST con descripción da 201 y la devuelve; GET /:id la trae; GET /libros no', async () => {
        const creado = await nuevo({ descripcion: 'Una novela breve.' });
        assert.equal(creado.status, 201);
        assert.equal(creado.body.descripcion, 'Una novela breve.');

        const detalle = await api.get(`/libros/${creado.body.id}`);
        assert.equal(detalle.body.descripcion, 'Una novela breve.');

        const lista = await api.get('/libros');
        assert.ok(lista.body.data.length > 0);
        for (const l of lista.body.data) assert.ok(!('descripcion' in l));
    });

    it('POST sin descripción da descripcion: null', async () => {
        const res = await nuevo();
        assert.equal(res.status, 201);
        assert.equal(res.body.descripcion, null);
    });

    it('PUT sin el campo conserva la descripción', async () => {
        const { body } = await nuevo({ descripcion: 'Se queda' });
        const res = await api
            .put(`/libros/${body.id}`)
            .set(auth())
            .send({ titulo: 'Editado', autorId: autor.id });
        assert.equal(res.status, 200);
        assert.equal(res.body.titulo, 'Editado');
        assert.equal(res.body.descripcion, 'Se queda');
    });

    for (const vacio of [null, '']) {
        it(`PUT con descripcion ${JSON.stringify(vacio)} la borra`, async () => {
            const { body } = await nuevo({ descripcion: 'Se borra' });
            const res = await api
                .put(`/libros/${body.id}`)
                .set(auth())
                .send({ titulo: 'Editado', autorId: autor.id, descripcion: vacio });
            assert.equal(res.status, 200);
            assert.equal(res.body.descripcion, null);
        });
    }

    it('PATCH /stock devuelve el detalle con la descripción', async () => {
        const { body } = await nuevo({ descripcion: 'Persistente' });
        const res = await api.patch(`/libros/${body.id}/stock`).set(auth()).send({ stock: 4 });
        assert.equal(res.status, 200);
        assert.equal(res.body.descripcion, 'Persistente');
    });

    it('más de 2000 caracteres da 400; exactamente 2000 pasa', async () => {
        const largo = await nuevo({ descripcion: 'a'.repeat(2001) });
        assert.equal(largo.status, 400);
        assert.equal(largo.body.code, 'VALIDACION_FALLIDA');
        assert.equal((await nuevo({ descripcion: 'a'.repeat(2000) })).status, 201);
    });

    it('una descripción con \\u0000 da 400, no 500', async () => {
        const res = await nuevo({ descripcion: 'a\u0000b' });
        assert.equal(res.status, 400);
        assert.equal(res.body.code, 'VALIDACION_FALLIDA');
    });
});

describe('Libros: géneros', () => {
    type Gen = { id: number; nombre: string };
    let cuento: Gen;
    let ensayo: Gen;
    let poesia: Gen;

    before(async () => {
        const { body } = await api.get('/generos');
        // Solo id y nombre: libros_count no viene en los géneros de un libro
        const por = (n: string): Gen => {
            const { id, nombre } = body.data.find((g: Gen) => g.nombre === n);
            return { id, nombre };
        };
        [cuento, ensayo, poesia] = [por('Cuento'), por('Ensayo'), por('Poesía')];
    });

    let n = 0;
    const nuevo = (extra: Record<string, unknown> = {}) =>
        api
            .post('/libros')
            .set(auth())
            .send({ titulo: `Libro con géneros ${++n}`, autorId: autor.id, ...extra });
    const contarLibros = async () =>
        Number((await pool.query('SELECT count(*) FROM libros')).rows[0].count);

    it('POST con dos géneros: 201 con generos ordenados por nombre; detalle y listado los traen', async () => {
        const res = await nuevo({ generoIds: [poesia.id, cuento.id] });
        assert.equal(res.status, 201);
        assert.deepEqual(res.body.generos, [cuento, poesia]);

        const detalle = await api.get(`/libros/${res.body.id}`);
        assert.deepEqual(detalle.body.generos, [cuento, poesia]);

        const lista = await api.get(`/libros?limite=100`);
        const enLista = lista.body.data.find((l: { id: number }) => l.id === res.body.id);
        assert.deepEqual(enLista.generos, [cuento, poesia]);
    });

    it('POST sin generoIds: generos es [] (arreglo, no null) en detalle y listado', async () => {
        const res = await nuevo();
        assert.equal(res.status, 201);
        assert.deepEqual(res.body.generos, []);
        const lista = await api.get('/libros?limite=100');
        const enLista = lista.body.data.find((l: { id: number }) => l.id === res.body.id);
        assert.deepEqual(enLista.generos, []);
    });

    describe('PUT', () => {
        const put = (id: number, extra: Record<string, unknown> = {}) =>
            api
                .put(`/libros/${id}`)
                .set(auth())
                .send({ titulo: 'Editado', autorId: autor.id, ...extra });

        it('sin generoIds conserva; [] los quita; otro conjunto reemplaza', async () => {
            const { body } = await nuevo({ generoIds: [cuento.id] });

            assert.deepEqual((await put(body.id)).body.generos, [cuento]);
            assert.deepEqual(
                (await put(body.id, { generoIds: [ensayo.id, poesia.id] })).body.generos,
                [ensayo, poesia],
            );
            assert.deepEqual((await put(body.id, { generoIds: [] })).body.generos, []);
        });

        it('un género inexistente da 404 y deja los géneros como estaban', async () => {
            const { body } = await nuevo({ generoIds: [cuento.id] });
            const res = await put(body.id, { generoIds: [999999] });
            assert.equal(res.status, 404);
            assert.deepEqual((await api.get(`/libros/${body.id}`)).body.generos, [cuento]);
        });

        it('un libro inexistente da 404 aunque traiga generoIds', async () => {
            assert.equal((await put(999999, { generoIds: [cuento.id] })).status, 404);
        });
    });

    it('generoIds repetidos: 201 y un solo género', async () => {
        const res = await nuevo({ generoIds: [cuento.id, cuento.id] });
        assert.equal(res.status, 201);
        assert.deepEqual(res.body.generos, [cuento]);
    });

    it('un género inexistente da 404 y el libro no se crea', async () => {
        const antes = await contarLibros();
        const res = await nuevo({ generoIds: [cuento.id, 999999] });
        assert.equal(res.status, 404);
        assert.equal(await contarLibros(), antes);
    });

    it('la escritura es atómica: si falla el género, el libro tampoco queda (sin pasar por el servicio)', async () => {
        const antes = await contarLibros();
        await assert.rejects(() =>
            repoLibros.crear({
                titulo: 'Atómico',
                isbn: null,
                autorId: autor.id,
                stock: 0,
                descripcion: undefined,
                generoIds: [999999],
            }),
        );
        assert.equal(await contarLibros(), antes);
    });

    for (const [caso, generoIds] of [
        ['no es un arreglo', 'abc'],
        ['trae el id 0', [0]],
        ['trae un id no numérico', ['x']],
        ['tiene más de 10', Array.from({ length: 11 }, (_, i) => i + 1)],
    ] as const) {
        it(`generoIds inválido (${caso}) da 400`, async () => {
            const res = await nuevo({ generoIds });
            assert.equal(res.status, 400);
            assert.equal(res.body.code, 'VALIDACION_FALLIDA');
        });
    }

    describe('filtro ?genero=', () => {
        it('devuelve solo los de ese género; un libro con dos aparece una vez y el total es correcto', async () => {
            const a = (await nuevo({ titulo: 'Filtro A', generoIds: [ensayo.id, poesia.id] })).body;
            const b = (await nuevo({ titulo: 'Filtro B', generoIds: [ensayo.id] })).body;
            const c = (await nuevo({ titulo: 'Filtro C', generoIds: [cuento.id] })).body;

            const res = await api.get(`/libros?genero=${ensayo.id}&ordenar=id`);
            assert.equal(res.status, 200);
            assert.deepEqual(
                res.body.data.map((l: { id: number }) => l.id),
                [a.id, b.id],
            );
            assert.equal(res.body.paginacion.total, 2);
            assert.ok(!res.body.data.some((l: { id: number }) => l.id === c.id));
        });

        it('?genero=abc da 400; ?genero= vacío equivale a no filtrar', async () => {
            assert.equal((await api.get('/libros?genero=abc')).status, 400);
            const todos = await api.get('/libros');
            assert.equal(
                (await api.get('/libros?genero=')).body.paginacion.total,
                todos.body.paginacion.total,
            );
        });
    });

    it('borrar un libro borra sus filas puente', async () => {
        const { body } = await nuevo({ generoIds: [cuento.id, poesia.id] });
        const cuenta = async () =>
            Number(
                (
                    await pool.query('SELECT count(*) FROM libro_generos WHERE libro_id = $1', [
                        body.id,
                    ])
                ).rows[0].count,
            );
        assert.equal(await cuenta(), 2);
        await api.delete(`/libros/${body.id}`).set(auth()).expect(204);
        assert.equal(await cuenta(), 0);
    });
});
