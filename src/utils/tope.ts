// Rechaza si la promesa no termina en `ms`: un Redis conectado pero colgado no puede dejar esperando
// a la petición. No cancela la operación original, solo deja de esperarla.
export const conTope = async <T>(promesa: Promise<T>, ms: number): Promise<T> => {
    let temporizador: ReturnType<typeof setTimeout> | undefined;
    const tope = new Promise<never>((_, rechazar) => {
        temporizador = setTimeout(() => rechazar(new Error(`sin respuesta en ${ms} ms`)), ms);
    });
    try {
        return await Promise.race([promesa, tope]);
    } finally {
        clearTimeout(temporizador);
    }
};
