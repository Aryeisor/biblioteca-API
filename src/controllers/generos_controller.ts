import type { Request, Response } from 'express';
import * as service from '../services/generos_services.js';

export const listar = async (_req: Request, res: Response): Promise<void> => {
    res.json(await service.listar());
};
