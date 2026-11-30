import { beforeEach } from 'node:test';
import request from 'supertest';
import app from '../src/app.js';
import pool from '../src/config/db.js';
import { config } from '../src/config/env.js';
import { reiniciarLimites } from '../src/middlewares/rateLimit.js';
import type { Libro, Rol } from '../src/types/dominio.js';

// Un usuario ya registrado y con sesión iniciada: lo que devuelve crearUsuarioConToken
export type Sesion = { id: number; token: string };
export type AutorApi = { id: number; nombre: string };

// Supertest usa siempre la misma IP: vaciar los contadores antes de cada test (límites reales, sin desactivarlos)
beforeEach(reiniciarLimites);

// Red de seguridad: nunca tocar la base real
if (!process.env.DB_NAME?.endsWith('_test')) {
    throw new Error(`DB_NAME debe terminar en "_test" (valor actual: "${process.env.DB_NAME}")`);
}

// Los tests prestan muchos libros al mismo usuario: el tope real (PRESTAMOS_MAX_ACTIVOS, 3 por defecto) los
// frenaría. Se sube aquí para todos; los tests del límite lo bajan y lo restauran (ver prestamos.test.ts).
config.prestamosMaxActivos = 100;

export const api = request(app);

export const limpiarTablas = () =>
    pool.query('TRUNCATE prestamos, libros, autores, usuarios, audit_log RESTART IDENTITY CASCADE');

export const cerrarPool = () => pool.end();

// rol se asigna por SQL (como el primer admin): la API siempre registra como lector
export const crearUsuarioConToken = async (
    nombre: string,
    email: string,
    password = 'clave12345',
    rol?: Rol,
): Promise<Sesion> => {
    const { body: usuario } = await api
        .post('/auth/registrar')
        .send({ nombre, email, password })
        .expect(201);
    if (rol) await pool.query('UPDATE usuarios SET rol = $1 WHERE id = $2', [rol, usuario.id]);
    const { body } = await api.post('/auth/login').send({ email, password }).expect(200);
    return { id: usuario.id, token: body.token };
};

export const crearAutor = async (token: string, nombre: string): Promise<AutorApi> => {
    const { body } = await api
        .post('/autores')
        .set('Authorization', `Bearer ${token}`)
        .send({ nombre })
        .expect(201);
    return body;
};

type DatosNuevoLibro = { titulo: string; autorId: number; stock?: number; isbn?: string };

export const crearLibro = async (
    token: string,
    { titulo, autorId, stock, isbn }: DatosNuevoLibro,
): Promise<Libro> => {
    const { body } = await api
        .post('/libros')
        .set('Authorization', `Bearer ${token}`)
        .send({ titulo, autorId, stock, isbn })
        .expect(201);
    return body;
};
