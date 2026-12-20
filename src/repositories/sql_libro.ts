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

// Resumen de reseñas de UN libro (solo el detalle; en listados serían N subconsultas). Sin GROUP BY: siempre una
// fila. ::int/::float8 dentro de json_build_object salen como número JSON (AVG es numeric y pg lo daría como
// string); AVG sin filas es NULL -> null. ROUND solo es presentación. Mismas reglas de `libroIdSql` que arriba.
// shortcut: recorre las reseñas del libro (idx_resenas_libro_id + lectura de heap); con millones por libro, pasar a
// contadores precalculados.
export const subconsultaResumenResenas = (libroIdSql: string): string =>
    `(SELECT json_build_object(
        'total', COUNT(*)::int,
        'promedio', ROUND(AVG(r.puntuacion), 1)::float8,
        'distribucion', json_build_object(
            '1', COUNT(*) FILTER (WHERE r.puntuacion = 1)::int,
            '2', COUNT(*) FILTER (WHERE r.puntuacion = 2)::int,
            '3', COUNT(*) FILTER (WHERE r.puntuacion = 3)::int,
            '4', COUNT(*) FILTER (WHERE r.puntuacion = 4)::int,
            '5', COUNT(*) FILTER (WHERE r.puntuacion = 5)::int))
        FROM resenas r WHERE r.libro_id = ${libroIdSql})`;
