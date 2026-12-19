-- 013: géneros de los libros
--
-- `generos` es una lista cerrada de datos de referencia (la app la necesita para funcionar), por eso se
-- siembra aquí y no en un script aparte: toda base migrada ya la trae. Los datos de PRUEBA, en cambio, no
-- van en migraciones (ver db/e2e.ts). No hay CRUD de géneros: para agregar uno, otra migración con su INSERT.
--
-- El índice único sobre lower(nombre) impide "Poesía" y "poesía" como dos géneros distintos.
--
-- `libro_generos` es la tabla puente (un libro tiene varios géneros y un género, varios libros):
--  * La clave primaria compuesta (libro_id, genero_id) impide el mismo género dos veces en un libro y,
--    además, sirve de índice para "los géneros de este libro".
--  * El índice extra por genero_id: la PK solo ayuda cuando se busca primero por libro_id. El filtro
--    GET /libros?genero=3 busca al revés y, sin este índice, recorrería toda la tabla puente.
--    (PostgreSQL no crea índices en las claves foráneas; mismo motivo que idx_libros_autor_id.)
--  * ON DELETE CASCADE en el libro: borrar un libro limpia sus etiquetas.
--    ON DELETE RESTRICT en el género: borrar un género en uso se bloquea.
--
-- El ejecutor de migraciones ya corre cada archivo dentro de una transacción: sin BEGIN/COMMIT.

CREATE TABLE generos (
  id     INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  nombre VARCHAR(50) NOT NULL
);
CREATE UNIQUE INDEX uq_generos_nombre ON generos (lower(nombre));

CREATE TABLE libro_generos (
  libro_id  INT NOT NULL REFERENCES libros(id)  ON DELETE CASCADE,
  genero_id INT NOT NULL REFERENCES generos(id) ON DELETE RESTRICT,
  PRIMARY KEY (libro_id, genero_id)
);
CREATE INDEX idx_libro_generos_genero_id ON libro_generos (genero_id);

INSERT INTO generos (nombre) VALUES
  ('Clásicos'), ('Ciencia ficción'), ('Fantasía'), ('Misterio y policial'), ('Novela histórica'),
  ('Realismo mágico'), ('Poesía'), ('Cuento'), ('Ensayo'), ('Infantil y juvenil');
