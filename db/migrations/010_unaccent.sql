-- 010: extensión unaccent para que las búsquedas ignoren tildes
--
-- Las búsquedas de texto comparan unaccent(columna) ILIKE unaccent(patrón): así "cortazar" encuentra
-- "Cortázar" y al revés. También iguala la ñ con la n ("ano" encuentra "año").
--
-- Es una extensión "trusted" (PostgreSQL 13+): basta con tener permiso CREATE sobre la base.
-- Sin índice: ILIKE '%texto%' ya recorría la tabla. unaccent() no es IMMUTABLE, así que indexarla
-- pediría una función propia más un índice de trigramas, si algún día el catálogo lo necesita.
CREATE EXTENSION IF NOT EXISTS unaccent;
