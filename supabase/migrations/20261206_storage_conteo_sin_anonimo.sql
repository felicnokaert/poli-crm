-- 6/12 (testeo por perfil): los buckets públicos conteo-dosificados y conteo-devoluciones aceptaban subidas ANÓNIMAS
-- (cualquiera con la clave pública). Ninguna app sube ahí todavía (confirmado con el chat de conteo: son para la mudanza
-- de la base de conteo). Ahora solo usuarios de la app con sesión. En la mudanza, Poliplast App tiene que subir con el
-- cliente con sesión (no con conteoDb). SIN APLICAR (falta la confirmación de Felipe en Supabase).
drop policy if exists conteo_dosificados_upload on storage.objects;
create policy conteo_dosificados_upload on storage.objects for insert to authenticated
  with check (bucket_id = 'conteo-dosificados' and (select public.is_poliplast_crm_user()));
drop policy if exists conteo_devoluciones_upload on storage.objects;
create policy conteo_devoluciones_upload on storage.objects for insert to authenticated
  with check (bucket_id = 'conteo-devoluciones' and name like 'fotos/%' and (select public.is_poliplast_crm_user()));
