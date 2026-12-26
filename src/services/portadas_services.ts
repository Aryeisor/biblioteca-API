import * as librosRepo from '../repositories/libros_repositories.js';
import { descartarPortada, guardarPortada } from '../portadas/archivos.js';
import { procesarPortada } from '../portadas/procesar.js';
import { validarId } from '../schemas/comunes.js';
import { AppError } from '../utils/AppError.js';
import { olvidarPopulares } from './libros_services.js';

const noEncontrado = () => new AppError(404, 'Libro no encontrado');

// El orden importa: primero los archivos, después la base y al final se borran los anteriores. Si algo se corta
// a la mitad sobra un archivo que nadie ve; al revés, el libro apuntaría a una imagen que no existe.
export const guardar = async (id: unknown, original: unknown) => {
    const libroId = validarId(id);
    // Sin cuerpo, express.raw no deja un Buffer
    if (!Buffer.isBuffer(original) || original.length === 0)
        throw new AppError(400, 'Falta la imagen de la portada', 'PORTADA_INVALIDA');
    // Antes de procesar: convertir una imagen para un libro que no existe es trabajo perdido
    if (!(await librosRepo.existe(libroId))) throw noEncontrado();

    const clave = await guardarPortada(libroId, await procesarPortada(original));
    let anterior: { portada: string | null } | undefined;
    try {
        anterior = await librosRepo.cambiarPortada(libroId, clave);
    } catch (err) {
        await descartarPortada(clave);
        throw err;
    }
    // Alguien borró el libro mientras se procesaba la imagen
    if (!anterior) {
        await descartarPortada(clave);
        throw noEncontrado();
    }

    await olvidarPopulares();
    await descartarPortada(anterior.portada);
    return librosRepo.buscarPorId(libroId);
};

// Idempotente: quitar la portada de un libro que no tiene también es un éxito.
export const quitar = async (id: unknown): Promise<void> => {
    const anterior = await librosRepo.cambiarPortada(validarId(id), null);
    if (!anterior) throw noEncontrado();
    if (anterior.portada === null) return;
    await olvidarPopulares();
    await descartarPortada(anterior.portada);
};
