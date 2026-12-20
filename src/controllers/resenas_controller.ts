import type { Request, Response } from 'express';
import * as service from '../services/resenas_services.js';
import { usuarioActual } from '../middlewares/auth.js';
import { contextoDe } from '../utils/contexto.js';

// El usuario sale del token y el libro de la URL: del body solo se leen puntuacion y texto.

export const listar = async (req: Request, res: Response): Promise<void> => {
    const { pagina, limite } = req.query;
    res.json(await service.listar(req.params.id, { pagina, limite }));
};

export const propia = async (req: Request, res: Response): Promise<void> => {
    res.json(await service.propia(usuarioActual(req).id, req.params.id));
};

export const guardar = async (req: Request, res: Response): Promise<void> => {
    res.json(await service.guardar(usuarioActual(req).id, req.params.id, req.body));
};

export const eliminar = async (req: Request, res: Response): Promise<void> => {
    await service.eliminar(req.params.id, usuarioActual(req), contextoDe(req));
    res.status(204).end();
};
