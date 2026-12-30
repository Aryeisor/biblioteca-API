import { z } from 'zod';
import { AppError } from '../utils/AppError.js';

// Un esquema describe la forma que debe tener un dato. parsear() lo aplica y traduce el fallo
// al formato que ya usa la API: AppError 400 con `message` (el del primer problema, por compatibilidad)
// y `errores` con TODOS los problemas por campo, para que el frontend los muestre junto a cada input.
// Devuelve z.output<S>: el tipo YA validado y transformado (trim, coerción, valores por defecto...).
// `campo` nombra el error cuando Zod no da ruta: un valor suelto, o un body que no es un objeto.
export const parsear = <S extends z.ZodType>(
    esquema: S,
    entrada: unknown,
    campo = 'body',
): z.output<S> => {
    const resultado = esquema.safeParse(entrada);
    if (!resultado.success) {
        const errores = resultado.error.issues.map((i) => ({
            campo: i.path.join('.') || campo,
            mensaje: i.message,
        }));
        throw new AppError(
            400,
            errores[0]?.mensaje ?? 'Datos inválidos',
            'VALIDACION_FALLIDA',
            errores,
        );
    }
    return resultado.data;
};

// Mensaje cuando el body no es un objeto (no llegó, o llegó un arreglo)
export const ERROR_CUERPO = { error: 'El cuerpo de la petición debe ser un objeto JSON' };

// Para parámetros de la query: un valor vacío (?autorId=) es lo mismo que no enviarlo. Un formulario de
// filtros sin rellenar manda "". No usar en bodies ni en los :id de la ruta: ahí "" es un error.
export const vacioComoAusente = <S extends z.ZodType>(esquema: S) =>
    z.preprocess((valor) => (valor === '' ? undefined : valor), esquema);

// Entero positivo. coerce: los ids llegan como texto en la URL ("5"), Zod los convierte con Number().
// El máximo es el de INT en PostgreSQL: un valor mayor haría fallar la consulta con un 500.
export const MAX_INT = 2_147_483_647;
export const esquemaId = (nombre = 'ID') =>
    z.coerce
        .number(`${nombre} inválido`)
        .int(`${nombre} inválido`)
        .min(1, `${nombre} inválido`)
        .max(MAX_INT, `${nombre} inválido`);

// Lo que va DENTRO del cursor opaco: {"id": N}
export const esquemaCursor = z.object({ id: esquemaId('id') });

// Misma firma que tenía en utils/validators.ts, pero con Zod por dentro.
export const validarId = (id: unknown, nombre = 'ID'): number =>
    parsear(esquemaId(nombre), id, nombre === 'ID' ? 'id' : nombre);

// Entero dentro de un rango; si no viene (undefined) usa el valor por defecto.
export const esquemaEntero = (nombre: string, min: number, max: number, porDefecto: number) => {
    const mensaje = `${nombre} debe ser un entero entre ${min} y ${max}`;
    return vacioComoAusente(
        z.coerce
            .number(mensaje)
            .int(mensaje)
            .min(min, mensaje)
            .max(max, mensaje)
            .default(porDefecto),
    );
};

// Paginación por offset (libros y usuarios). 400 en vez de recortar: el cliente se entera del error.
export const esquemaPagina = z.object(
    {
        pagina: esquemaEntero('pagina', 1, Number.MAX_SAFE_INTEGER, 1),
        limite: esquemaEntero('limite', 1, 100, 20),
    },
    ERROR_CUERPO,
);

// Filtro de texto opcional de la query string. ?q=a&q=b llega como arreglo y se rechaza con 400.
// PostgreSQL no admite el carácter nulo (?q=%00) en un texto: sin esta regla respondería 500.
export const textoFiltro = (nombre: string) =>
    z
        .string(`El filtro ${nombre} debe ser texto`)
        .trim()
        .refine((v) => !v.includes('\0'), `El filtro ${nombre} tiene caracteres no válidos`)
        .optional();

// Filtro booleano opcional: la query string solo trae texto, así que se aceptan "true" y "false".
export const booleanoFiltro = (nombre: string) =>
    vacioComoAusente(
        z
            .enum(['true', 'false'], `El filtro ${nombre} debe ser true o false`)
            .transform((valor) => valor === 'true')
            .optional(),
    );

// Texto obligatorio: se recorta (trim) y se valida DESPUÉS de recortar, como antes.
// El carácter nulo se rechaza por lo mismo que en textoFiltro: PostgreSQL no lo admite y sería un 500.
export const textoObligatorio = (obligatorio: string, max: number, excede: string) =>
    z
        .string(obligatorio)
        .trim()
        .min(1, obligatorio)
        .max(max, excede)
        .refine((v) => !v.includes('\0'), 'El texto tiene caracteres no válidos');
