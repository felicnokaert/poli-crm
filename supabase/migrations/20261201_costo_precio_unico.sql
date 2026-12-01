-- 01/12 (Felipe: «un solo costo minorista; luego en Stock se establecen también las condiciones mayoristas»).
-- Vistas de SOLO LECTURA para que Stock, Presupuestos, Productos y la ganancia de Mercado Libre lean los mismos números.
-- No cambia datos. Se aplica con el OK de Felipe (base del CRM nghwmtccpovrdtzvllwe).

-- Costo por SKU: product_costs ya es una fila por SKU; la fuente dice de dónde salió (compra > contabilium > manual).
create or replace view public.v_costo_sku with (security_invoker = on) as
select upper(trim(sku)) as sku, cost as costo, upper(coalesce(currency, 'USD')) as moneda, source as fuente,
       case source when 'compra' then 3 when 'contabilium' then 2 when 'manual' then 1 else 0 end as prioridad,
       company as empresa, updated_by as cargo, updated_at as actualizado
from public.product_costs
where cost > 0;

-- Precio minorista vigente por SKU: el último precio confirmado desde 1 unidad de una lista vigente que NO es
-- mayorista ni distribuidor (hoy «Catalogo Maestro»). Importe FINAL con IVA en USD; neto = final / (1 + IVA).
create or replace view public.v_precio_minorista with (security_invoker = on) as
select distinct on (cv.id)
       upper(trim(cv.sku)) as sku, cv.id as variant_id, cv.name as nombre,
       vp.amount as precio_final_usd,
       coalesce(pl.vat_rate, 0.21) as iva,
       round(vp.amount / (1 + coalesce(pl.vat_rate, 0.21)), 4) as precio_neto_usd,
       pl.name as lista, pl.id as lista_id, vp.created_at as cargado, vp.created_by_email as cargo
from public.variant_prices vp
join public.price_lists pl on pl.id = vp.price_list_id
join public.catalog_variants cv on cv.id = vp.variant_id
where vp.status = 'confirmado'
  and pl.status = 'vigente'
  and (pl.valid_from is null or pl.valid_from <= current_date)
  and (pl.valid_until is null or pl.valid_until >= current_date)
  and pl.name !~* '(mayorista|distribuidor)'
  and coalesce(vp.min_quantity, 1) <= 1
  and cv.active
order by cv.id, vp.created_at desc;

grant select on public.v_costo_sku, public.v_precio_minorista to authenticated;
