-- 02/12 (Felipe vía orquestador; APLICADA 02/12 por el orquestador con OK de Felipe): el plano editable del depósito 3D.
-- Una fila por depósito ('vd' = Villa Domínico, 'mdq' = Mar del Plata) con el plano en JSON (racks, losa, escalera,
-- estanterías y objetos: posición, giro, medidas, niveles). Si no hay fila, la app dibuja el plano de fábrica.
-- Lo LEE todo el equipo del CRM; lo ESCRIBEN solo los administradores y el perfil «Jefe de depósito» (role 'deposito').
-- No se borra nada desde la app («Volver al plano original» guarda el de fábrica encima).
create table if not exists public.deposito_layout (
  deposito text primary key check (deposito in ('vd', 'mdq')),
  plano jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by text
);
alter table public.deposito_layout enable row level security;

create or replace function public.puede_editar_deposito_layout()
returns boolean language sql stable security definer set search_path to 'public' as $$
  select public.is_poliplast_crm_admin() or exists (
    select 1 from public.app_user_roles r
    where lower(r.email) = lower(coalesce(auth.jwt() ->> 'email', ''))
      and r.role in ('deposito', 'admin')
      and lower(r.email) like '%@grupopoliplast.com.ar'
      and lower(r.email) <> 'expedicion@grupopoliplast.com.ar'
  );
$$;
revoke all on function public.puede_editar_deposito_layout() from public, anon;
grant execute on function public.puede_editar_deposito_layout() to authenticated;

do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'deposito_layout' and policyname = 'deposito_layout_select') then
    create policy deposito_layout_select on public.deposito_layout for select to authenticated using ((select public.is_poliplast_crm_user()));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'deposito_layout' and policyname = 'deposito_layout_insert') then
    create policy deposito_layout_insert on public.deposito_layout for insert to authenticated with check ((select public.puede_editar_deposito_layout()));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'deposito_layout' and policyname = 'deposito_layout_update') then
    create policy deposito_layout_update on public.deposito_layout for update to authenticated using ((select public.puede_editar_deposito_layout())) with check ((select public.puede_editar_deposito_layout()));
  end if;
end $$;
revoke all on public.deposito_layout from anon;
grant select, insert, update on public.deposito_layout to authenticated;
