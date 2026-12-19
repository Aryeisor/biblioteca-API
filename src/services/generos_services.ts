import * as repo from '../repositories/generos_repositories.js';

// Lista cerrada y pequeña: sin paginación. Se envuelve en { data } como los demás listados.
export const listar = async () => ({ data: await repo.listar() });
