import { z } from 'zod';
import {
    ERROR_CUERPO,
    booleanoFiltro,
    esquemaEntero,
    esquemaId,
    vacioComoAusente,
} from './comunes.js';

export const esquemaLimitePrestamos = esquemaEntero('limite', 1, 100, 20);

// GET /prestamos?activos=&vencidos=&usuarioId=&libroId=  (el lector solo puede pedir lo suyo; ver el servicio)
// activos=true deja solo los no devueltos; false u omitido no filtra (no significa "solo devueltos")
export const esquemaFiltroPrestamos = z.object(
    {
        activos: booleanoFiltro('activos'),
        // vencidos=true: solo los no devueltos cuya fecha límite ya pasó (implica activos)
        vencidos: booleanoFiltro('vencidos'),
        usuarioId: vacioComoAusente(esquemaId('usuarioId').optional()),
        libroId: vacioComoAusente(esquemaId('libroId').optional()),
    },
    ERROR_CUERPO,
);
