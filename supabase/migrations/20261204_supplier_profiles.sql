-- Compras → Proveedores (4/12, Felipe: «Compras súper inteligente: los principales proveedores por la CANTIDAD de
-- compras, sus condiciones y si nos conviene; comparar proveedores; buscar proveedores nuevos»).
-- Una fila por proveedor (nombre normalizado, mismo criterio que supplier_codes.supplier_key): lo que la app NO puede
-- sacar de las órdenes de compra (condiciones de pago, mínimo, flete, descuentos, plazo prometido, contacto, notas) y
-- los PROSPECTOS de proveedor (estado 'prospecto': encontrados con «Buscar proveedores nuevos»; nunca se los contacta
-- solo). Lo demás (cantidad de compras, montos, productos, plazos reales) se calcula de purchase_orders.
-- Lee y escribe la oficina (igual que purchase_orders); borrar, solo administradores. Sin esta tabla la pantalla
-- funciona igual leyendo las órdenes (solo no se pueden guardar condiciones ni prospectos).
create table if not exists public.supplier_profiles (
  supplier_key text primary key check (supplier_key <> ''),
  name text not null default '',
  cuit text not null default '',
  rubro text not null default '',
  contacto text not null default '',
  telefono text not null default '',
  email text not null default '',
  web text not null default '',
  ciudad text not null default '',
  pago_forma text not null default '',
  pago_dias integer check (pago_dias is null or pago_dias between 0 and 365),
  minimo text not null default '',
  flete text not null default '',
  descuentos text not null default '',
  entrega_dias integer check (entrega_dias is null or entrega_dias between 0 and 365),
  productos text not null default '',
  notas text not null default '',
  estado text not null default 'activo' check (estado in ('activo', 'prospecto', 'descartado')),
  origen text not null default 'compras' check (origen in ('compras', 'contabilium', 'busqueda', 'manual')),
  updated_by_email text not null default coalesce(auth.jwt() ->> 'email', ''),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.supplier_profiles enable row level security;

do $$ begin
  if not exists (select 1 from pg_policies where tablename = 'supplier_profiles' and policyname = 'supplier_profiles_read') then
    create policy supplier_profiles_read on public.supplier_profiles for select using ((select public.is_poliplast_oficina()));
  end if;
  if not exists (select 1 from pg_policies where tablename = 'supplier_profiles' and policyname = 'supplier_profiles_insert') then
    create policy supplier_profiles_insert on public.supplier_profiles for insert with check ((select public.is_poliplast_oficina()));
  end if;
  if not exists (select 1 from pg_policies where tablename = 'supplier_profiles' and policyname = 'supplier_profiles_update') then
    create policy supplier_profiles_update on public.supplier_profiles for update using ((select public.is_poliplast_oficina())) with check ((select public.is_poliplast_oficina()));
  end if;
  if not exists (select 1 from pg_policies where tablename = 'supplier_profiles' and policyname = 'supplier_profiles_delete') then
    create policy supplier_profiles_delete on public.supplier_profiles for delete using ((select public.is_poliplast_crm_admin()));
  end if;
end $$;
