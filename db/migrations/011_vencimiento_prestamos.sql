-- 011: fecha de vencimiento de los préstamos
--
-- Cada préstamo nuevo trae su fecha límite de devolución. La API la calcula con PRESTAMO_DIAS
-- (por defecto 14) y la envía al insertar; el DEFAULT de aquí es solo una red de seguridad (un INSERT
-- a mano o una versión anterior de la API siguen funcionando) y debe coincidir con el valor por defecto.
--
-- Los préstamos que ya existen reciben fecha_prestamo + 14 días: es una estimación razonable, no un
-- plazo que se haya comunicado a nadie, así que algunos préstamos viejos aparecerán como vencidos.
--
-- El ejecutor de migraciones ya corre cada archivo dentro de una transacción: sin BEGIN/COMMIT.

ALTER TABLE prestamos ADD COLUMN fecha_vencimiento TIMESTAMPTZ;

UPDATE prestamos SET fecha_vencimiento = fecha_prestamo + INTERVAL '14 days';

ALTER TABLE prestamos
  ALTER COLUMN fecha_vencimiento SET DEFAULT (NOW() + INTERVAL '14 days'),
  ALTER COLUMN fecha_vencimiento SET NOT NULL,
  ADD CONSTRAINT ck_prestamos_vencimiento CHECK (fecha_vencimiento >= fecha_prestamo);

-- Índice PARCIAL: solo los préstamos activos, que son los que pueden estar vencidos.
-- Sirve para GET /prestamos?vencidos=true (activos con fecha_vencimiento < NOW()).
CREATE INDEX IF NOT EXISTS idx_prestamos_vencimiento_activos
  ON prestamos (fecha_vencimiento) WHERE fecha_devolucion IS NULL;
