-- 01/12 (Felipe): estado «Facturado» en Presupuestos. Solo amplía la lista de estados permitidos; no toca filas.
-- APLICAR SOLO CON EL OK DE FELIPE.
alter table public.sales_quotes drop constraint if exists sales_quotes_status_check;
alter table public.sales_quotes add constraint sales_quotes_status_check
  check (status = any (array['borrador','enviada','aceptada','rechazada','facturada']));
