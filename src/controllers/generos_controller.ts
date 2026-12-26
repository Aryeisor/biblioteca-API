import type { Request, Response } from 'express';
import * as service from '../services/generos_services.js';

export const listar = async (_req: Request, res: Response): Promise<void> => {
    res.json(await service.listar());
};

export const crear = async (req: Request, res: Response): Promise<void> => {
    res.status(201).json(await service.crear(req.body?.nombre));
};

export const actualizar = async (req: Request, res: Response): Promise<void> => {
    res.json(await service.actualizar(req.params.id, req.body?.nombre));
};

export const eliminar = async (req: Request, res: Response): Promise<void> => {
    await service.eliminar(req.params.id);
    res.status(204).send();
};
