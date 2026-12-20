// Fragmento SQL compartido por todo listado que devuelva `Libro` (libros, favoritos...): una sola definición
// de cómo se arma `generos`, para que el contrato con el frontend no se desincronice entre listados.
//
// `libroIdSql` es la columna del libro tal como se califica en ESA consulta ('l.id', '"libros"."id"'): siempre
// una constante del código, nunca texto del cliente. Subconsulta y no JOIN: un libro con 3 géneros saldría en 3
// filas. COALESCE: sin géneros daría null y la API promete []. El driver pg convierte json a arreglo solo.
export const subconsultaGeneros = (libroIdSql: string): string =>
    `COALESCE((SELECT json_agg(json_build_object('id', g.id, 'nombre', g.nombre) ORDER BY g.nombre, g.id)
        FROM libro_generos lg JOIN generos g ON g.id = lg.genero_id
        WHERE lg.libro_id = ${libroIdSql}), '[]'::json)`;
