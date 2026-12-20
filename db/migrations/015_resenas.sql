-- 015: reseñas y valoraciones de libros
--
--  * UNIQUE (usuario_id, libro_id): "una reseña por persona y libro" la hace cumplir la base, no solo el
--    código. Es además el índice de "mi reseña de este libro" y el objetivo del upsert.
--  * Índice (libro_id, creado_en DESC, id DESC): el mismo orden del listado público, para no ordenar todas
--    las reseñas del libro en cada página. También sirve al CASCADE al borrar un libro.
--  * CHECK de puntuacion y texto: repiten en la base lo que valida Zod.
--  * ON DELETE CASCADE en los dos lados: una reseña no es historia contable como un préstamo. Hoy es solo
--    una red de seguridad: reseñar exige un préstamo, y prestamos (RESTRICT) impide borrar ese libro o usuario.
--
-- El ejecutor de migraciones ya corre cada archivo dentro de una transacción: sin BEGIN/COMMIT.

CREATE TABLE resenas (
  id             INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  usuario_id     INT NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  libro_id       INT NOT NULL REFERENCES libros(id)   ON DELETE CASCADE,
  puntuacion     SMALLINT NOT NULL CHECK (puntuacion BETWEEN 1 AND 5),
  texto          TEXT CHECK (texto IS NULL OR char_length(texto) <= 1000),
  creado_en      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  actualizado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_resenas_usuario_libro UNIQUE (usuario_id, libro_id)
);
CREATE INDEX idx_resenas_libro_id ON resenas (libro_id, creado_en DESC, id DESC);
