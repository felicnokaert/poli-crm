-- 04/12 (Felipe): legajo con razón social del empleador, domicilio real y localidad. Solo columnas nuevas (no borra nada).
-- La ropa de trabajo (prenda, talle y bordado por pieza) va dentro de talles.equipo (jsonb que ya existe).
alter table public.rrhh_legajos add column if not exists razon_social text;
alter table public.rrhh_legajos add column if not exists domicilio text;
alter table public.rrhh_legajos add column if not exists localidad text;

-- Catálogo de prendas (Felipe: «si quiere agregar más indumentaria, un + y se guarda», con la descripción del proveedor
-- para armar el pedido). No se borra: se desactiva.
create table if not exists public.rrhh_prendas (
  id uuid primary key default gen_random_uuid(),
  pieza text not null check (pieza in ('arriba', 'abrigo', 'pantalon', 'calzado', 'otro')),
  nombre text not null,
  descripcion_proveedor text,
  codigo_proveedor text,
  lleva_bordado boolean not null default true,
  activa boolean not null default true,
  orden int,
  created_at timestamptz not null default now(),
  created_by text
);
create unique index if not exists rrhh_prendas_nombre on public.rrhh_prendas (pieza, lower(nombre));
alter table public.rrhh_prendas enable row level security;
do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'rrhh_prendas' and policyname = 'rrhh_prendas_rrhh_lee') then
    create policy rrhh_prendas_rrhh_lee on public.rrhh_prendas for select to authenticated using ((select public.puede_ver_rrhh()));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'rrhh_prendas' and policyname = 'rrhh_prendas_rrhh_alta') then
    create policy rrhh_prendas_rrhh_alta on public.rrhh_prendas for insert to authenticated with check ((select public.puede_ver_rrhh()));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'rrhh_prendas' and policyname = 'rrhh_prendas_rrhh_cambia') then
    create policy rrhh_prendas_rrhh_cambia on public.rrhh_prendas for update to authenticated using ((select public.puede_ver_rrhh())) with check ((select public.puede_ver_rrhh()));
  end if;
end $$;
revoke all on public.rrhh_prendas from anon;
revoke delete, truncate on public.rrhh_prendas from authenticated;
insert into public.rrhh_prendas (pieza, nombre, lleva_bordado, orden) values
  ('arriba', 'Remera', true, 1), ('arriba', 'Chomba', true, 2),
  ('abrigo', 'Buzo', true, 3), ('abrigo', 'Suéter', true, 4), ('abrigo', 'Saco', true, 5),
  ('pantalon', 'Pantalón cargo', false, 6), ('pantalon', 'Pantalón de vestir', false, 7),
  ('calzado', 'Zapato de seguridad', false, 8), ('calzado', 'Zapatilla de seguridad', false, 9)
on conflict do nothing;
