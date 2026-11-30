import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { api, cerrarPool } from './helpers.js';

after(cerrarPool);

// La spec se lee por líneas (sin librería YAML): las rutas van con 2 espacios de sangría bajo `paths:`,
// los métodos con 4 y los componentes (`components:`) con 2 (sección) y 4 (nombre).
const lineas = readFileSync(new URL('../docs/openapi.yaml', import.meta.url), 'utf8').split(
    /\r?\n/,
);

type Metodo = 'get' | 'post' | 'put' | 'patch' | 'delete';

const operaciones: { ruta: string; metodo: Metodo; operationId: string }[] = [];
const componentes = new Set<string>();

let seccion = '';
let ruta = '';
let metodo: Metodo | null = null;
for (const linea of lineas) {
    if (/^\S/.test(linea)) {
        seccion = linea.replace(/:.*/, '');
        ruta = '';
        metodo = null;
        continue;
    }
    if (seccion === 'paths') {
        const r = /^ {2}(\/\S*):\s*$/.exec(linea);
        if (r?.[1]) {
            ruta = r[1];
            metodo = null;
            continue;
        }
        const m = /^ {4}(get|post|put|patch|delete):\s*$/.exec(linea);
        if (m?.[1] && ruta) {
            metodo = m[1] as Metodo;
            continue;
        }
        const o = /^ {6}operationId:\s*(\S+)\s*$/.exec(linea);
        if (o?.[1] && ruta && metodo) operaciones.push({ ruta, metodo, operationId: o[1] });
    } else if (seccion === 'components') {
        const s = /^ {2}(\w+):\s*$/.exec(linea);
        if (s?.[1]) {
            ruta = s[1];
            continue;
        }
        const n = /^ {4}(\w+):/.exec(linea);
        if (n?.[1] && ruta) componentes.add(`${ruta}/${n[1]}`);
    }
}

describe('docs/openapi.yaml', () => {
    it('documenta operaciones y cada operationId es único', () => {
        assert.ok(operaciones.length > 20);
        const ids = operaciones.map((o) => o.operationId);
        assert.equal(new Set(ids).size, ids.length);
    });

    it('todos los $ref apuntan a un componente que existe', () => {
        const refs = new Set(
            lineas
                .flatMap((l) => [...l.matchAll(/\$ref:\s*'#\/components\/(\w+\/\w+)'/g)])
                .map((m) => m[1] ?? ''),
        );
        assert.ok(refs.size > 0);
        for (const r of refs) assert.ok(componentes.has(r), `$ref roto: #/components/${r}`);
    });

    // Una ruta documentada que la API no tiene respondería 404 RUTA_NO_ENCONTRADA
    for (const op of operaciones) {
        it(`${op.metodo.toUpperCase()} ${op.ruta} existe en la API`, async () => {
            const url = op.ruta.replace(/\{\w+\}/g, '999999');
            const res = await api[op.metodo](url);
            assert.notEqual(res.body?.code, 'RUTA_NO_ENCONTRADA');
        });
    }
});
