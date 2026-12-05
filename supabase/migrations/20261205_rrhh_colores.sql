-- 5/12 (Felipe): colores del calendario de RRHH (vacaciones y licencias), por sector o por persona, los elige RRHH.
-- clave = 'sector:<nombre>' o 'persona:<legajo_id>'. Sin borrado (se vuelve al de fábrica poniendo color vacío).
create table if not exists public.rrhh_colores (
  clave text primary key,
  color text not null default '',
  updated_at timestamptz not null default now(),
  updated_by text
);
alter table public.rrhh_colores enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where tablename = 'rrhh_colores' and policyname = 'rrhh_colores_lee') then
    create policy rrhh_colores_lee on public.rrhh_colores for select using ((select public.puede_ver_rrhh()));
  end if;
  if not exists (select 1 from pg_policies where tablename = 'rrhh_colores' and policyname = 'rrhh_colores_alta') then
    create policy rrhh_colores_alta on public.rrhh_colores for insert with check ((select public.puede_ver_rrhh()));
  end if;
  if not exists (select 1 from pg_policies where tablename = 'rrhh_colores' and policyname = 'rrhh_colores_cambia') then
    create policy rrhh_colores_cambia on public.rrhh_colores for update using ((select public.puede_ver_rrhh())) with check ((select public.puede_ver_rrhh()));
  end if;
end $$;
grant select, insert, update on public.rrhh_colores to authenticated;
