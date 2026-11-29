-- Costos por SKU en un solo lugar (29/11, Felipe: «por ahora los costos que traiga Contabilium; una vez cargadas las
-- compras, si el SKU coincide o es nuevo, se actualiza/carga ese valor»). Una fila por SKU con la fuente:
-- 'compra' (la última orden de compra con costo) manda sobre 'contabilium' (copia diaria). Los kits se calculan con
-- los componentes de Dosificado, no se guardan acá. Lee el equipo; escribe el equipo (al recibir compras) y el servidor.
create table if not exists public.product_costs (
  sku text primary key,
  name text not null default '',
  cost numeric not null check (cost >= 0),
  currency text not null default 'USD' check (currency in ('USD', 'ARS')),
  source text not null check (source in ('contabilium', 'compra', 'manual')),
  company text not null default '',
  detail jsonb not null default '{}'::jsonb,
  updated_by text not null default '',
  updated_at timestamptz not null default now()
);

alter table public.product_costs enable row level security;

do $$ begin
  if not exists (select 1 from pg_policies where tablename = 'product_costs' and policyname = 'product_costs_read') then
    create policy product_costs_read on public.product_costs for select using (public.is_poliplast_crm_user());
  end if;
  if not exists (select 1 from pg_policies where tablename = 'product_costs' and policyname = 'product_costs_write') then
    create policy product_costs_write on public.product_costs for insert with check (public.is_poliplast_crm_user() and source in ('compra', 'manual'));
  end if;
  if not exists (select 1 from pg_policies where tablename = 'product_costs' and policyname = 'product_costs_update') then
    create policy product_costs_update on public.product_costs for update using (public.is_poliplast_crm_user()) with check (public.is_poliplast_crm_user() and source in ('compra', 'manual'));
  end if;
end $$;
