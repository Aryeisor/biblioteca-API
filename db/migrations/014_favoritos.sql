-- 014: libros favoritos de cada usuario
--
-- Tabla puente usuario <-> libro, sin datos propios salvo cuándo se marcó.
--
--  * La clave primaria compuesta (usuario_id, libro_id) impide marcar dos veces el mismo libro y es, además,
--    el índice de "mis favoritos" (busca primero por usuario_id).
--  * ON DELETE CASCADE en los dos lados: a diferencia de prestamos (RESTRICT, porque es un registro
--    histórico), un favorito no es historia: si desaparece el libro o el usuario, desaparece con él.
--    Borrar un usuario ya no se bloquea por favoritos.
--  * El índice por libro_id: la PK no sirve para buscar por libro. PostgreSQL lo necesita al borrar un libro
--    (para hallar los favoritos que borra en cascada) y servirá para "cuántos favoritos tiene un libro".
--    Sin él, cada DELETE /libros/:id recorrería la tabla entera.
--  * Sin índice por creado_en: la lista de un usuario está acotada (tope en el servicio) y se ordena en
--    memoria. Un índice sin una consulta que lo pida es costo sin beneficio.
--
-- El ejecutor de migraciones ya corre cada archivo dentro de una transacción: sin BEGIN/COMMIT.

CREATE TABLE favoritos (
  usuario_id INT NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  libro_id   INT NOT NULL REFERENCES libros(id)   ON DELETE CASCADE,
  creado_en  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (usuario_id, libro_id)
);
CREATE INDEX idx_favoritos_libro_id ON favoritos (libro_id);
