import express, { Router } from 'express';
import { config } from '../config/env.js';

// Entrega los archivos guardados en disco. Con S3_BUCKET no se usa: el navegador los pide al almacén.
const router = Router();

// helmet pone "same-origin" en toda la API y el navegador bloquearía la imagen en el frontend (otro puerto ya es
// otro origen). Se abre solo aquí: son imágenes públicas.
router.use((_req, res, next) => {
    res.set('Cross-Origin-Resource-Policy', 'cross-origin');
    next();
});

// immutable y un año: cada portada estrena clave, así que una dirección nunca cambia de contenido.
router.use(
    express.static(config.archivosDir, {
        index: false,
        redirect: false,
        immutable: true,
        maxAge: '1y',
    }),
);

// no-store: si un intermediario guardara este 404, seguiría fallando aunque el archivo aparezca.
router.use((_req, res) => {
    res.set('Cache-Control', 'no-store')
        .status(404)
        .json({ code: 'ARCHIVO_NO_ENCONTRADO', message: 'Archivo no encontrado' });
});

export default router;
