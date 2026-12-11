-- 11/12 (Felipe y Diego): espejo de SOLO LECTURA de Contabilium para Compras. ESCRITA SIN APLICAR.
-- 1) contabilium_proveedores: la lista de proveedores de las 4 empresas («Traer CUIT y contacto de Contabilium»), para
--    que la vea todo Compras sin tener que traerla en cada navegador. La lee la oficina; escribe solo el servidor.
-- 2) contabilium_compras: órdenes de compra (kind 'oc') y comprobantes de compra (kind 'compra') de cada empresa, si
--    Contabilium los da por API (la prueba de Compras → Compras (comprobantes) → «Probar Contabilium» lo dice).
--    Tiene importes: la leen solo quienes ven costos (is_poliplast_costos). Escribe solo el servidor.
-- La pantalla funciona sin esta migración (lo avisa). Nunca se escribe en Contabilium.

create table if not exists public.contabilium_proveedores (
  key text primary key,                 -- CUIT, o el nombre en minúsculas si no tiene
  name text not null,
  fantasia text,
  cuit text,
  ciudad text,
  provincia text,
  telefono text,
  email text,
  companies text[] not null default '{}', -- POLIPLAST, POLIOCHO, FOAMFACTORY, COMARG
  synced_at timestamptz not null default now()
);
alter table public.contabilium_proveedores enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where tablename = 'contabilium_proveedores' and policyname = 'contabilium_proveedores_read') then
    create policy contabilium_proveedores_read on public.contabilium_proveedores for select to authenticated using ((select public.is_poliplast_oficina()));
  end if;
end $$;

create table if not exists public.contabilium_compras (
  company text not null,
  kind text not null check (kind in ('oc', 'compra')),
  id text not null,
  numero text,
  tipo text,
  fecha date,
  proveedor text,
  cuit text,
  moneda text,
  tc numeric,
  total numeric,
  neto numeric,
  estado text,                          -- tal cual Contabilium: Pendiente, Aceptado, Pagado, Conciliado…
  orden_ref text,
  raw jsonb,
  synced_at timestamptz not null default now(),
  primary key (company, kind, id)
);
create index if not exists contabilium_compras_fecha on public.contabilium_compras (fecha desc);
alter table public.contabilium_compras enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where tablename = 'contabilium_compras' and policyname = 'contabilium_compras_read') then
    create policy contabilium_compras_read on public.contabilium_compras for select to authenticated using ((select public.is_poliplast_costos()));
  end if;
end $$;
