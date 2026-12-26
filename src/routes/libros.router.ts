import { Router } from 'express';
import * as ctrl from '../controllers/libros_controller.js';
import * as resenasCtrl from '../controllers/resenas_controller.js';
import * as portadasCtrl from '../controllers/portadas_controller.js';
import { limiteResenas, sinCache } from './resenas.router.js';
import auth, { usuarioActual } from '../middlewares/auth.js';
import { authorize } from '../middlewares/authorize.js';
import { leerImagen } from '../middlewares/leerImagen.js';
import { rateLimit } from '../middlewares/rateLimit.js';

// Convertir una imagen cuesta CPU y memoria: por usuario, no por IP (varios bibliotecarios comparten red)
const limitePortadas = rateLimit({
    ventanaMs: 60 * 1000,
    max: 30,
    clave: (req) => `portadas:${usuarioActual(req).id}`,
    code: 'DEMASIADAS_PETICIONES',
});

const router = Router();

router.get('/', ctrl.listar);
// Antes de /:id: si no, "populares" se tomaría como un id (400)
router.get('/populares', ctrl.populares);
router.get('/:id', ctrl.obtenerPorId);
router.get('/:id/resenas', resenasCtrl.listar);
// Por usuario (con token): Cache-Control va antes de auth para que el 401 tampoco se guarde
const todos = authorize('lector', 'bibliotecario', 'admin');
router.get('/:id/resena', sinCache, auth, todos, resenasCtrl.propia);
router.put('/:id/resena', sinCache, auth, todos, limiteResenas, resenasCtrl.guardar);
router.post('/', auth, authorize('bibliotecario', 'admin'), ctrl.crear);
router.put('/:id', auth, authorize('bibliotecario', 'admin'), ctrl.actualizar);
router.patch('/:id/stock', auth, authorize('bibliotecario', 'admin'), ctrl.actualizarStock);
// leerImagen va al final: la imagen no se lee hasta saber que quien la envía tiene permiso
const personal = authorize('bibliotecario', 'admin');
router.put('/:id/portada', auth, personal, limitePortadas, ...leerImagen, portadasCtrl.guardar);
router.delete('/:id/portada', auth, personal, limitePortadas, portadasCtrl.quitar);
router.delete('/:id', auth, authorize('admin'), ctrl.eliminar);

export default router;
