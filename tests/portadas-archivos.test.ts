import { describe, it, before, after, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import {
    almacenArchivos,
    usarAlmacenArchivos,
    type AlmacenArchivos,
} from '../src/archivos/almacen.js';
import { crearAlmacenDisco } from '../src/archivos/almacenDisco.js';
import { archivosDe, eliminarPortada, guardarPortada } from '../src/portadas/archivos.js';
import { cajaGrande, procesarPortada } from '../src/portadas/procesar.js';
import { limitarConcurrencia } from '../src/utils/concurrencia.js';

// Sin base de datos ni HTTP: aquí solo hay archivos e imágenes generadas al momento.

const lienzo = (width: number, height: number, channels: 3 | 4 = 3) =>
    sharp({ create: { width, height, channels, background: { r: 200, g: 30, b: 30, alpha: 0 } } });
const jpeg = (ancho: number, alto: number) => lienzo(ancho, alto).jpeg().toBuffer();
const medir = async (imagen: Buffer): Promise<[string, number, number]> => {
    const { format, width, height } = await sharp(imagen).metadata();
    return [format, width, height];
};
const conCodigo = (code: string) => (err: unknown) =>
    (err as { status?: number }).status === 400 && (err as { code?: string }).code === code;

describe('almacén en disco', () => {
    let carpeta: string;
    let almacen: AlmacenArchivos;
    before(async () => {
        carpeta = await mkdtemp(path.join(tmpdir(), 'archivos-'));
        almacen = crearAlmacenDisco(carpeta);
    });
    after(() => rm(carpeta, { recursive: true, force: true }));

    it('guarda creando las carpetas, sin dejar temporales, y elimina', async () => {
        await almacen.guardar('portadas/1/a.webp', Buffer.from('hola'), 'image/webp');
        assert.equal(await readFile(path.join(carpeta, 'portadas/1/a.webp'), 'utf8'), 'hola');
        assert.deepEqual(await readdir(path.join(carpeta, 'portadas/1')), ['a.webp']);
        await almacen.eliminar('portadas/1/a.webp');
        assert.deepEqual(await readdir(path.join(carpeta, 'portadas/1')), []);
    });

    it('eliminar algo que no existe no falla', async () => {
        await almacen.eliminar('portadas/9/nada.webp');
    });

    it('si no puede terminar de guardar, falla y borra el temporal', async () => {
        // Ya hay una carpeta con ese nombre: escribir el temporal funciona, renombrarlo no
        await mkdir(path.join(carpeta, 'portadas/2/b.webp'), { recursive: true });
        await assert.rejects(almacen.guardar('portadas/2/b.webp', Buffer.from('x'), 'image/webp'));
        assert.deepEqual(await readdir(path.join(carpeta, 'portadas/2')), ['b.webp']);
    });

    it('rechaza una clave que se sale de la carpeta', async () => {
        for (const clave of ['../fuera.webp', 'portadas/../../fuera.webp', '/etc/passwd', '']) {
            await assert.rejects(almacen.guardar(clave, Buffer.from('x'), 'image/webp'));
            await assert.rejects(almacen.eliminar(clave));
        }
    });
});

describe('procesar una portada', () => {
    it('acepta JPEG, PNG y WebP y entrega dos WebP 2:3', async () => {
        for (const original of [
            await jpeg(1600, 2400),
            await lienzo(1600, 2400).png().toBuffer(),
            await lienzo(1600, 2400).webp().toBuffer(),
        ]) {
            const { mini, grande } = await procesarPortada(original);
            assert.deepEqual(await medir(mini), ['webp', 300, 450]);
            assert.deepEqual(await medir(grande), ['webp', 600, 900]);
        }
    });

    it('recorta a 2:3 las muy anchas y las muy altas, y nunca agranda', async () => {
        assert.deepEqual(cajaGrande(3000, 1000), { width: 600, height: 900 });
        assert.deepEqual(cajaGrande(3000, 600), { width: 400, height: 600 });
        assert.deepEqual(cajaGrande(400, 3000), { width: 400, height: 600 });
        assert.deepEqual(cajaGrande(300, 450), { width: 300, height: 450 });
        const { mini, grande } = await procesarPortada(await jpeg(3000, 600));
        assert.deepEqual(await medir(grande), ['webp', 400, 600]);
        assert.deepEqual(await medir(mini), ['webp', 300, 450]);
    });

    it('mide después de girar la foto y quita los metadatos', async () => {
        // Guardada acostada (900 x 400), pero su EXIF dice que va vertical (400 x 900)
        const acostada = await lienzo(900, 400)
            .withExif({ IFD0: { Copyright: 'secreto' } })
            .withMetadata({ orientation: 6 })
            .jpeg()
            .toBuffer();
        const { grande } = await procesarPortada(acostada);
        assert.deepEqual(await medir(grande), ['webp', 400, 600]);
        const { exif, orientation } = await sharp(grande).metadata();
        assert.equal(exif, undefined);
        assert.equal(orientation, undefined);
    });

    it('convierte a sRGB un JPEG en CMYK (el formato de imprenta)', async () => {
        const cmyk = await lienzo(600, 900).toColourspace('cmyk').jpeg().toBuffer();
        assert.equal((await sharp(cmyk).metadata()).space, 'cmyk');
        const { grande } = await procesarPortada(cmyk);
        const { space, channels } = await sharp(grande).metadata();
        assert.deepEqual([space, channels], ['srgb', 3]);
    });

    it('una imagen de menos de 300 x 450 da PORTADA_PEQUENA', async () => {
        for (const [ancho, alto] of [
            [299, 450],
            [300, 449],
        ] as const)
            await assert.rejects(
                procesarPortada(await jpeg(ancho, alto)),
                conCodigo('PORTADA_PEQUENA'),
            );
    });

    it('rechaza lo que no es JPEG, PNG o WebP, aunque sea una imagen', async () => {
        const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="900"/>';
        for (const original of [
            Buffer.alloc(0),
            Buffer.from('<html><script>alert(1)</script></html>'),
            Buffer.from(svg),
            await lienzo(600, 900).gif().toBuffer(),
            await lienzo(600, 900).tiff().toBuffer(),
        ])
            await assert.rejects(procesarPortada(original), conCodigo('PORTADA_INVALIDA'));
    });

    it('rechaza una imagen cortada (con su causa) y una que pasa de 40 megapíxeles', async () => {
        const entera = await jpeg(1600, 2400);
        await assert.rejects(
            procesarPortada(entera.subarray(0, Math.floor(entera.length / 2))),
            (err: Error) => conCodigo('PORTADA_INVALIDA')(err) && err.cause instanceof Error,
        );
        const bomba = await lienzo(8000, 6000).png().toBuffer();
        assert.ok(bomba.length < 1_000_000); // pesa poco: el límite de bytes no la detendría
        await assert.rejects(procesarPortada(bomba), conCodigo('PORTADA_DEMASIADO_GRANDE'));
    });

    it('un PNG transparente queda sobre blanco', async () => {
        const { mini } = await procesarPortada(await lienzo(600, 900, 4).png().toBuffer());
        const { data, info } = await sharp(mini).raw().toBuffer({ resolveWithObject: true });
        assert.equal(info.channels, 3);
        assert.ok((data[0] ?? 0) > 250);
    });
});

describe('guardar y eliminar una portada', () => {
    const imagen = { mini: Buffer.from('m'), grande: Buffer.from('g') };
    let archivos: Map<string, Buffer>;
    let anterior: AlmacenArchivos;
    const enMemoria = (): AlmacenArchivos => ({
        guardar: async (clave, datos) => void archivos.set(clave, datos),
        eliminar: async (clave) => void archivos.delete(clave),
    });

    beforeEach(() => {
        archivos = new Map();
        anterior = usarAlmacenArchivos(enMemoria());
    });
    afterEach(() => usarAlmacenArchivos(anterior));

    it('guarda los dos tamaños con una clave nueva cada vez y elimina los dos', async () => {
        const clave = await guardarPortada(12, imagen);
        assert.match(clave, /^portadas\/12\/[0-9a-f-]{36}$/);
        assert.deepEqual([...archivos.keys()], Object.values(archivosDe(clave)));
        assert.notEqual(await guardarPortada(12, imagen), clave);
        await eliminarPortada(clave);
        assert.equal(archivos.size, 2); // quedan los de la segunda
    });

    it('si falla el segundo archivo, no deja el primero suelto', async () => {
        const almacen = enMemoria();
        usarAlmacenArchivos({
            ...almacen,
            guardar: async (clave, datos, tipo) => {
                if (clave.endsWith('-600.webp')) throw new Error('disco lleno');
                await almacen.guardar(clave, datos, tipo);
            },
        });
        await assert.rejects(guardarPortada(12, imagen), /disco lleno/);
        assert.equal(archivos.size, 0);
    });

    it('si falla borrar un tamaño, el otro se borra igual y el error se conoce', async () => {
        const clave = await guardarPortada(12, imagen);
        const almacen = enMemoria();
        usarAlmacenArchivos({
            ...almacen,
            eliminar: async (archivo) => {
                if (archivo.endsWith('-300.webp')) throw new Error('sin permiso');
                await almacen.eliminar(archivo);
            },
        });
        await assert.rejects(eliminarPortada(clave), /sin permiso/);
        assert.deepEqual([...archivos.keys()], [archivosDe(clave).mini]);
    });

    it('sin configurar, falla en vez de perder el archivo', async () => {
        usarAlmacenArchivos(anterior);
        await assert.rejects(almacenArchivos().guardar('a', imagen.mini, 'image/webp'));
    });
});

describe('limitarConcurrencia', () => {
    it('no pasa del máximo, atiende a todos y un fallo no bloquea la cola', async () => {
        const enTurno = limitarConcurrencia(2);
        let activas = 0;
        let maximo = 0;
        const tarea = (n: number) =>
            enTurno(async () => {
                maximo = Math.max(maximo, ++activas);
                await new Promise((r) => setTimeout(r, 5));
                activas--;
                if (n === 1) throw new Error('falla');
                return n;
            });
        const resultados = await Promise.allSettled([0, 1, 2, 3, 4, 5].map(tarea));
        assert.equal(maximo, 2);
        assert.equal(resultados.filter((r) => r.status === 'fulfilled').length, 5);
        assert.equal(await tarea(9), 9);
    });
});
