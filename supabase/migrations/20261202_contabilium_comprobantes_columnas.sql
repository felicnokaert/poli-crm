-- 2/12 (OK de Felipe): columnas propias en contabilium_comprobantes para no leer el jsonb `raw` en cada consulta.
-- OJO: en raw los nombres vienen cruzados: ImporteTotalBruto = NETO sin IVA; ImporteTotalNeto = TOTAL con IVA (ya esta en `total`).
-- Aplicada el 2/12. Solo suma: no borra ni cambia nada de lo que habia.
alter table public.contabilium_comprobantes
  add column if not exists moneda text,    -- raw.IDMoneda (12756, 14654 y 57213 = USD)
  add column if not exists tc text,        -- raw.TipoDeCambio
  add column if not exists vendedor text,  -- raw.IDVendedor
  add column if not exists pv text,        -- raw.PuntoVenta (ID interno de Contabilium)
  add column if not exists neto numeric;   -- raw.ImporteTotalBruto = neto sin IVA

-- Relleno de lo que ya estaba (en produccion se corrio de a 2.000 filas con VACUUM entre tandas para no agrandar la tabla).
update public.contabilium_comprobantes c set
  moneda = c.raw->>'IDMoneda', tc = c.raw->>'TipoDeCambio', vendedor = c.raw->>'IDVendedor', pv = c.raw->>'PuntoVenta',
  neto = case when c.raw->>'ImporteTotalBruto' ~ '^-?[0-9.]+,[0-9]+$' then replace(replace(c.raw->>'ImporteTotalBruto', '.', ''), ',', '.')::numeric
              when c.raw->>'ImporteTotalBruto' ~ '^-?[0-9]+(\.[0-9]+)?$' then (c.raw->>'ImporteTotalBruto')::numeric end
where c.moneda is null and c.raw ? 'IDMoneda';

-- Indice que trae todo lo que piden Facturacion, la base de clientes, Prospeccion y Ventas por vendedor sin tocar la tabla
-- (2 MB contra 24 MB): Postgres lee solo el indice.
create index if not exists contabilium_comprobantes_lista on public.contabilium_comprobantes (fecha desc, company, id)
  include (tipo, numero, cliente_id, cliente, total, saldo, moneda, vendedor, pv, neto, tc);

create or replace function public.billing_totals(p_company text default '', p_pv text default '', p_kind text default 'facturas-nc', p_from date default null, p_group text default 'month', p_q text default '')
returns table(periodo date, moneda text, facturado numeric, creditos numeric, cantidad bigint)
language sql stable security invoker set search_path = public as $$
  select date_trunc(case when p_group in ('day','week','month','year') then p_group else 'month' end, c.fecha)::date as periodo,
         case when c.moneda in ('12756','14654','57213') then 'USD' else 'ARS' end as moneda,
         coalesce(sum(case when c.tipo not like 'NC%' then c.total else 0 end), 0) as facturado,
         coalesce(sum(case when c.tipo like 'NC%' then -abs(c.total) else 0 end), 0) as creditos,
         count(*) as cantidad
  from public.contabilium_comprobantes c
  where c.fecha is not null
    and c.numero not like '%-00000000'
    and (coalesce(p_company, '') = '' or c.company = p_company)
    and (coalesce(p_pv, '') = '' or c.numero like p_pv || '-%')
    and (p_from is null or c.fecha >= p_from)
    and (case coalesce(p_kind, '')
           when 'facturas-nc' then c.tipo like 'FC%' or c.tipo like 'NC%'
           when 'facturas' then c.tipo like 'FC%'
           when 'creditos' then c.tipo like 'NC%'
           when 'debitos' then c.tipo like 'ND%'
           when 'cotizaciones' then c.tipo like 'COT%'
           else true end)
    and (coalesce(p_q, '') = '' or c.cliente ilike '%' || p_q || '%' or c.numero ilike '%' || p_q || '%')
  group by 1, 2
  order by 1;
$$;
grant execute on function public.billing_totals(text, text, text, date, text, text) to authenticated;
