-- 012: descripción de los libros
--
-- Texto plano opcional, máximo 2000 caracteres. Solo la devuelve el detalle (GET /libros/:id), no el listado.
--
-- Es una migración segura: una columna NULL y sin DEFAULT es solo un cambio de metadatos en PostgreSQL,
-- no reescribe la tabla ni la bloquea más que un instante, aunque tenga millones de libros. Los libros
-- existentes quedan con descripcion = NULL ("sin descripción"); no hay nada que rellenar.
--
-- El CHECK pone el límite en la base de datos, no solo en Zod: un INSERT a mano o un bug futuro en la API
-- no pueden guardar un texto gigante. Con NULL el CHECK no falla (char_length(NULL) es NULL, y un CHECK
-- solo rechaza cuando da FALSE), así que no hace falta "OR descripcion IS NULL".
--
-- El ejecutor de migraciones ya corre cada archivo dentro de una transacción: sin BEGIN/COMMIT.

ALTER TABLE libros
  ADD COLUMN descripcion TEXT
  CONSTRAINT ck_libros_descripcion_largo CHECK (char_length(descripcion) <= 2000);
