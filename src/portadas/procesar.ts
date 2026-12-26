import sharp from 'sharp';
import { AppError } from '../utils/AppError.js';
import { limitarConcurrencia } from '../utils/concurrencia.js';

// sharp sabe abrir muchos formatos (SVG, GIF, TIFF, PDF...). Cada uno es código que procesa datos de un
// desconocido: se apagan todos y se encienden solo los tres que aceptamos. Revisar el formato después de abrir
// la imagen llegaría tarde. OJO: vale para todo el proceso, no solo para este archivo.
sharp.block({ operation: ['VipsForeignLoad'] });
sharp.unblock({
    operation: [
        'VipsForeignLoadJpegBuffer',
        'VipsForeignLoadPngBuffer',
        'VipsForeignLoadWebpBuffer',
    ],
});

export const ANCHO_MINI = 300;
export const ANCHO_GRANDE = 600;
const ALTO_MINI = 450;
const CALIDAD = 80;
// Un PNG de 400 KB puede ocupar cientos de MB al abrirse ("bomba de descompresión")
const MAX_PIXELES = 40_000_000;
// Conversiones simultáneas por instancia: acota la memoria y deja CPU para el resto de la API
const enTurno = limitarConcurrencia(2);
// Con solo dos turnos, dos imágenes atascadas bloquearían todas las subidas
const MAX_SEGUNDOS = 10;

export type PortadaProcesada = { mini: Buffer; grande: Buffer };

// `cause` guarda el error de sharp: si el fallo es del servidor y no de la imagen, quien registre el error lo verá.
const invalida = (causa: unknown) =>
    Object.assign(
        new AppError(
            400,
            'El archivo no es una imagen JPEG, PNG o WebP válida',
            'PORTADA_INVALIDA',
        ),
        { cause: causa },
    );

// La mayor caja 2:3 que cabe en la imagen, con tope de 600 x 900. Nunca agranda: una imagen de 400 x 600 se
// queda en 400 x 600. floor y no round: redondear hacia arriba pediría un píxel que la imagen no tiene.
export const cajaGrande = (ancho: number, alto: number): { width: number; height: number } => {
    const width = Math.floor(Math.min(ANCHO_GRANDE, ancho, (alto * 2) / 3));
    return { width, height: Math.floor((width * 3) / 2) };
};

// Recibe los bytes tal como llegaron y devuelve dos WebP 2:3 sin metadatos (sharp los quita por defecto: una
// foto de celular puede llevar la ubicación).
export const procesarPortada = (original: Buffer): Promise<PortadaProcesada> =>
    enTurno(async () => {
        // failOn 'error': una imagen cortada a la mitad se rechaza en vez de guardarse con una franja gris
        const abrir = (limitInputPixels: number | false = MAX_PIXELES) =>
            sharp(original, { limitInputPixels, failOn: 'error' }).autoOrient();

        let medidas: { width: number; height: number };
        try {
            // autoOrient: ancho y alto DESPUÉS de girar. Una foto vertical de celular suele venir acostada.
            // Sin límite de píxeles: aquí solo se lee la cabecera, y así se puede decir que es demasiado grande.
            medidas = (await abrir(false).metadata()).autoOrient;
        } catch (err) {
            throw invalida(err);
        }
        if (medidas.width * medidas.height > MAX_PIXELES)
            throw new AppError(
                400,
                `La imagen no puede superar ${MAX_PIXELES / 1_000_000} megapíxeles`,
                'PORTADA_DEMASIADO_GRANDE',
            );
        if (medidas.width < ANCHO_MINI || medidas.height < ALTO_MINI)
            throw new AppError(
                400,
                `La portada debe medir al menos ${ANCHO_MINI} x ${ALTO_MINI} píxeles`,
                'PORTADA_PEQUENA',
            );

        // cover: recorta por el centro lo que sobre hasta 2:3. flatten: un PNG transparente queda sobre blanco.
        const convertir = (caja: { width: number; height: number }): Promise<Buffer> =>
            abrir()
                .resize({ ...caja, fit: 'cover' })
                .flatten({ background: '#ffffff' })
                .webp({ quality: CALIDAD })
                .timeout({ seconds: MAX_SEGUNDOS })
                .toBuffer();

        try {
            // Una después de la otra: en paralelo serían dos imágenes abiertas a la vez
            const grande = await convertir(cajaGrande(medidas.width, medidas.height));
            const mini = await convertir({ width: ANCHO_MINI, height: ALTO_MINI });
            return { mini, grande };
        } catch (err) {
            throw invalida(err);
        }
    });
