import type { Request, Response } from 'express';
import * as service from '../services/portadas_services.js';

export const guardar = async (req: Request, res: Response): Promise<void> => {
    res.json(await service.guardar(req.params.id, req.body));
};

export const quitar = async (req: Request, res: Response): Promise<void> => {
    await service.quitar(req.params.id);
    res.status(204).send();
};
