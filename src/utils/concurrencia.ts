// Deja correr como máximo `max` tareas a la vez; las demás esperan su turno en orden de llegada.
// shortcut: la cola no tiene tope y cada espera retiene sus datos en memoria (hasta 5 MB por portada); si suben
// imágenes más que unos pocos bibliotecarios, rechazar con 503 a partir de cierto largo.
export const limitarConcurrencia = (max: number) => {
    let activas = 0;
    const espera: (() => void)[] = [];

    return async <T>(tarea: () => Promise<T>): Promise<T> => {
        // Quien termina cede su lugar directamente al siguiente: por eso el que esperó no suma a `activas`
        if (activas >= max) await new Promise<void>((seguir) => espera.push(seguir));
        else activas++;
        try {
            return await tarea();
        } finally {
            const siguiente = espera.shift();
            if (siguiente) siguiente();
            else activas--;
        }
    };
};
