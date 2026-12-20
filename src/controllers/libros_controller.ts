import type { Request, Response } from 'express';
import * as service from '../services/libros_services.js';

export const listar = async (req: Request, res: Response): Promise<void> => {
    const { titulo, q, isbn, autorId, genero, disponible, ordenar, direccion, pagina, limite } =
        req.query;
    res.json(
        await service.listar({
            titulo,
            q,
            isbn,
            autorId,
            genero,
            disponible,
            ordenar,
            direccion,
            pagina,
            limite,
        }),
    );
};

export const populares = async (req: Request, res: Response): Promise<void> => {
    const resultado = await service.populares({ limite: req.query.limite });
    // Después del await: un 400 o un 500 no deben quedar cacheados
    res.set('Cache-Control', 'public, max-age=60').json(resultado);
};

export const obtenerPorId = async (req: Request, res: Response): Promise<void> => {
    res.json(await service.obtener(req.params.id));
};

export const crear = async (req: Request, res: Response): Promise<void> => {
    const libro = await service.crear(req.body ?? {});
    res.status(201).json(libro);
};

export const actualizar = async (req: Request, res: Response): Promise<void> => {
    res.json(await service.actualizar(req.params.id, req.body ?? {}));
};

export const actualizarStock = async (req: Request, res: Response): Promise<void> => {
    res.json(await service.actualizarStock(req.params.id, req.body?.stock));
};

export const eliminar = async (req: Request, res: Response): Promise<void> => {
    await service.eliminar(req.params.id);
    res.status(204).send();
};
