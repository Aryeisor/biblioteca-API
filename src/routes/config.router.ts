import { Router } from 'express';
import { config } from '../config/env.js';

const router = Router();

// Política de préstamos para que los clientes no copien los valores a mano. Pública: no hay datos
// sensibles. Se lee de `config` en cada petición (no se copia al cargar el módulo).
router.get('/', (_req, res) => {
    res.json({
        prestamo_dias: config.prestamoDias,
        prestamos_max_activos: config.prestamosMaxActivos,
    });
});

export default router;
