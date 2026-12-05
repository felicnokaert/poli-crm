-- 07/12 (Felipe): SERCOB es una cuenta de tercero. El cliente le paga a SERCOB el bruto (el recibo va por el bruto) y
-- SERCOB nos trae el efectivo menos su comisión. Esta tabla guarda la comisión (%) con su fecha «desde»: cada cobro usa
-- la que regía el día que el cliente pagó. No se edita ni se borra: una carga nueva reemplaza a la anterior desde su fecha.
-- Leen los que ven Cobros (recibos_puede); cargan solo administradores, perfil Administrativo y Administración (Juan Manuel, Karen).
-- Se puede correr varias veces.
create table if not exists recibos.terceros_comisiones (
  id uuid primary key default gen_random_uuid(),
  tercero text not null check (tercero in ('SERCOB', 'MASTIN')),
  pct numeric(5,2) not null check (pct >= 0 and pct < 100),
  desde date not null,
  nota text,
  creado_por uuid default auth.uid(),
  creado_email text,
  created_at timestamptz not null default now()
);
create index if not exists terceros_comisiones_tercero_desde on recibos.terceros_comisiones (tercero, desde desc);

create or replace function public.recibos_puede_comision()
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $$
  select coalesce(public.recibos_puede(), false) and (
    coalesce(public.is_poliplast_crm_admin(), false)
    or exists (select 1 from public.app_user_roles r where lower(r.email) = lower(coalesce(auth.jwt() ->> 'email', '')) and r.role in ('admin', 'administrativo'))
    or lower(coalesce(auth.jwt() ->> 'email', '')) in ('juanmanuel@grupopoliplast.com.ar', 'karen@grupopoliplast.com.ar')
  )
$$;
revoke all on function public.recibos_puede_comision() from public, anon;
grant execute on function public.recibos_puede_comision() to authenticated;

alter table recibos.terceros_comisiones enable row level security;
grant select, insert on recibos.terceros_comisiones to authenticated;

do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'recibos' and tablename = 'terceros_comisiones' and policyname = 'terceros_comisiones_leer') then
    create policy terceros_comisiones_leer on recibos.terceros_comisiones for select to authenticated using ((select public.recibos_puede()));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'recibos' and tablename = 'terceros_comisiones' and policyname = 'terceros_comisiones_cargar') then
    create policy terceros_comisiones_cargar on recibos.terceros_comisiones for insert to authenticated with check ((select public.recibos_puede_comision()));
  end if;
end $$;
