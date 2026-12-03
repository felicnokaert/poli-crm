-- 3/12 (Felipe): «lo que son clientes y empresas, traer automático de Contabilium y guardar en nuestra base», sin
-- borrar nada. Dos tablas nuevas, SIN APLICAR (las aplica el orquestador / Felipe):
--
-- 1) clientes_compras: un renglón por ficha de Contabilium (empresa + id de cliente) que COMPRÓ alguna vez
--    (FC* o COT; COT = venta sin factura; sin borradores «XXXX-00000000»). Lleva lo fiscal de la ficha (razón social,
--    CUIT, condición de IVA, domicilio) y el resumen de compras (primera, última, cantidad en 6 y 12 meses). Si el
--    cliente compró y todavía no tiene ficha copiada, entra igual con el nombre del comprobante (tiene_ficha = false);
--    la ficha la completa el cron de Contabilium (missingClientIds) y la próxima vuelta la suma.
--    La llena SOLO la función refresh_clientes_compras() (pg_cron cada hora en horario de trabajo). Nunca borra:
--    lo que ya está queda; un dato fiscal vacío de Contabilium no pisa uno que ya teníamos.
--    La app (cada navegador) la usa para sumar a la cartera los clientes nuevos y comparar lo fiscal (src/contabilium-clients.mjs).
--
-- 2) bcra_deudores: caché de la Central de Deudores del BCRA por CUIT (7 días). Escribe solo el servidor
--    (action 'bcra' de api/admin-users.js con la clave de servicio); lee el equipo de oficina.
--
-- Las dos: lectura para is_poliplast_oficina() (todo el equipo menos expedicion@), sin políticas de escritura.
-- Se puede correr dos veces.

create table if not exists public.clientes_compras (
  company text not null,
  cliente_id text not null,
  razon_social text,
  cuit text,               -- solo dígitos (puede ser DNI si la ficha es de consumidor final)
  condicion_iva text,      -- RI, MO, CF, EX (como lo guarda Contabilium)
  domicilio text,
  ciudad text,
  provincia text,
  cp text,
  telefono text,
  email text,
  tiene_ficha boolean not null default false,
  primera_compra date,
  ultima_compra date,
  compras_6m integer not null default 0,
  compras_12m integer not null default 0,
  compras_total integer not null default 0,
  first_seen timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (company, cliente_id)
);
create index if not exists clientes_compras_cuit on public.clientes_compras (cuit);
create index if not exists clientes_compras_ultima on public.clientes_compras (ultima_compra desc);
create index if not exists clientes_compras_updated on public.clientes_compras (updated_at desc);
alter table public.clientes_compras enable row level security;

do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'clientes_compras' and policyname = 'clientes_compras_read') then
    create policy clientes_compras_read on public.clientes_compras
      for select to authenticated using ((select public.is_poliplast_oficina()));
  end if;
end $$;

-- Arma / actualiza la tabla desde los comprobantes y las fichas. Devuelve cuántos renglones cambiaron.
create or replace function public.refresh_clientes_compras()
returns integer
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  changed integer;
begin
  with ventas as (
    select company,
           cliente_id,
           (array_agg(cliente order by fecha desc nulls last))[1] as nombre,
           min(fecha) as primera,
           max(fecha) as ultima,
           count(*) filter (where fecha >= current_date - 182) as c6,
           count(*) filter (where fecha >= current_date - 365) as c12,
           count(*) as ct
      from public.contabilium_comprobantes
     where cliente_id is not null
       and (tipo like 'FC%' or tipo = 'COT')
       and coalesce(numero, '') not like '%-00000000'
     group by company, cliente_id
  ), filas as (
    select v.company,
           v.cliente_id,
           coalesce(nullif(btrim(k.razon_social), ''), nullif(btrim(v.nombre), '')) as razon_social,
           nullif(k.cuit, '') as cuit,
           nullif(btrim(k.raw ->> 'CondicionIva'), '') as condicion_iva,
           nullif(btrim(concat_ws(' ', nullif(btrim(k.raw ->> 'Domicilio'), ''), nullif(btrim(k.raw ->> 'PisoDepto'), ''))), '') as domicilio,
           nullif(btrim(k.ciudad), '') as ciudad,
           nullif(btrim(k.provincia), '') as provincia,
           nullif(btrim(k.raw ->> 'Cp'), '') as cp,
           nullif(btrim(k.telefono), '') as telefono,
           nullif(btrim(k.email), '') as email,
           (k.id is not null and not coalesce(k.raw ? 'notFound', false)) as tiene_ficha,
           v.primera, v.ultima, v.c6::integer as c6, v.c12::integer as c12, v.ct::integer as ct
      from ventas v
      left join public.contabilium_clientes k on k.company = v.company and k.id = v.cliente_id
  )
  insert into public.clientes_compras as c (company, cliente_id, razon_social, cuit, condicion_iva, domicilio, ciudad, provincia, cp,
                                            telefono, email, tiene_ficha, primera_compra, ultima_compra, compras_6m, compras_12m, compras_total)
  select company, cliente_id, razon_social, cuit, condicion_iva, domicilio, ciudad, provincia, cp,
         telefono, email, tiene_ficha, primera, ultima, c6, c12, ct
    from filas
  on conflict (company, cliente_id) do update set
    razon_social  = coalesce(excluded.razon_social, c.razon_social),
    cuit          = coalesce(excluded.cuit, c.cuit),
    condicion_iva = coalesce(excluded.condicion_iva, c.condicion_iva),
    domicilio     = coalesce(excluded.domicilio, c.domicilio),
    ciudad        = coalesce(excluded.ciudad, c.ciudad),
    provincia     = coalesce(excluded.provincia, c.provincia),
    cp            = coalesce(excluded.cp, c.cp),
    telefono      = coalesce(excluded.telefono, c.telefono),
    email         = coalesce(excluded.email, c.email),
    tiene_ficha   = excluded.tiene_ficha or c.tiene_ficha,
    primera_compra = excluded.primera_compra,
    ultima_compra  = excluded.ultima_compra,
    compras_6m     = excluded.compras_6m,
    compras_12m    = excluded.compras_12m,
    compras_total  = excluded.compras_total,
    updated_at     = now()
  where (c.razon_social, c.cuit, c.condicion_iva, c.domicilio, c.ciudad, c.provincia, c.cp, c.telefono, c.email, c.tiene_ficha,
         c.primera_compra, c.ultima_compra, c.compras_6m, c.compras_12m, c.compras_total)
        is distinct from
        (coalesce(excluded.razon_social, c.razon_social), coalesce(excluded.cuit, c.cuit), coalesce(excluded.condicion_iva, c.condicion_iva),
         coalesce(excluded.domicilio, c.domicilio), coalesce(excluded.ciudad, c.ciudad), coalesce(excluded.provincia, c.provincia),
         coalesce(excluded.cp, c.cp), coalesce(excluded.telefono, c.telefono), coalesce(excluded.email, c.email),
         excluded.tiene_ficha or c.tiene_ficha, excluded.primera_compra, excluded.ultima_compra,
         excluded.compras_6m, excluded.compras_12m, excluded.compras_total);
  get diagnostics changed = row_count;
  return changed;
end;
$$;

revoke all on function public.refresh_clientes_compras() from public, anon, authenticated;
grant execute on function public.refresh_clientes_compras() to service_role;

-- Primera carga.
select public.refresh_clientes_compras();

-- Reloj: cada hora en horario de trabajo (lun a sáb, 07:25 a 20:25 argentinas) y una pasada de madrugada (por los
-- 6 y 12 meses, que cambian con el día aunque no entren comprobantes). Comprobantes nuevos entran cada 2 minutos
-- (contabilium-reciente): en menos de una hora están en la cartera.
select cron.schedule('clientes-compras', '25 10-23 * * 1-6', $cron$ select public.refresh_clientes_compras(); $cron$);
select cron.schedule('clientes-compras-noche', '40 6 * * *', $cron$ select public.refresh_clientes_compras(); $cron$);

-- Central de Deudores del BCRA (caché de 7 días por CUIT).
create table if not exists public.bcra_deudores (
  cuit text primary key,               -- 11 dígitos
  consultado_at timestamptz not null default now(),
  estado text not null,                -- 'ok' | 'sin-deudas' | 'error'
  denominacion text,
  periodo text,                        -- AAAAMM del último informe
  situacion_max integer,               -- 1 normal … 5 irrecuperable (6 irrecuperable por disposición técnica)
  deuda_total numeric,                 -- en miles de pesos, como lo informa el BCRA
  entidades integer,                   -- en cuántas entidades tiene deuda
  cheques_rechazados integer,
  cheques_sin_pagar integer,
  historico jsonb,                     -- [{periodo, situacion_max, deuda_total}] últimos 24 meses
  error text,
  raw jsonb
);
create index if not exists bcra_deudores_consultado on public.bcra_deudores (consultado_at desc);
alter table public.bcra_deudores enable row level security;

do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'bcra_deudores' and policyname = 'bcra_deudores_read') then
    create policy bcra_deudores_read on public.bcra_deudores
      for select to authenticated using ((select public.is_poliplast_oficina()));
  end if;
end $$;
