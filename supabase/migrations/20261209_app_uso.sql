-- 9/12 (Felipe): uso de la app por persona y módulo (un renglón por persona, módulo y día). Lo escribe la propia
-- sesión con registrar_uso() (directo a Supabase, no pasa por Vercel); lo leen administradores y Gerencia.
create table if not exists public.app_uso (
  email text not null,
  dia date not null,
  modulo text not null,
  veces integer not null default 1,
  ultima timestamptz not null default now(),
  primary key (email, dia, modulo)
);
alter table public.app_uso enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where tablename = 'app_uso' and policyname = 'app_uso_ver') then
    create policy app_uso_ver on public.app_uso for select to authenticated using ((select public.is_poliplast_crm_admin()) or (select public.is_poliplast_gerencia()));
  end if;
end $$;
create or replace function public.registrar_uso(p_modulo text)
returns void language plpgsql security definer set search_path = public as $$
declare v_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
begin
  if v_email = '' or p_modulo is null or p_modulo !~ '^[a-z0-9][a-z0-9._-]{0,40}$' then return; end if;
  if not public.is_poliplast_crm_user() then return; end if;
  insert into public.app_uso (email, dia, modulo) values (v_email, (now() at time zone 'America/Argentina/Buenos_Aires')::date, p_modulo)
  on conflict (email, dia, modulo) do update set veces = app_uso.veces + 1, ultima = now();
end $$;
revoke all on function public.registrar_uso(text) from public, anon;
grant execute on function public.registrar_uso(text) to authenticated;
