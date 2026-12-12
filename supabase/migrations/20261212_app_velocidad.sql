-- 12/12 (Felipe: «que cada pantalla traiga todo en menos de 1 o 2 segundos»). Medidor de velocidad real: cada
-- navegador anota cuánto tardó cada pantalla en traer sus datos (y cada guardado del espacio de trabajo) con
-- registrar_velocidad(), directo a la base (no pasa por Vercel). Un renglón por persona, día y pantalla con
-- veces, suma, máximo y cuántas pasaron de 2 segundos. Lo leen administradores y Gerencia.
create table if not exists public.app_velocidad (
  email text not null,
  dia date not null,
  pantalla text not null,
  veces integer not null default 0,
  suma_ms bigint not null default 0,
  max_ms integer not null default 0,
  lentas integer not null default 0,
  ultima_ms integer not null default 0,
  pedido_lento text not null default '',
  ultima timestamptz not null default now(),
  primary key (email, dia, pantalla)
);
alter table public.app_velocidad enable row level security;
revoke all on public.app_velocidad from anon, authenticated;
grant select on public.app_velocidad to authenticated;
drop policy if exists app_velocidad_ver on public.app_velocidad;
create policy app_velocidad_ver on public.app_velocidad for select to authenticated
  using ((select public.is_poliplast_crm_admin()) or (select public.is_poliplast_gerencia()));

create or replace function public.registrar_velocidad(p_pantalla text, p_ms integer, p_pedidos integer default 0, p_lento text default '')
returns void language plpgsql security definer set search_path = public as $$
declare
  v_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  v_ms integer := least(greatest(coalesce(p_ms, 0), 0), 60000);
  v_lento text := left(coalesce(p_lento, ''), 60);
begin
  if v_email = '' or p_pantalla is null or p_pantalla !~ '^[a-z0-9][a-z0-9._-]{0,40}$' then return; end if;
  if v_lento !~ '^[a-z0-9_/ -]*$' then v_lento := ''; end if;
  if not public.is_poliplast_crm_user() then return; end if;
  insert into public.app_velocidad as v (email, dia, pantalla, veces, suma_ms, max_ms, lentas, ultima_ms, pedido_lento)
  values (v_email, (now() at time zone 'America/Argentina/Buenos_Aires')::date, p_pantalla, 1, v_ms, v_ms,
          case when v_ms > 2000 then 1 else 0 end, v_ms, case when v_ms > 2000 then v_lento else '' end)
  on conflict (email, dia, pantalla) do update set
    veces = v.veces + 1,
    suma_ms = v.suma_ms + excluded.suma_ms,
    max_ms = greatest(v.max_ms, excluded.max_ms),
    lentas = v.lentas + excluded.lentas,
    ultima_ms = excluded.ultima_ms,
    pedido_lento = case when excluded.max_ms > v.max_ms and excluded.pedido_lento <> '' then excluded.pedido_lento else v.pedido_lento end,
    ultima = now();
end $$;
revoke all on function public.registrar_velocidad(text, integer, integer, text) from public, anon;
grant execute on function public.registrar_velocidad(text, integer, integer, text) to authenticated;
