-- Compras → «Subir comprobante de compra» (06/12, Felipe). ESCRITA SIN APLICAR: la aplica Felipe (o el orquestador con su OK).
-- Cada comprobante de compra que se sube (factura, ticket, remito) queda registrado con su archivo, a qué orden de compra
-- o gasto quedó atado y su huella (sha256) para frenar duplicados. NO guarda importes: el total de una compra es un costo
-- y esta tabla la lee toda la oficina. El archivo (que sí muestra los importes) va al bucket privado «compras»: lo ven
-- quien lo subió, quien ve costos (is_poliplast_costos) y quien carga gastos (is_poliplast_gastos).
-- Sin esta migración la app anda igual: el gasto guarda su archivo en el bucket «gastos» como siempre y la orden queda
-- recibida, solo que sin el comprobante adjunto (la pantalla lo avisa). Se puede correr dos veces.

create table if not exists public.purchase_documents (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  created_by text not null default lower(coalesce(auth.jwt() ->> 'email', '')),
  sha256 text,
  doc_type text,                               -- factura | ticket | remito | presupuesto | otro
  letter text,                                 -- A, B, C, E, M
  clase text check (clase is null or clase in ('mercaderia', 'gasto', 'servicio')),
  rubro text,                                  -- combustible, indumentaria, servicios, mantenimiento, fletes, libreria, comida, otros
  supplier text,
  supplier_key text,
  cuit text,
  number text,
  number_key text,                             -- número comparable (src/purchase-voucher.mjs numberKey)
  doc_date date,
  currency text,
  bucket text,                                 -- «compras» o «gastos»
  storage_path text,
  file_name text,
  order_id uuid references public.purchase_orders(id) on delete set null,
  gasto_id uuid references public.gastos(id) on delete set null,
  outcome text                                 -- recibida | orden | gasto | guardado
);

create unique index if not exists purchase_documents_sha on public.purchase_documents (sha256) where sha256 is not null;
create index if not exists purchase_documents_number on public.purchase_documents (number_key) where number_key is not null;
create index if not exists purchase_documents_order on public.purchase_documents (order_id) where order_id is not null;

alter table public.purchase_documents enable row level security;

do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'purchase_documents' and policyname = 'purchase_documents_read') then
    create policy purchase_documents_read on public.purchase_documents for select to authenticated
      using ((select public.is_poliplast_crm_user()) and lower(coalesce((select auth.jwt()) ->> 'email', '')) <> 'expedicion@grupopoliplast.com.ar');
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'purchase_documents' and policyname = 'purchase_documents_insert') then
    create policy purchase_documents_insert on public.purchase_documents for insert to authenticated
      with check ((select public.is_poliplast_crm_user()) and lower(created_by) = lower(coalesce((select auth.jwt()) ->> 'email', ''))
        and lower(created_by) <> 'expedicion@grupopoliplast.com.ar');
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'purchase_documents' and policyname = 'purchase_documents_update') then
    create policy purchase_documents_update on public.purchase_documents for update to authenticated
      using ((select public.is_poliplast_crm_user()) and lower(coalesce((select auth.jwt()) ->> 'email', '')) <> 'expedicion@grupopoliplast.com.ar')
      with check ((select public.is_poliplast_crm_user()));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'purchase_documents' and policyname = 'purchase_documents_delete') then
    create policy purchase_documents_delete on public.purchase_documents for delete to authenticated using ((select public.is_poliplast_crm_admin()));
  end if;
end $$;

-- Bucket privado para los comprobantes de compra (fotos y PDF, hasta 10 MB).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('compras', 'compras', false, 10485760, array['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/heic'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'compras_files_read') then
    create policy compras_files_read on storage.objects for select to authenticated
      using (bucket_id = 'compras' and (owner = (select auth.uid()) or (select public.is_poliplast_costos()) or (select public.is_poliplast_gastos())));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'compras_files_insert') then
    create policy compras_files_insert on storage.objects for insert to authenticated
      with check (bucket_id = 'compras' and (select public.is_poliplast_crm_user()) and lower(coalesce((select auth.jwt()) ->> 'email', '')) <> 'expedicion@grupopoliplast.com.ar');
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'compras_files_delete') then
    create policy compras_files_delete on storage.objects for delete to authenticated
      using (bucket_id = 'compras' and (select public.is_poliplast_crm_admin()));
  end if;
end $$;
