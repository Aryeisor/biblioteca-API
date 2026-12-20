import { Router } from 'express';
import * as ctrl from '../controllers/libros_controller.js';
import * as resenasCtrl from '../controllers/resenas_controller.js';
import { limiteResenas, sinCache } from './resenas.router.js';
import auth from '../middlewares/auth.js';
import { authorize } from '../middlewares/authorize.js';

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
router.delete('/:id', auth, authorize('admin'), ctrl.eliminar);

export default router;
