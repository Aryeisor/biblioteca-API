import { DeleteObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import type { AlmacenArchivos } from './almacen.js';

// Guarda los archivos en un almacén compatible con S3 (Neon, Cloudflare R2, Amazon...). El navegador los
// pide directo a ese almacén: la dirección pública sale de ARCHIVOS_URL.
//
// La región, las credenciales y la dirección del servicio las lee el SDK del entorno (AWS_REGION,
// AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY, AWS_ENDPOINT_URL_S3). Sin la última, habla con Amazon.
const crearCliente = (): S3Client =>
    new S3Client({
        // El bucket va en la ruta y no en el dominio: varios servicios compatibles solo aceptan esa forma
        forcePathStyle: true,
        // El SDK añade una suma de verificación propia de Amazon que otros servicios rechazan
        requestChecksumCalculation: 'WHEN_REQUIRED',
        // Sin límite, un almacén que no responde dejaría colgada la petición del bibliotecario.
        // throwOnRequestTimeout: sin él, el SDK solo avisa en el log y sigue esperando.
        requestHandler: {
            connectionTimeout: 5_000,
            requestTimeout: 15_000,
            throwOnRequestTimeout: true,
        },
    });

export const crearAlmacenS3 = (
    bucket: string,
    cliente = crearCliente(),
): AlmacenArchivos & { comprobar: () => Promise<void> } => ({
    // En S3 no hace falta el archivo temporal del disco: un objeto aparece entero o no aparece.
    guardar: async (clave, datos, tipo) => {
        await cliente.send(
            new PutObjectCommand({
                Bucket: bucket,
                Key: clave,
                Body: datos,
                ContentType: tipo,
                // Lo mismo que /archivos: cada portada estrena clave, así que nunca cambia de contenido
                CacheControl: 'public, max-age=31536000, immutable',
            }),
        );
    },
    // Borrar algo que no existe responde bien: así lo define S3
    eliminar: async (clave) => {
        await cliente.send(new DeleteObjectCommand({ Bucket: bucket, Key: clave }));
    },
    // Borra algo que no existe: no sube nada y falla si el bucket no existe o la credencial es de solo lectura
    comprobar: async () => {
        await cliente.send(
            new DeleteObjectCommand({ Bucket: bucket, Key: 'comprobacion-de-arranque' }),
        );
    },
});
