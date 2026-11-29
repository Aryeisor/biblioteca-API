export type ErrorCampo = { campo: string; mensaje: string };

export class AppError extends Error {
    // Los campos se declaran aquí, no en el constructor (public status: number):
    // esa forma abreviada genera código real y erasableSyntaxOnly la prohíbe.
    readonly status: number; // código HTTP: 400, 404...
    // Código para el frontend. Es opcional: la mayoría de los 404 y 409 de negocio no lo llevan.
    readonly code: string | undefined;
    // Errores por campo (solo en validación): el frontend los pinta junto a cada input.
    readonly errores: ErrorCampo[] | undefined;

    constructor(status: number, message: string, code?: string, errores?: ErrorCampo[]) {
        super(message); // llama al constructor de Error
        this.name = 'AppError';
        this.status = status;
        this.code = code;
        this.errores = errores;
    }
}
