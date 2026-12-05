-- 07/12 Gerencia → Explorar (Felipe: «mejor que Power BI»): una sola función que agrupa las ventas por la dimensión que
-- elija el gerente (y una segunda opcional), con las MISMAS reglas que el resto de Gerencia:
--  - dólares sin IVA: cada renglón ya viene al dólar de SU comprobante (contabilium_items.neto_usd); un comprobante sin
--    renglones (FC/NC/COT) se pasa con su propio tipo de cambio (neto ÷ tc);
--  - no suman impuesto interno, envíos, fletes, intereses, recargos ni percepciones (gerencia_excluir_neto);
--  - las notas de crédito restan, las notas de débito sin renglones no suman, los borradores (-00000000) no cuentan;
--  - lo que factura quien NO es vendedor (POLIOCHO 0003: Francisco o sin vendedor) se reparte entre el/los vendedor/es del
--    cliente según cliente_vendedores (no_vendedores = los números que la app marca como no vendedores).
-- Incluye Mercado Libre (canal 'ml': comprobantes de contabilium_comprobantes_ml con sus renglones) y Shopify, así se
-- puede ver por canal. Solo la ven administradores y el perfil Gerencia (el servidor entra con la clave de servicio para el
-- envío programado «Mandame esto cada lunes»). Solo lee.
--
-- dim1 / dim2: mes, semana, trimestre, anio, vendedor, razon, unidad, familia, rubro, producto, cliente, provincia, canal
-- (dim2 vacío = sin segunda dimensión). filtros jsonb: { razon: [], vendedor: [], familia: [], unidad: [], canal: [] }.
-- Devuelve una fila por (k1, k2) con nivel 2, el subtotal de cada k1 con nivel 1 y el total con nivel 0 (así «clientes»
-- distintos y «comprobantes» salen bien en los subtotales y el total, sin sumar de más).

create or replace function public.gerencia_explorar_clave(dim text, fecha date, company text, vendedor text, cliente_key text,
  provincia text, canal text, unidad text, familia text, rubro text, producto text)
returns text
language sql
immutable
set search_path = public
as $$
  select case dim
    when 'mes' then to_char(fecha, 'YYYY-MM')
    when 'semana' then to_char(date_trunc('week', fecha), 'YYYY-MM-DD')
    when 'trimestre' then to_char(fecha, 'YYYY') || '-T' || extract(quarter from fecha)::int
    when 'anio' then to_char(fecha, 'YYYY')
    when 'vendedor' then vendedor
    when 'razon' then company
    when 'unidad' then unidad
    when 'familia' then familia
    when 'rubro' then rubro
    when 'producto' then producto
    when 'cliente' then cliente_key
    when 'provincia' then provincia
    when 'canal' then canal
    else '' end;
$$;

create or replace function public.gerencia_explorar(desde date, hasta date, dim1 text, dim2 text default '',
  filtros jsonb default '{}'::jsonb, no_vendedores text[] default '{}'::text[])
returns table (nivel int, k1 text, k2 text, l1 text, l2 text, usd numeric, unidades numeric, clientes bigint,
  comprobantes bigint, costo numeric, usd_costeado numeric)
language sql
stable
security invoker
set search_path = public
as $$
  with permiso as (
    select coalesce(auth.role(), '') = 'service_role' or public.is_poliplast_crm_admin() or public.is_poliplast_gerencia() as ok
  ),
  p as (
    select array(select jsonb_array_elements_text(coalesce(filtros -> 'razon', '[]'::jsonb))) as razon,
           array(select jsonb_array_elements_text(coalesce(filtros -> 'vendedor', '[]'::jsonb))) as vendedor,
           array(select jsonb_array_elements_text(coalesce(filtros -> 'familia', '[]'::jsonb))) as familia,
           array(select jsonb_array_elements_text(coalesce(filtros -> 'unidad', '[]'::jsonb))) as unidad,
           array(select jsonb_array_elements_text(coalesce(filtros -> 'canal', '[]'::jsonb))) as canal
  ),
  comps as (
    select c.company, c.id, c.tipo, c.neto, c.moneda, c.tc, c.fecha, coalesce(c.cliente, '') as cliente,
           case when coalesce(c.origen, '') ~* 'mercado\s*(libre|pago)' then 'ml'
                when coalesce(c.origen, '') ~* 'shopify' then 'shopify' else 'directo' end as canal,
           case when coalesce(nullif(btrim(c.vendedor), ''), '0') = '0' then 'sin-vendedor' else btrim(c.vendedor) end as vendedor,
           case when length(regexp_replace(coalesce(f.cuit, ''), '\D', '', 'g')) = 11
                then 'cuit:' || regexp_replace(f.cuit, '\D', '', 'g')
                else 'ficha:' || c.company || ':' || coalesce(nullif(c.cliente_id::text, ''), '0') end as cliente_key,
           coalesce(nullif(btrim(f.provincia), ''), '') as provincia
      from public.contabilium_comprobantes c
      left join public.contabilium_clientes f on f.company = c.company and f.id::text = c.cliente_id::text
     where (select ok from permiso) and c.fecha between desde and hasta and c.numero not like '%-00000000'
    union all
    select m.company, m.id, m.tipo, null::numeric, m.moneda, m.tc, m.fecha, 'Mercado Libre', 'ml', 'ml', 'ml', ''
      from public.contabilium_comprobantes_ml m
     where (select ok from permiso) and m.fecha between desde and hasta
  ),
  familias as (
    select distinct on (upper(v.sku)) upper(v.sku) as sku, coalesce(p.brand, '') as unidad, coalesce(p.family, '') as familia
      from public.catalog_variants v
      join public.catalog_products p on p.id = v.product_id
     where coalesce(v.sku, '') <> ''
     order by upper(v.sku), v.active desc nulls last
  ),
  costos as (
    select distinct on (upper(sku)) upper(sku) as sku, cost
      from public.product_costs
     where coalesce(sku, '') <> '' and upper(coalesce(currency, 'USD')) = 'USD' and cost > 0
     order by upper(sku), updated_at desc nulls last
  ),
  lineas as (
    select i.company, i.comprobante_id, i.canal as canal_linea,
           coalesce(fa.unidad, '') as unidad, coalesce(fa.familia, '') as familia,
           coalesce(nullif(btrim(i.rubro), ''), '') as rubro,
           coalesce(nullif(upper(btrim(i.codigo)), ''), lower(btrim(coalesce(i.nombre, '')))) as producto,
           coalesce(i.nombre, '') as producto_nombre,
           (case when coalesce(i.signo, 0) = 0 then 1 else i.signo end) * coalesce(i.neto_usd, 0) as usd,
           (case when coalesce(i.signo, 0) = 0 then 1 else i.signo end) * coalesce(i.cantidad, 0) as unidades,
           -- Margen: solo productos con costo cargado. Los servicios (mano de obra, inyección, envíos) no tienen costo
           -- por unidad comparable, y un costo de más de 3 veces lo facturado en el renglón es un dato roto: no cuentan.
           case when co.cost is not null and not gerencia_es_servicio(i.codigo, i.nombre)
                     and abs(coalesce(i.cantidad, 0) * co.cost) <= 3 * abs(coalesce(i.neto_usd, 0))
                then (case when coalesce(i.signo, 0) = 0 then 1 else i.signo end) * coalesce(i.cantidad, 0) * co.cost end as costo
      from public.contabilium_items i
      left join familias fa on fa.sku = upper(i.codigo)
      left join costos co on co.sku = upper(i.codigo)
     where (select ok from permiso) and i.fecha between desde and hasta
       and not gerencia_excluir_neto(i.codigo, i.nombre)
  ),
  hechos as (
    select c.company, c.id, c.fecha, c.vendedor, c.cliente_key, c.cliente, c.provincia,
           case when c.canal = 'ml' or l.canal_linea = 'ml' then 'ml' else c.canal end as canal,
           l.unidad, l.familia, l.rubro, l.producto, l.producto_nombre, l.usd, l.unidades, l.costo
      from comps c join lineas l on l.company = c.company and l.comprobante_id = c.id
    union all
    select c.company, c.id, c.fecha, c.vendedor, c.cliente_key, c.cliente, c.provincia, c.canal, '', '', '', '', '',
           (case when upper(c.tipo) like 'NC%' then -1 else 1 end)
             * case when gerencia_moneda_usd(c.moneda) then abs(coalesce(c.neto, 0)) else abs(coalesce(c.neto, 0)) / gerencia_tc(c.tc) end,
           0, null::numeric
      from comps c
     where c.neto is not null
       and (upper(c.tipo) like 'FC%' or upper(c.tipo) like 'NC%' or upper(c.tipo) like 'COT%')
       and not exists (select 1 from public.contabilium_items i where i.company = c.company and i.comprobante_id = c.id)
  ),
  partes as (
    select cliente_key, vendedor, pct / nullif(sum(pct) over (partition by cliente_key), 0) as share
      from public.cliente_vendedores
     where pct > 0 and vendedor ~ '^\d+$'
  ),
  repartido as (
    select h.company, h.id, h.fecha, coalesce(s.vendedor, h.vendedor) as vendedor, h.cliente_key, h.cliente, h.provincia,
           h.canal, h.unidad, h.familia, h.rubro, h.producto, h.producto_nombre, coalesce(s.share, 1) as share,
           h.usd, h.unidades, h.costo
      from hechos h
      left join partes s on s.cliente_key = h.cliente_key and (h.vendedor = 'sin-vendedor' or h.vendedor = any(no_vendedores))
  ),
  filtrado as (
    select r.*,
           gerencia_explorar_clave(dim1, r.fecha, r.company, r.vendedor, r.cliente_key, r.provincia, r.canal, r.unidad, r.familia, r.rubro, r.producto) as k1,
           gerencia_explorar_clave(coalesce(dim2, ''), r.fecha, r.company, r.vendedor, r.cliente_key, r.provincia, r.canal, r.unidad, r.familia, r.rubro, r.producto) as k2
      from repartido r, p
     where (cardinality(p.razon) = 0 or r.company = any(p.razon))
       and (cardinality(p.vendedor) = 0 or r.vendedor = any(p.vendedor))
       and (cardinality(p.familia) = 0 or r.familia = any(p.familia))
       and (cardinality(p.unidad) = 0 or r.unidad = any(p.unidad))
       and (cardinality(p.canal) = 0 or r.canal = any(p.canal))
  )
  select case grouping(k1, k2) when 0 then 2 when 1 then 1 else 0 end as nivel,
         coalesce(k1, ''), coalesce(k2, ''),
         max(case dim1 when 'cliente' then cliente when 'producto' then producto_nombre else k1 end),
         max(case dim2 when 'cliente' then cliente when 'producto' then producto_nombre else k2 end),
         round(coalesce(sum(usd * share), 0), 2),
         round(coalesce(sum(unidades * share), 0), 2),
         count(distinct nullif(cliente_key, 'ml')),
         count(distinct company || ':' || id),
         round(coalesce(sum(costo * share), 0), 2),
         round(coalesce(sum(case when costo is not null then usd * share end), 0), 2)
    from filtrado
   group by grouping sets ((k1, k2), (k1), ());
$$;

revoke all on function public.gerencia_explorar(date, date, text, text, jsonb, text[]) from public, anon;
grant execute on function public.gerencia_explorar(date, date, text, text, jsonb, text[]) to authenticated, service_role;
revoke all on function public.gerencia_explorar_clave(text, date, text, text, text, text, text, text, text, text, text) from public, anon;
grant execute on function public.gerencia_explorar_clave(text, date, text, text, text, text, text, text, text, text, text) to authenticated, service_role;
