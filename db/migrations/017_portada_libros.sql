-- 017: portada de los libros
--
-- Guarda la clave del archivo ("portadas/12/3f9c..."), no la URL ni la ruta: así la base no cambia el día que
-- los archivos se muden a S3. NULL = libro sin portada.
-- Agregar una columna que admite NULL y sin DEFAULT no reescribe la tabla: es inmediato con cualquier tamaño.

ALTER TABLE libros ADD COLUMN portada TEXT;
