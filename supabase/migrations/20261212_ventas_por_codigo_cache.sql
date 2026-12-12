-- 12/12 (velocidad): la vista contabilium_ventas_por_codigo sumaba los ~64.000 renglones de
-- Contabilium en CADA página que pedían Stock, Compras, Qué comprar y Productos (0,2 a 1,5 s
-- por página, y bastante más en horas pico). Ahora el cálculo se guarda en una tabla que
-- pg_cron renueva cada 30 minutos (solo SQL: no llama a Vercel) y la vista lee de ahí.
-- Mismas columnas y mismo nombre de vista: las pantallas no cambian.

create table if not exists public.contabilium_ventas_por_codigo_cache (
  codigo text primary key,
  unidades_1m numeric, unidades_3m numeric, unidades_6m numeric, unidades_12m numeric,
  usd_6m numeric, usd_12m numeric,
  ultima_venta date,
  nombre text, rubro text, subrubro text,
  empresas text[],
  calculado_at timestamptz not null default now()
);
alter table public.contabilium_ventas_por_codigo_cache enable row level security;
revoke all on public.contabilium_ventas_por_codigo_cache from anon, authenticated;
grant select on public.contabilium_ventas_por_codigo_cache to authenticated;
drop policy if exists ventas_por_codigo_cache_read on public.contabilium_ventas_por_codigo_cache;
-- Misma regla que contabilium_items: la oficina lee.
create policy ventas_por_codigo_cache_read on public.contabilium_ventas_por_codigo_cache
  for select to authenticated using ((select public.is_poliplast_oficina()));

create or replace function public.refresh_contabilium_ventas_por_codigo()
returns integer language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  set local work_mem = '32MB';
  create temp table _vpc on commit drop as
  select upper(replace(codigo, ' ', '')) as codigo,
    sum(case when fecha >= (current_date - interval '1 month') then signo * coalesce(cantidad, 0) else 0 end) as unidades_1m,
    sum(case when fecha >= (current_date - interval '3 months') then signo * coalesce(cantidad, 0) else 0 end) as unidades_3m,
    sum(case when fecha >= (current_date - interval '6 months') then signo * coalesce(cantidad, 0) else 0 end) as unidades_6m,
    sum(case when fecha >= (current_date - interval '12 months') then signo * coalesce(cantidad, 0) else 0 end) as unidades_12m,
    sum(case when fecha >= (current_date - interval '6 months') then signo * coalesce(neto_usd, 0) else 0 end) as usd_6m,
    sum(case when fecha >= (current_date - interval '12 months') then signo * coalesce(neto_usd, 0) else 0 end) as usd_12m,
    max(case when signo > 0 then fecha end) as ultima_venta,
    (array_agg(nombre order by fecha desc nulls last))[1] as nombre,
    (array_agg(rubro order by fecha desc nulls last) filter (where rubro is not null))[1] as rubro,
    (array_agg(subrubro order by fecha desc nulls last) filter (where subrubro is not null))[1] as subrubro,
    array_agg(distinct company) as empresas
  from public.contabilium_items
  where codigo is not null and codigo <> ''
  group by 1;
  delete from public.contabilium_ventas_por_codigo_cache c where not exists (select 1 from _vpc v where v.codigo = c.codigo);
  insert into public.contabilium_ventas_por_codigo_cache as c
    (codigo, unidades_1m, unidades_3m, unidades_6m, unidades_12m, usd_6m, usd_12m, ultima_venta, nombre, rubro, subrubro, empresas, calculado_at)
  select codigo, unidades_1m, unidades_3m, unidades_6m, unidades_12m, usd_6m, usd_12m, ultima_venta, nombre, rubro, subrubro, empresas, now() from _vpc
  on conflict (codigo) do update set
    unidades_1m = excluded.unidades_1m, unidades_3m = excluded.unidades_3m, unidades_6m = excluded.unidades_6m,
    unidades_12m = excluded.unidades_12m, usd_6m = excluded.usd_6m, usd_12m = excluded.usd_12m,
    ultima_venta = excluded.ultima_venta, nombre = excluded.nombre, rubro = excluded.rubro,
    subrubro = excluded.subrubro, empresas = excluded.empresas, calculado_at = excluded.calculado_at;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.refresh_contabilium_ventas_por_codigo() from public, anon, authenticated;

select public.refresh_contabilium_ventas_por_codigo();

-- La vista conserva nombre y columnas (sin calculado_at, para no cambiar lo que leen las pantallas).
create or replace view public.contabilium_ventas_por_codigo with (security_invoker = true) as
select codigo, unidades_6m, unidades_12m, usd_6m, usd_12m, ultima_venta, nombre, rubro, subrubro, empresas, unidades_1m, unidades_3m
from public.contabilium_ventas_por_codigo_cache;
revoke all on public.contabilium_ventas_por_codigo from anon, authenticated;
grant select on public.contabilium_ventas_por_codigo to authenticated;

-- Cada 30 minutos de lunes a sábado en horario de trabajo y una vez de madrugada (después del histórico).
select cron.unschedule(jobid) from cron.job where jobname in ('ventas-por-codigo', 'ventas-por-codigo-noche');
select cron.schedule('ventas-por-codigo', '5,35 10-23 * * 1-6', $$select public.refresh_contabilium_ventas_por_codigo()$$);
select cron.schedule('ventas-por-codigo-noche', '50 9 * * *', $$select public.refresh_contabilium_ventas_por_codigo()$$);
