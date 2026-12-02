import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import { api, cerrarPool } from './helpers.js';
import { config } from '../src/config/env.js';

after(cerrarPool);

describe('GET /config', () => {
    it('es público y devuelve la política de préstamos', async () => {
        const res = await api.get('/config');
        assert.equal(res.status, 200);
        assert.deepEqual(res.body, {
            prestamo_dias: config.prestamoDias,
            prestamos_max_activos: config.prestamosMaxActivos,
        });
    });

    it('refleja el valor actual de la configuración, no uno copiado al arrancar', async () => {
        const original = config.prestamosMaxActivos;
        config.prestamosMaxActivos = 2;
        try {
            const res = await api.get('/config');
            assert.equal(res.body.prestamos_max_activos, 2);
        } finally {
            config.prestamosMaxActivos = original;
        }
    });
});
