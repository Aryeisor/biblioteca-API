import { Router } from 'express';
import * as ctrl from '../controllers/favoritos_controller.js';
import auth, { usuarioActual } from '../middlewares/auth.js';
import { authorize } from '../middlewares/authorize.js';
import { rateLimit } from '../middlewares/rateLimit.js';

const router = Router();

// Respuestas por usuario: ningún caché compartido (proxy, CDN) debe guardarlas ni mezclarlas con las
// públicas de /libros.
router.use((_req, res, next) => {
    res.set('Cache-Control', 'private, no-store');
    next();
});
router.use(auth);

// Por usuario y no por IP: frena el spam de escrituras con un mismo token. Holgado para uso normal.
const limiteEscritura = rateLimit({
    ventanaMs: 60 * 1000,
    max: 60,
    clave: (req) => `favoritos:${usuarioActual(req).id}`,
    code: 'DEMASIADAS_PETICIONES',
});

const todos = authorize('lector', 'bibliotecario', 'admin');
router.get('/', todos, ctrl.listar);
router.get('/ids', todos, ctrl.ids);
router.put('/:libroId', todos, limiteEscritura, ctrl.marcar);
router.delete('/:libroId', todos, limiteEscritura, ctrl.desmarcar);

export default router;
