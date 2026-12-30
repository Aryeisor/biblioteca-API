import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

// env.ts valida al importarse y termina el proceso: cada caso lo carga en un proceso aparte.
const arrancarCon = (variables: Record<string, string>) =>
    spawnSync(process.execPath, ['--import', 'tsx', '--eval', "import('./src/config/env.ts')"], {
        env: { ...process.env, ...variables },
        encoding: 'utf8',
    });
const arrancar = (variable: string, valor: string) => arrancarCon({ [variable]: valor });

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

describe('Configuración: ARCHIVOS_URL', () => {
    it('algo que no es una URL http(s) impide arrancar', () => {
        for (const valor of ['portadas', 'ftp://ejemplo.com', '/archivos']) {
            const { status, stdout } = arrancar('ARCHIVOS_URL', valor);
            assert.equal(status, 1);
            assert.ok(stdout.includes('ARCHIVOS_URL invalida'));
        }
    });

    it('vacía usa el valor por defecto (docker compose la pasa vacía si no está en .env)', () => {
        assert.equal(arrancar('ARCHIVOS_URL', '').status, 0);
    });
});

describe('Configuración: portadas en S3', () => {
    // Vacías y no ausentes: dotenv rellenaría las que falten con tu .env
    const vacias = {
        AWS_REGION: '',
        AWS_ACCESS_KEY_ID: '',
        AWS_SECRET_ACCESS_KEY: '',
        ARCHIVOS_URL: '',
    };

    it('S3_BUCKET sin credenciales impide arrancar y dice todo lo que falta', () => {
        const { status, stdout } = arrancarCon({ ...vacias, S3_BUCKET: 'portadas' });
        assert.equal(status, 1);
        for (const variable of Object.keys(vacias)) assert.ok(stdout.includes(variable));
    });

    it('completa, arranca; sin S3_BUCKET nada de eso hace falta', () => {
        const completa = {
            S3_BUCKET: 'portadas',
            AWS_REGION: 'us-east-1',
            AWS_ACCESS_KEY_ID: 'clave',
            AWS_SECRET_ACCESS_KEY: 'secreto',
            ARCHIVOS_URL: 'https://portadas.ejemplo.com',
        };
        assert.equal(arrancarCon(completa).status, 0);
        assert.equal(arrancarCon({ ...vacias, S3_BUCKET: '' }).status, 0);
    });
});
