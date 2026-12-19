import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import { api, cerrarPool } from './helpers.js';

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
