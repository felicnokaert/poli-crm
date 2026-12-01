-- 01/12 (Felipe: «mismo SKU, mismo precio» en todas las empresas). Precio de venta de cada SKU en cada empresa de
-- Contabilium (copia de solo lectura; la escribe el cron de costos). Antes solo quedaba el de la última empresa leída.
create table if not exists public.contabilium_precios (
  sku text not null,
  company text not null,
  nombre text,
  precio numeric,          -- sin IVA, en pesos
  precio_final numeric,    -- con IVA, en pesos
  updated_at timestamptz not null default now(),
  primary key (sku, company)
);
alter table public.contabilium_precios enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where tablename = 'contabilium_precios' and policyname = 'contabilium_precios_lectura') then
    create policy contabilium_precios_lectura on public.contabilium_precios for select to authenticated using (public.is_poliplast_crm_user());
  end if;
end $$;
-- Arranca con lo que ya está en product_costs (una empresa por SKU); el cron completa el resto en la próxima vuelta.
insert into public.contabilium_precios (sku, company, nombre, precio, precio_final, updated_at)
select upper(trim(sku)), coalesce(company, ''), name, (detail->>'precio')::numeric, (detail->>'precioFinal')::numeric, updated_at
from public.product_costs
where source = 'contabilium' and (detail->>'precioFinal')::numeric > 0 and coalesce(company, '') <> ''
on conflict (sku, company) do nothing;
