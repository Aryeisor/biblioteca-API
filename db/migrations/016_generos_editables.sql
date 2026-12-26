-- 016: géneros editables desde el panel
--
-- Hasta ahora `generos` solo crecía con migraciones (ver 013). Ahora el personal los crea y renombra, y el
-- índice único sobre lower(nombre) ya no alcanza: dejaría pasar "Poesia" junto a "Poesía".
--
-- unaccent() no es IMMUTABLE (depende de un diccionario que alguien podría cambiar) y PostgreSQL solo
-- admite funciones IMMUTABLE en un índice. Esta función propia nombra el diccionario de forma explícita y
-- promete que no cambia. Consecuencia: si algún día se edita ese diccionario, hay que hacer REINDEX.
--
-- También iguala la ñ con la n; entre nombres de géneros no es un problema.
--
-- Si la base ya tuviera dos géneros que solo difieren en tildes, el CREATE UNIQUE INDEX falla y la
-- migración se deshace entera: hay que unirlos a mano antes de repetirla.

CREATE FUNCTION nombre_normalizado(nombre TEXT) RETURNS TEXT
  LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE
  RETURN lower(public.unaccent('public.unaccent'::regdictionary, nombre));

DROP INDEX uq_generos_nombre;
CREATE UNIQUE INDEX uq_generos_nombre ON generos (nombre_normalizado(nombre));
