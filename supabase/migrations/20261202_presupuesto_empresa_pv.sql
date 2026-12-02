-- 02/12 (Felipe): unidad de negocio, punto de venta y CUIT del cliente en cada presupuesto (Presupuestos, src/QuoteBuilder.jsx).
-- Sirven para, más adelante, crear el presupuesto en Contabilium desde la app (todavía no se llama a Contabilium).
-- SOLO SUMA columnas con valor vacío por defecto: no cambia ni borra presupuestos guardados, y las reglas de la base
-- (cada vendedor ve los suyos) siguen iguales. Mientras no esté aplicada, la app guarda igual, sin estos tres datos.
-- PENDIENTE DE APLICAR (lo aplica Felipe).
alter table public.sales_quotes
  add column if not exists business_unit text not null default '',  -- empresa de Contabilium: POLIPLAST, COMARG, FOAMFACTORY, POLIOCHO
  add column if not exists point_of_sale text not null default '',  -- punto de venta, 4 dígitos (ej. 0006)
  add column if not exists client_cuit text not null default '';    -- CUIT del cliente, solo números (si se eligió con CUIT)

-- Número del presupuesto en Contabilium (hoy se carga a mano; más adelante lo completa la app al crearlo allá).
-- Con número cargado = «está en la app y en Contabilium». Si ese número figura en contabilium_comprobantes (misma empresa),
-- la app no deja borrar el presupuesto.
alter table public.sales_quotes
  add column if not exists contabilium_company text not null default '',  -- empresa donde está el comprobante
  add column if not exists contabilium_numero text not null default '',   -- «0006-00001234»
  add column if not exists contabilium_at timestamptz;                     -- cuándo se cargó el número
