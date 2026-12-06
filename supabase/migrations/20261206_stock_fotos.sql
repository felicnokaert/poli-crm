-- 6/12 (Felipe, pensado para REPUESTOS Graco/Purmac): fotos de productos sacadas desde Stock / Conteo.
-- ESCRITA SIN APLICAR: la aplica el orquestador con el OK de Felipe.
-- Hoy catalog_product_photos y el bucket product-photos solo los escriben los administradores. Esto habilita a
-- Gerencia, depósito (Diego) y expedición SOLO A AGREGAR fotos (nunca borrar ni pisar las de otros):
--   1) bucket product-photos: subir archivos nuevos solo en la carpeta stock/ (sin update ni delete; la app sube con
--      upsert:false y un nombre único);
--   2) catalog_product_photos: insertar la foto principal de un producto que NO tiene (la clave primaria product_id frena
--      pisar una existente), marcada «subida desde Stock por <nombre>» para que Felipe la revise;
--   3) tabla nueva stock_fotos: varias fotos por SKU (también repuestos que no están en el catálogo). Insertar: esos
--      perfiles, a su nombre. Marcar revisada o borrar: solo administradores.
-- Se puede correr varias veces (if not exists / políticas en do-blocks).

create or replace function public.is_poliplast_stock_photo_uploader()
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $$
  select public.is_poliplast_crm_user()
    and (
      public.is_poliplast_crm_admin()
      or lower(coalesce(auth.jwt() ->> 'email', '')) = 'expedicion@grupopoliplast.com.ar'
      or exists (
        select 1 from public.app_user_roles r
        where lower(r.email) = lower(coalesce(auth.jwt() ->> 'email', ''))
          and r.role in ('admin', 'gerencia', 'deposito', 'expedicion')
      )
    );
$$;
revoke all on function public.is_poliplast_stock_photo_uploader() from public;
grant execute on function public.is_poliplast_stock_photo_uploader() to authenticated;

-- 1) Bucket: solo agregar, solo en stock/.
do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'product-photos stock insert') then
    create policy "product-photos stock insert" on storage.objects for insert to authenticated
      with check (bucket_id = 'product-photos' and name like 'stock/%' and (select public.is_poliplast_stock_photo_uploader()));
  end if;
end $$;

-- 2) Foto principal de un producto que no tiene: solo insertar, con la marca para revisar y desde la carpeta stock/.
do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'catalog_product_photos' and policyname = 'catalog_product_photos_stock_insert') then
    create policy catalog_product_photos_stock_insert on public.catalog_product_photos for insert to authenticated
      with check (
        (select public.is_poliplast_stock_photo_uploader())
        and source = 'stock'
        and approved_by like 'subida desde Stock por %'
        and url like 'https://nghwmtccpovrdtzvllwe.supabase.co/storage/v1/object/public/product-photos/stock/%'
      );
  end if;
end $$;

-- 3) Varias fotos por SKU.
create table if not exists public.stock_fotos (
  id uuid primary key default gen_random_uuid(),
  sku text not null,
  product_id uuid references public.catalog_products(id) on delete set null,
  url text not null check (url like 'https://nghwmtccpovrdtzvllwe.supabase.co/storage/v1/object/public/product-photos/stock/%'),
  path text not null default '',
  subida_por text not null default lower(coalesce(auth.jwt() ->> 'email', '')),
  subida_por_nombre text not null default '',
  principal boolean not null default false,
  revisada boolean not null default false,
  revisada_por text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists stock_fotos_sku on public.stock_fotos (sku, created_at desc);
alter table public.stock_fotos enable row level security;

do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'stock_fotos' and policyname = 'stock_fotos_read') then
    create policy stock_fotos_read on public.stock_fotos for select to authenticated using ((select public.is_poliplast_crm_user()));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'stock_fotos' and policyname = 'stock_fotos_insert') then
    create policy stock_fotos_insert on public.stock_fotos for insert to authenticated
      with check (
        (select public.is_poliplast_stock_photo_uploader())
        and subida_por = lower(coalesce(auth.jwt() ->> 'email', ''))
        and revisada = false
      );
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'stock_fotos' and policyname = 'stock_fotos_admin_update') then
    create policy stock_fotos_admin_update on public.stock_fotos for update to authenticated
      using ((select public.is_poliplast_crm_admin())) with check ((select public.is_poliplast_crm_admin()));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'stock_fotos' and policyname = 'stock_fotos_admin_delete') then
    create policy stock_fotos_admin_delete on public.stock_fotos for delete to authenticated
      using ((select public.is_poliplast_crm_admin()));
  end if;
end $$;
