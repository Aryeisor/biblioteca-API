import * as repo from '../repositories/generos_repositories.js';
import { AppError } from '../utils/AppError.js';
import { parsear, validarId } from '../schemas/comunes.js';
import { esquemaNombreGenero } from '../schemas/generos.js';
import { olvidarPopulares } from './libros_services.js';

// Lista pequeña: sin paginación. Se envuelve en { data } como los demás listados.
export const listar = async () => ({ data: await repo.listar() });

// Un nombre repetido (sin distinguir mayúsculas ni tildes) lo rechaza el índice único: 409 REGISTRO_DUPLICADO.
// No se consulta antes: entre la consulta y el INSERT otra petición podría crear el mismo.
export const crear = (nombre: unknown) =>
    repo.crear(parsear(esquemaNombreGenero, nombre, 'nombre'));

export const actualizar = async (id: unknown, nombre: unknown) => {
    const genero = await repo.actualizar(
        validarId(id),
        parsear(esquemaNombreGenero, nombre, 'nombre'),
    );
    if (!genero) throw new AppError(404, 'Género no encontrado');
    await olvidarPopulares();
    return genero;
};

// Un género con libros no se borra: la FK (ON DELETE RESTRICT) responde 409 REGISTRO_RELACIONADO.
export const eliminar = async (id: unknown) => {
    const eliminado = await repo.eliminar(validarId(id));
    if (!eliminado) throw new AppError(404, 'Género no encontrado');
};
