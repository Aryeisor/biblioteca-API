import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

// env.ts valida al importarse y termina el proceso: cada caso lo carga en un proceso aparte.
const arrancar = (variable: string, valor: string) =>
    spawnSync(process.execPath, ['--import', 'tsx', '--eval', "import('./src/config/env.ts')"], {
        env: { ...process.env, [variable]: valor },
        encoding: 'utf8',
    });

describe('Configuración: enteros opcionales', () => {
    const rangos = { REFRESH_TOKEN_DIAS: 90, PRESTAMO_DIAS: 365, PRESTAMOS_MAX_ACTIVOS: 100 };

    for (const [variable, max] of Object.entries(rangos)) {
        for (const valor of ['', '0', String(max + 1), '1.5', 'abc']) {
            it(`${variable}="${valor}" impide arrancar`, () => {
                const { status, stdout } = arrancar(variable, valor);
                assert.equal(status, 1);
                assert.ok(stdout.includes(`${variable} invalido`));
            });
        }

        it(`${variable} acepta los extremos 1 y ${max}`, () => {
            assert.equal(arrancar(variable, '1').status, 0);
            assert.equal(arrancar(variable, String(max)).status, 0);
        });
    }
});
