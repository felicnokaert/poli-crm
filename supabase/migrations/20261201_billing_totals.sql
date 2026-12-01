-- 1/12 (Felipe): totales de Facturación por período, con gráfico. Suma en la base (no baja comprobantes).
-- security invoker: respeta las reglas de lectura de contabilium_comprobantes. Aplicada el 1/12.
create or replace function public.billing_totals(p_company text default '', p_pv text default '', p_kind text default 'facturas-nc', p_from date default null, p_group text default 'month', p_q text default '')
returns table(periodo date, moneda text, facturado numeric, creditos numeric, cantidad bigint)
language sql stable security invoker set search_path = public as $$
  select date_trunc(case when p_group in ('day','week','month','year') then p_group else 'month' end, c.fecha)::date as periodo,
         case when c.raw->>'IDMoneda' in ('12756','14654','57213') then 'USD' else 'ARS' end as moneda,
         coalesce(sum(case when c.tipo not like 'NC%' then c.total else 0 end), 0) as facturado,
         coalesce(sum(case when c.tipo like 'NC%' then -abs(c.total) else 0 end), 0) as creditos,
         count(*) as cantidad
  from public.contabilium_comprobantes c
  where c.fecha is not null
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
