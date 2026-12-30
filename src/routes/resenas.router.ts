import { Router, type RequestHandler } from 'express';
import * as ctrl from '../controllers/resenas_controller.js';
import auth, { usuarioActual } from '../middlewares/auth.js';
import { authorize } from '../middlewares/authorize.js';
import { rateLimit } from '../middlewares/rateLimit.js';

// Los dos se reusan en las rutas anidadas de libros.router.ts; sinCache, también en auth.router.ts
export const sinCache: RequestHandler = (_req, res, next) => {
    res.set('Cache-Control', 'private, no-store');
    next();
};

export const limiteResenas = rateLimit({
    ventanaMs: 60 * 1000,
    max: 20,
    clave: (req) => `resenas:${usuarioActual(req).id}`,
    code: 'DEMASIADAS_PETICIONES',
});

const router = Router();

router.delete(
    '/:id',
    sinCache,
    auth,
    authorize('lector', 'bibliotecario', 'admin'),
    limiteResenas,
    ctrl.eliminar,
);

export default router;
