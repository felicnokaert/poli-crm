-- 7/12 (Felipe): remitos «por cuenta y orden de MAS-TIN». Nosotros subimos el remito (POLIOCHO 0002…) y Abigail
-- (MAS TIN, otra empresa) marca desde un LINK propio, sin usuario ni acceso a la app, el estado y la fecha estimada
-- de salida. Abigail NO toca la base: el link pasa por el servidor (lib/mastin-remitos.mjs, clave de servicio) y solo
-- puede leer esta tabla y cambiar estado / fecha / nota. Nicolás no ve nada. Al cliente le avisamos nosotros.
-- Sin políticas de borrado: lo que se cargó mal se archiva.

create table if not exists public.mastin_remitos (
  id uuid primary key default gen_random_uuid(),
  numero text not null default '',
  fecha date,
  cliente text not null default '',
  localidad text not null default '',
  transporte text not null default '',
  sistemas text not null default '',
  pdf_path text,
  estado text not null default 'pendiente' check (estado in ('pendiente', 'preparacion', 'sale', 'salio')),
  fecha_estimada date,
  nota_mastin text not null default '',
  mastin_at timestamptz,
  visto_at timestamptz,
  archivado boolean not null default false,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists mastin_remitos_lista on public.mastin_remitos (archivado, created_at desc);

alter table public.mastin_remitos enable row level security;

do $$ begin
  if not exists (select 1 from pg_policies where tablename = 'mastin_remitos' and policyname = 'mastin_remitos_leer') then
    create policy mastin_remitos_leer on public.mastin_remitos for select to authenticated using (public.is_poliplast_oficina());
  end if;
  if not exists (select 1 from pg_policies where tablename = 'mastin_remitos' and policyname = 'mastin_remitos_cargar') then
    create policy mastin_remitos_cargar on public.mastin_remitos for insert to authenticated with check (public.is_poliplast_oficina());
  end if;
  if not exists (select 1 from pg_policies where tablename = 'mastin_remitos' and policyname = 'mastin_remitos_cambiar') then
    create policy mastin_remitos_cambiar on public.mastin_remitos for update to authenticated using (public.is_poliplast_oficina()) with check (public.is_poliplast_oficina());
  end if;
end $$;

-- Bucket privado para los PDF/fotos de los remitos (Abigail los ve con un link firmado de 10 minutos que arma el servidor).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('mastin-remitos', 'mastin-remitos', false, 15728640, array['application/pdf', 'image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'mastin_remitos_subir') then
    create policy mastin_remitos_subir on storage.objects for insert to authenticated
      with check (bucket_id = 'mastin-remitos' and public.is_poliplast_oficina());
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'mastin_remitos_ver') then
    create policy mastin_remitos_ver on storage.objects for select to authenticated
      using (bucket_id = 'mastin-remitos' and public.is_poliplast_oficina());
  end if;
end $$;
