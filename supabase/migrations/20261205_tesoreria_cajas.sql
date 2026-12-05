-- 05/12 Tesorería (Gerencia → Administración): Felipe quiere ver siempre estas cajas con su moneda. Crea las que falten,
-- buscando por NOMBRE + MONEDA (se puede correr varias veces: no duplica ni pisa nada). Saldo inicial 0 a hoy:
-- si alguna ya tiene plata, cargar el saldo inicial real en Cobros → Cajas.
--   * Caja Resinplast MdP (pesos / dólares): cobro en efectivo de Mostrador (mismo nombre que CAJAS_MOSTRADOR, src/mostrador.mjs).
--   * Cuenta promo: COT de POLIOCHO para pagarle a MAS TIN.
--   * MAS TIN y SERCOB: cuentas de terceros (no emiten recibo nuestro).
-- Las cuentas de banco NO se crean acá: se cargan en Cobros → Cajas (tipo banco) cuando se sumen.
insert into recibos.cajas (nombre, tipo, moneda, unidad_id, saldo_inicial, saldo_inicial_fecha, orden, activa, notas)
select t.nombre, 'caja', t.moneda,
       (select u.id from recibos.unidades_negocio u where u.codigo = t.unidad limit 1),
       0, current_date, t.orden, true, t.notas
from (values
  ('Caja Resinplast MdP (pesos)', 'ARS', 'POLIPLAST', 10, 'Mostrador Resinplast Mar del Plata (efectivo en pesos)'),
  ('Caja Resinplast MdP (dólares)', 'USD', 'POLIPLAST', 11, 'Mostrador Resinplast Mar del Plata (efectivo en dólares)'),
  ('Cuenta promo', 'ARS', 'POLIOCHO', 20, 'COT de POLIOCHO, para pagarle a MAS TIN'),
  ('MAS TIN', 'ARS', 'MASTIN', 30, 'Cuenta de tercero: cobros que entran a MAS TIN y se le liquidan'),
  ('SERCOB', 'ARS', 'SERCOB', 40, 'Cuenta de tercero: cobra COT por nosotros y avisa si lo imputó')
) as t(nombre, moneda, unidad, orden, notas)
where not exists (
  select 1 from recibos.cajas c
  where lower(c.nombre) = lower(t.nombre) and c.moneda = t.moneda
);
