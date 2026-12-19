import { Router } from 'express';
import * as ctrl from '../controllers/generos_controller.js';

const router = Router();

router.get('/', ctrl.listar);

export default router;
