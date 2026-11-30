import { z } from 'zod';
import { ROLES } from '../types/dominio.js';
import { ERROR_CUERPO, textoFiltro, textoObligatorio, vacioComoAusente } from './comunes.js';

export const esquemaNombre = textoObligatorio(
    'El nombre es obligatorio',
    100,
    'El nombre no puede superar 100 caracteres',
);

// trim y toLowerCase se aplican antes de validar: el email queda normalizado.
export const esquemaEmail = z
    .string('El correo es obligatorio')
    .trim()
    .toLowerCase()
    .min(1, 'El correo es obligatorio')
    .max(150, 'El email no puede superar los 150 caracteres')
    .regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/, 'El formato del email no es válido');

// bcrypt solo lee los primeros 72 BYTES (no caracteres): una "ñ" ocupa 2 y un emoji 4.
// Con más bytes ignoraría el final en silencio y dos contraseñas distintas valdrían lo mismo.
const MAX_BYTES_PASSWORD = 72;

// La contraseña NO se recorta (los espacios cuentan), pero una de solo espacios es "vacía".
// El mínimo cuenta caracteres; el máximo cuenta bytes.
export const esquemaPassword = z
    .string('La contraseña es obligatoria')
    .refine((p) => p.trim() !== '', 'La contraseña es obligatoria')
    .min(8, 'Debe contener minimo 8 caracteres')
    .refine(
        (p) => Buffer.byteLength(p, 'utf8') <= MAX_BYTES_PASSWORD,
        `No puede superar ${MAX_BYTES_PASSWORD} bytes (los acentos y emojis ocupan más de uno)`,
    );

export const esquemaActualizarUsuario = z.object(
    { nombre: esquemaNombre, email: esquemaEmail },
    ERROR_CUERPO,
);

export const esquemaRol = z.object(
    { rol: z.enum(ROLES, `El rol debe ser uno de: ${ROLES.join(', ')}`) },
    ERROR_CUERPO,
);

export const esquemaRegistro = z.object(
    { nombre: esquemaNombre, email: esquemaEmail, password: esquemaPassword },
    ERROR_CUERPO,
);

// En el login no se revela qué regla falló: el mismo mensaje para todo (y la misma respuesta
// 401 si el usuario no existe o la clave es incorrecta). El email solo se normaliza.
const OBLIGATORIOS = 'Email y contraseñas son obligatorios';
export const esquemaLogin = z.object(
    {
        email: z.string(OBLIGATORIOS).trim().toLowerCase(),
        password: z.string(OBLIGATORIOS).refine((p) => p.trim() !== '', OBLIGATORIOS),
    },
    { error: OBLIGATORIOS },
);

// GET /usuarios?q=&rol=  (q busca en nombre o email; ?q=a&q=b llega como arreglo y se rechaza con 400)
export const esquemaFiltroUsuarios = z.object(
    {
        q: textoFiltro('q'),
        rol: vacioComoAusente(z.enum(ROLES, `rol debe ser: ${ROLES.join(', ')}`).optional()),
    },
    ERROR_CUERPO,
);

export type FiltroUsuarios = z.output<typeof esquemaFiltroUsuarios>;

// POST /auth/cambiar-password. La contraseña nueva cumple las mismas reglas que al registrarse. La actual
// solo debe venir: si es correcta lo decide el servicio comparando con el hash (no se revelan reglas).
const ACTUAL_OBLIGATORIA = 'La contraseña actual es obligatoria';
export const esquemaCambiarPassword = z
    .object(
        {
            passwordActual: z
                .string(ACTUAL_OBLIGATORIA)
                .refine((p) => p.trim() !== '', ACTUAL_OBLIGATORIA),
            passwordNueva: esquemaPassword,
        },
        ERROR_CUERPO,
    )
    .refine((d) => d.passwordNueva !== d.passwordActual, {
        message: 'La contraseña nueva debe ser distinta de la actual',
        path: ['passwordNueva'],
    });
