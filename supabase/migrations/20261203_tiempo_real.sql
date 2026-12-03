-- 03/12 TIEMPO REAL (Felipe: «datos al momento en toda la app, desde Contabilium hasta Mercado Libre»).
-- Se puede correr más de una vez. Solo crea/cambia lo de este archivo: no borra datos.
--  1) Cola de avisos de Mercado Libre (ml_notifications): la llena el receptor /api/ml-notificaciones (servidor, clave de
--     servicio) y la vacía el procesador. El equipo solo puede LEERLA (son ids de recursos, sin datos de compradores) para
--     que las pantallas se recarguen solas con Realtime.
--  2) Token de pg_cron 'tiempo-real' (crm_cron_tokens: sin políticas, solo base y servidor).
--  3) Relojes de la base (pg_cron + pg_net) que reemplazan o refuerzan los crons diarios de Vercel.
--  4) Realtime en crm_alerts, ml_notifications, ml_account_metrics y crm_system_status.

-- 1) Cola de avisos de Mercado Libre ------------------------------------------------------------------------------
create table if not exists public.ml_notifications (
  topic text not null,
  resource text not null,
  user_id text not null,
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  attempts integer not null default 0,
  last_error text,
  primary key (topic, resource),
  constraint ml_notifications_topic_chk check (topic in ('items', 'questions', 'orders_v2', 'shipments', 'claims')),
  constraint ml_notifications_resource_chk check (length(resource) <= 80 and resource ~ '^/[A-Za-z0-9/_-]+$'),
  constraint ml_notifications_user_chk check (user_id ~ '^[0-9]{3,20}$')
);
alter table public.ml_notifications enable row level security;
create index if not exists ml_notifications_pending_idx on public.ml_notifications (received_at) where processed_at is null;
create index if not exists ml_notifications_processed_idx on public.ml_notifications (processed_at);

do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'ml_notifications' and policyname = 'ml_notifications_read') then
    create policy ml_notifications_read on public.ml_notifications for select to authenticated using ((select public.is_poliplast_crm_user()));
  end if;
end $$;
-- Sin políticas de escritura: solo el servidor (clave de servicio) inserta, marca y limpia.
revoke insert, update, delete on public.ml_notifications from anon, authenticated;

-- Limpieza: lo procesado hace más de 3 días se borra (la cola no crece). Función de servidor, no la puede llamar el equipo.
create or replace function public.ml_notifications_cleanup()
returns integer
language sql
security definer
set search_path = public
as $$
  with gone as (delete from public.ml_notifications where processed_at < now() - interval '3 days' returning 1)
  select count(*)::integer from gone;
$$;
revoke all on function public.ml_notifications_cleanup() from public, anon, authenticated;

-- 2) Token para que pg_cron llame al servidor ---------------------------------------------------------------------
create table if not exists public.crm_cron_tokens (
  name text primary key,
  token text not null,
  created_at timestamptz not null default now()
);
alter table public.crm_cron_tokens enable row level security;
revoke all on public.crm_cron_tokens from anon, authenticated;
insert into public.crm_cron_tokens (name, token)
values ('tiempo-real', encode(extensions.gen_random_bytes(32), 'hex'))
on conflict (name) do nothing;

-- 3) Relojes (pg_cron). cron.schedule con el mismo nombre reemplaza el anterior. Horario argentino = UTC - 3.
-- Ayudante: arma la llamada al servidor con el token (nunca sale de la base).
create or replace function public.crm_call_cron(cron_name text, wait_ms integer default 60000)
returns bigint
language sql
security definer
set search_path = public, extensions
as $$
  select net.http_get(
    url := 'https://poli-crm.vercel.app/api/admin-users?cron=' || cron_name,
    headers := jsonb_build_object('x-cron-token', (select token from public.crm_cron_tokens where name = 'tiempo-real')),
    timeout_milliseconds := wait_ms);
$$;
revoke all on function public.crm_call_cron(text, integer) from public, anon, authenticated;

-- a) Procesador de avisos de ML y de Shopify: cada minuto, SOLO si hay algo pendiente (sin avisos no gasta nada).
select cron.schedule('tiempo-real', '* * * * *', $cron$
  select public.crm_call_cron('tiempo-real')
  where exists (select 1 from public.ml_notifications where processed_at is null and attempts < 5)
     or exists (select 1 from public.crm_system_status where key = 'shopify-dirty' and ok = false);
$cron$);

-- b) Contabilium: cada 2 minutos de lunes a sábado de 7 a 21 (antes cada 5 minutos todo el día; el servidor igual
--    se saltea fuera de horario). Mismo token de siempre ('contabilium-reciente').
select cron.schedule('contabilium-reciente', '*/2 10-23 * * 1-6', $cron$
  select net.http_get(
    url := 'https://poli-crm.vercel.app/api/admin-users?cron=contabilium-reciente',
    headers := jsonb_build_object('x-cron-token', (select token from public.crm_cron_tokens where name = 'contabilium-reciente')),
    timeout_milliseconds := 60000);
$cron$);

-- c) Stock de Contabilium: cada hora en horario de trabajo (antes una vez por día por tanda).
select cron.schedule('contabilium-stock', '20 10-23 * * 1-6', $cron$ select public.crm_call_cron('contabilium-stock-1'); $cron$);

-- d) Ventas de ML (resumen por cuenta): respaldo cada 2 horas por si un aviso se pierde (las notificaciones lo hacen
--    al momento). Las 6 cuentas escalonadas para no pisarse.
select cron.schedule('ml-ventas-1', '2 11-23/2 * * *', $cron$ select public.crm_call_cron('mercadolibre-ventas-1'); $cron$);
select cron.schedule('ml-ventas-2', '7 11-23/2 * * *', $cron$ select public.crm_call_cron('mercadolibre-ventas-2'); $cron$);
select cron.schedule('ml-ventas-3', '12 11-23/2 * * *', $cron$ select public.crm_call_cron('mercadolibre-ventas-3'); $cron$);
select cron.schedule('ml-ventas-4', '17 11-23/2 * * *', $cron$ select public.crm_call_cron('mercadolibre-ventas-4'); $cron$);
select cron.schedule('ml-ventas-5', '22 11-23/2 * * *', $cron$ select public.crm_call_cron('mercadolibre-ventas-5'); $cron$);
select cron.schedule('ml-ventas-6', '27 11-23/2 * * *', $cron$ select public.crm_call_cron('mercadolibre-ventas-6'); $cron$);

-- e) Shopify: respaldo cada 30 minutos en horario de trabajo (los avisos de la tienda lo hacen al momento).
select cron.schedule('shopify', '5,35 10-23 * * *', $cron$ select public.crm_call_cron('shopify'); $cron$);

-- f) Competencia por catálogo + tendencias: cada 4 horas (antes una vez por día).
select cron.schedule('ml-mercado', '45 11-23/4 * * *', $cron$ select public.crm_call_cron('mercadolibre-mercado'); $cron$);

-- g) Alertas («Qué atender hoy»): cada hora en horario de trabajo (antes una vez por día).
select cron.schedule('alertas', '50 10-23 * * *', $cron$ select public.crm_call_cron('alertas'); $cron$);

-- h) Limpieza de la cola de ML, una vez por día.
select cron.schedule('ml-notifications-cleanup', '15 7 * * *', $cron$ select public.ml_notifications_cleanup(); $cron$);

-- 4) Realtime: las pantallas se recargan solas cuando cambian estas tablas (cada persona solo recibe lo que puede leer).
do $$
declare
  t text;
begin
  foreach t in array array['crm_alerts', 'ml_notifications', 'ml_account_metrics', 'crm_system_status'] loop
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;
