import { Router } from 'express';
import auth, { usuarioActual } from '../middlewares/auth.js';
import { rateLimit } from '../middlewares/rateLimit.js';
import { sinCache } from './resenas.router.js';
import * as ctrl from '../controllers/auth_controller.js';

const router = Router();

// Aquí viajan tokens y datos de la persona: ningún intermediario (CDN, proxy) debe guardar la respuesta
router.use(sinCache);

// req.ip es "string | undefined" en los tipos; si faltara, todas esas peticiones comparten un contador
const limitePorIp = rateLimit({
    ventanaMs: 15 * 60 * 1000,
    max: 20,
    clave: (req) => req.ip ?? 'ip-desconocida',
    code: 'DEMASIADAS_PETICIONES',
});
const limitePorEmail = rateLimit({
    ventanaMs: 15 * 60 * 1000,
    max: 5,
    clave: (req) =>
        String(req.body?.email ?? '')
            .trim()
            .toLowerCase(),
    code: 'DEMASIADOS_INTENTOS',
});
// contador propio: registrarse no gasta intentos de login
const limiteRegistroPorIp = rateLimit({
    ventanaMs: 60 * 60 * 1000,
    max: 10,
    clave: (req) => req.ip ?? 'ip-desconocida',
    code: 'DEMASIADOS_REGISTROS',
});
// El refresh lo llama el frontend solo, cada vez que vence el access token: límite holgado
const limiteRefreshPorIp = rateLimit({
    ventanaMs: 15 * 60 * 1000,
    max: 60,
    clave: (req) => req.ip ?? 'ip-desconocida',
    code: 'DEMASIADOS_REFRESCOS',
});

// Por usuario y no por IP: con un access token robado nadie puede adivinar la contraseña actual a fuerza bruta
const limiteCambioPassword = rateLimit({
    ventanaMs: 15 * 60 * 1000,
    max: 5,
    clave: (req) => `usuario:${usuarioActual(req).id}`,
    code: 'DEMASIADOS_CAMBIOS_PASSWORD',
});

router.post('/login', limitePorIp, limitePorEmail, ctrl.login);
router.post('/registrar', limiteRegistroPorIp, ctrl.registrar);
router.post('/refresh', limiteRefreshPorIp, ctrl.refrescar);
router.post('/logout', ctrl.logout);
router.post('/logout-todo', auth, ctrl.logoutTodo);
router.get('/me', auth, ctrl.me);
router.post('/cambiar-password', auth, limiteCambioPassword, ctrl.cambiarPassword);

export default router;
