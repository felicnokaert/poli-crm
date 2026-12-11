-- 11/12 (Felipe): recibos de sueldo que llegan por mail → app, firma con el dedo y copia en Drive.
-- ESCRITA SIN APLICAR (pide el OK de Felipe). No guarda importes: bruto y neto quedan como estaban (vacíos).
-- Columnas nuevas en rrhh_recibos y un depósito PRIVADO: solo el servidor lee y escribe los PDF (no hay políticas para
-- usuarios en storage.objects de este depósito; la app pide links de 10 minutos al servidor).

alter table public.rrhh_recibos
  add column if not exists origen text,
  add column if not exists archivo_sha text,
  add column if not exists firmado_at timestamptz,
  add column if not exists firmado_por text,
  add column if not exists firma_path text,
  add column if not exists firma_nombre text,
  add column if not exists drive_file_id text,
  add column if not exists drive_cuenta text;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('rrhh-recibos', 'rrhh-recibos', false, 10485760, array['application/pdf'])
on conflict (id) do nothing;
