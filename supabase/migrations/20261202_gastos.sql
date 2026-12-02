-- Gastos (02/12, Felipe: «pasar de ganancia bruta a ganancia neta»). ESCRITA SIN APLICAR: la aplica Felipe.
-- Cada gasto con su ticket o factura (foto o PDF en el bucket privado «gastos»), categoría, empresa, depósito, medio de
-- pago/caja y quién lo cargó. Ganancia neta del mes = ganancia bruta − gastos del mes (eso lo calcula la app).
-- Quién lo ve y lo carga: administradores, perfil Gerencia y perfil Administrativo (o quien tenga «gastos» tildado a mano
-- en Equipo y cuentas). NO comerciales ni Expedición. Se puede correr dos veces.

-- 1) Permiso ------------------------------------------------------------------------------------------------------
create or replace function public.is_poliplast_gastos()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select lower(coalesce(auth.jwt() ->> 'email', '')) <> 'expedicion@grupopoliplast.com.ar'
    and (
      public.is_poliplast_crm_admin()
      or (
        lower(coalesce(auth.jwt() ->> 'email', '')) like '%@grupopoliplast.com.ar'
        and not exists (
          select 1 from public.module_access m
          where lower(m.email) = lower(coalesce(auth.jwt() ->> 'email', '')) and m.module = 'gastos' and m.allowed = false
        )
        and (
          exists (
            select 1 from public.app_user_roles r
            where lower(r.email) = lower(coalesce(auth.jwt() ->> 'email', '')) and r.role in ('gerencia', 'administrativo')
          )
          or exists (
            select 1 from public.module_access m
            where lower(m.email) = lower(coalesce(auth.jwt() ->> 'email', '')) and m.module = 'gastos' and m.allowed = true
          )
        )
      )
    );
$$;
revoke all on function public.is_poliplast_gastos() from public, anon;
grant execute on function public.is_poliplast_gastos() to authenticated;

-- 2) Categorías (editables por administradores) ------------------------------------------------------------------
create table if not exists public.gasto_categorias (
  id text primary key,
  nombre text not null,
  orden int not null default 100,
  activa boolean not null default true,
  created_at timestamptz not null default now()
);
alter table public.gasto_categorias enable row level security;

insert into public.gasto_categorias (id, nombre, orden) values
  ('envios', 'Envíos, fletes y transporte', 10),
  ('combustible', 'Combustible (nafta)', 20),
  ('luz', 'Luz', 30),
  ('gas', 'Gas', 40),
  ('agua', 'Agua', 50),
  ('grupo-electrogeno', 'Grupo electrógeno', 60),
  ('viaticos', 'Viáticos', 70),
  ('comida', 'Comida', 80),
  ('indumentaria', 'Indumentaria', 90),
  ('alquiler', 'Alquiler', 100),
  ('mantenimiento', 'Mantenimiento', 110),
  ('sueldos', 'Sueldos y cargas (solo total)', 120),
  ('impuestos', 'Impuestos y tasas', 130),
  ('servicios', 'Servicios (internet y teléfono)', 140),
  ('publicidad', 'Publicidad', 150),
  ('varios', 'Varios', 160)
on conflict (id) do nothing;

-- 3) Gastos ------------------------------------------------------------------------------------------------------
create table if not exists public.gastos (
  id uuid primary key default gen_random_uuid(),
  fecha date not null,
  empresa text not null check (empresa in ('POLIPLAST', 'COMARG', 'FOAMFACTORY', 'POLIOCHO')),
  deposito text check (deposito is null or deposito in ('Villa Domínico', 'Berazategui', 'Mar del Plata')),
  categoria text not null references public.gasto_categorias (id),
  proveedor text,
  cuit text,
  numero text,
  descripcion text,
  moneda text not null default 'ARS' check (moneda in ('ARS', 'USD')),
  total numeric(14, 2) not null check (total >= 0),
  iva numeric(14, 2) check (iva is null or (iva >= 0 and iva <= total)),
  tc numeric(12, 4) check (tc is null or tc > 0),          -- dólar BNA del día de carga (para pasar a USD)
  medio_pago text,                                          -- efectivo, transferencia, tarjeta, cheque…
  caja text,                                                -- preparado para las cajas de mostrador (todavía no existen)
  comprobante_path text,                                    -- archivo en el bucket «gastos» (null = sin comprobante)
  comprobante_tipo text check (comprobante_tipo is null or comprobante_tipo in ('ticket', 'factura', 'otro')),
  leido_ia boolean not null default false,
  anulado boolean not null default false,                   -- se anula en vez de borrar
  cargado_por text not null default lower(coalesce(auth.jwt() ->> 'email', '')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists gastos_fecha_idx on public.gastos (fecha);
create index if not exists gastos_empresa_fecha_idx on public.gastos (empresa, fecha);
alter table public.gastos enable row level security;

-- 4) Políticas ---------------------------------------------------------------------------------------------------
do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'gasto_categorias' and policyname = 'gasto_categorias_read') then
    create policy gasto_categorias_read on public.gasto_categorias for select to authenticated using ((select public.is_poliplast_gastos()));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'gasto_categorias' and policyname = 'gasto_categorias_admin') then
    create policy gasto_categorias_admin on public.gasto_categorias for all to authenticated
      using ((select public.is_poliplast_crm_admin())) with check ((select public.is_poliplast_crm_admin()));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'gastos' and policyname = 'gastos_read') then
    create policy gastos_read on public.gastos for select to authenticated using ((select public.is_poliplast_gastos()));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'gastos' and policyname = 'gastos_insert') then
    create policy gastos_insert on public.gastos for insert to authenticated
      with check ((select public.is_poliplast_gastos()) and lower(cargado_por) = lower(coalesce((select auth.jwt()) ->> 'email', '')));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'gastos' and policyname = 'gastos_update') then
    create policy gastos_update on public.gastos for update to authenticated
      using ((select public.is_poliplast_gastos())) with check ((select public.is_poliplast_gastos()));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'gastos' and policyname = 'gastos_delete') then
    create policy gastos_delete on public.gastos for delete to authenticated using ((select public.is_poliplast_crm_admin()));
  end if;
end $$;

-- 5) Bucket privado para tickets y facturas (fotos y PDF, hasta 10 MB) ------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('gastos', 'gastos', false, 10485760, array['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/heic'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'gastos_files_read') then
    create policy gastos_files_read on storage.objects for select to authenticated
      using (bucket_id = 'gastos' and (select public.is_poliplast_gastos()));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'gastos_files_insert') then
    create policy gastos_files_insert on storage.objects for insert to authenticated
      with check (bucket_id = 'gastos' and (select public.is_poliplast_gastos()));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'gastos_files_delete') then
    create policy gastos_files_delete on storage.objects for delete to authenticated
      using (bucket_id = 'gastos' and (select public.is_poliplast_crm_admin()));
  end if;
end $$;
