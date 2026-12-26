import { Router } from 'express';
import * as ctrl from '../controllers/generos_controller.js';
import auth from '../middlewares/auth.js';
import { authorize } from '../middlewares/authorize.js';

const router = Router();

// Los mismos permisos que autores
router.get('/', ctrl.listar);
router.post('/', auth, authorize('bibliotecario', 'admin'), ctrl.crear);
router.put('/:id', auth, authorize('bibliotecario', 'admin'), ctrl.actualizar);
router.delete('/:id', auth, authorize('admin'), ctrl.eliminar);

export default router;
