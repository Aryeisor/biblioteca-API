import type { Request, Response } from 'express';
import * as service from '../services/favoritos_services.js';
import { usuarioActual } from '../middlewares/auth.js';

// El usuario sale SIEMPRE de usuarioActual(req) (falla cerrado con 401). Del request solo se lee
// req.params.libroId y, en el listado, pagina y limite de la query. Nunca req.body.

export const listar = async (req: Request, res: Response): Promise<void> => {
    const { pagina, limite } = req.query;
    res.json(await service.listar(usuarioActual(req).id, { pagina, limite }));
};

export const ids = async (req: Request, res: Response): Promise<void> => {
    res.json(await service.ids(usuarioActual(req).id));
};

export const marcar = async (req: Request, res: Response): Promise<void> => {
    await service.marcar(usuarioActual(req).id, req.params.libroId);
    res.status(204).end();
};

export const desmarcar = async (req: Request, res: Response): Promise<void> => {
    await service.desmarcar(usuarioActual(req).id, req.params.libroId);
    res.status(204).end();
};
