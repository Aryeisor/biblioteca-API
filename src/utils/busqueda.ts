// Prepara el texto de un filtro para ILIKE: escapa los comodines (\ % _) para que se busquen tal
// cual (buscar "100%" no debe devolver todo) y lo envuelve en %...% ("contiene").
// Se usa siempre como parámetro ($1), nunca pegado al SQL.
export const patronContiene = (texto: string): string => `%${texto.replace(/[\\%_]/g, '\\$&')}%`;
