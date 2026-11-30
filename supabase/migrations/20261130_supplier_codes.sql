-- Código del proveedor ↔ nuestro SKU (30/11, Felipe: «vincular el código del proveedor a nuestro SKU»). Una fila por
-- proveedor (nombre normalizado) y código suyo. La usan «Leer documento del proveedor» y «Comparar con la factura»
-- para emparejar solos los renglones la segunda vez. Lee y escribe el equipo del CRM.
create table if not exists public.supplier_codes (
  supplier_key text not null,
  supplier_code text not null,
  supplier text not null default '',
  sku text not null,
  name text not null default '',
  created_by_email text not null default coalesce(auth.jwt() ->> 'email', ''),
  updated_at timestamptz not null default now(),
  primary key (supplier_key, supplier_code)
);

alter table public.supplier_codes enable row level security;

do $$ begin
  if not exists (select 1 from pg_policies where tablename = 'supplier_codes' and policyname = 'supplier_codes_read') then
    create policy supplier_codes_read on public.supplier_codes for select using (public.is_poliplast_crm_user());
  end if;
  if not exists (select 1 from pg_policies where tablename = 'supplier_codes' and policyname = 'supplier_codes_insert') then
    create policy supplier_codes_insert on public.supplier_codes for insert with check (public.is_poliplast_crm_user());
  end if;
  if not exists (select 1 from pg_policies where tablename = 'supplier_codes' and policyname = 'supplier_codes_update') then
    create policy supplier_codes_update on public.supplier_codes for update using (public.is_poliplast_crm_user()) with check (public.is_poliplast_crm_user());
  end if;
  if not exists (select 1 from pg_policies where tablename = 'supplier_codes' and policyname = 'supplier_codes_delete') then
    create policy supplier_codes_delete on public.supplier_codes for delete using (public.is_poliplast_crm_user());
  end if;
end $$;
