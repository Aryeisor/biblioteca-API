import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type IncomingHttpHeaders, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { S3Client } from '@aws-sdk/client-s3';
import { crearAlmacenS3 } from '../src/archivos/almacenS3.js';

// Un servidor HTTP propio hace de almacén: se comprueba lo que el SDK envía de verdad, sin red ni cuenta.
type Peticion = { metodo?: string; ruta: string; cabeceras: IncomingHttpHeaders; cuerpo: string };

describe('almacén S3', () => {
    let servidor: Server;
    let cliente: S3Client;
    let peticiones: Peticion[];
    let estado: number;

    before(async () => {
        servidor = createServer(async (req, res) => {
            const trozos: Buffer[] = [];
            for await (const trozo of req) trozos.push(trozo as Buffer);
            peticiones.push({
                metodo: req.method,
                ruta: (req.url ?? '').split('?')[0] ?? '',
                cabeceras: req.headers,
                cuerpo: Buffer.concat(trozos).toString(),
            });
            res.statusCode = estado;
            res.end();
        });
        await new Promise<void>((listo) => servidor.listen(0, '127.0.0.1', listo));
        cliente = new S3Client({
            endpoint: `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`,
            region: 'us-east-1',
            credentials: { accessKeyId: 'clave', secretAccessKey: 'secreto' },
            forcePathStyle: true,
            requestChecksumCalculation: 'WHEN_REQUIRED',
            maxAttempts: 1,
        });
    });
    after(async () => {
        cliente.destroy();
        await new Promise((listo) => servidor.close(listo));
    });
    beforeEach(() => {
        peticiones = [];
        estado = 200;
    });

    it('guarda con su clave, su tipo y un año de caché', async () => {
        await crearAlmacenS3('mis-portadas', cliente).guardar(
            'portadas/12/a-300.webp',
            Buffer.from('hola'),
            'image/webp',
        );
        const [subida] = peticiones;
        assert.equal(subida?.metodo, 'PUT');
        assert.equal(subida?.ruta, '/mis-portadas/portadas/12/a-300.webp');
        assert.equal(subida?.cuerpo, 'hola');
        assert.equal(subida?.cabeceras['content-type'], 'image/webp');
        assert.equal(subida?.cabeceras['cache-control'], 'public, max-age=31536000, immutable');
    });

    it('elimina por clave', async () => {
        estado = 204;
        await crearAlmacenS3('mis-portadas', cliente).eliminar('portadas/12/a-300.webp');
        assert.equal(peticiones[0]?.metodo, 'DELETE');
        assert.equal(peticiones[0]?.ruta, '/mis-portadas/portadas/12/a-300.webp');
    });

    it('si el almacén rechaza la petición, falla en vez de perder el archivo', async () => {
        estado = 403;
        const almacen = crearAlmacenS3('mis-portadas', cliente);
        await assert.rejects(almacen.guardar('a', Buffer.from('x'), 'image/webp'));
    });

    it('comprobar exige permiso de escritura y no sube nada', async () => {
        const almacen = crearAlmacenS3('mis-portadas', cliente);
        estado = 204;
        await almacen.comprobar();
        assert.deepEqual(
            peticiones.map((p) => p.metodo),
            ['DELETE'],
        );
        estado = 403;
        await assert.rejects(almacen.comprobar());
    });
});
