-- 01/12 (Felipe): «Eliminar» lo que no es producto (traslado, mano de obra, envío, ajuste, tipo de cambio, servicios…).
-- Solo saca el código de NUESTRAS listas (Stock / Revisar, rankings, Falta en Conteo / Dosificado); no toca Contabilium.
-- No se borra nada: «Volver a mostrar» pone activo = false (así Felipe no tiene que aprobar DELETE).
-- Leen todos los del equipo; escriben solo los administradores del CRM (is_poliplast_crm_admin).
-- NO APLICADA: la aplica el chat de Poliplast App con el OK de Felipe.
create table if not exists public.productos_eliminados (
  sku text primary key,
  nombre text not null default '',
  motivo text not null default '',
  activo boolean not null default true,
  eliminado_por text not null default coalesce(auth.email(), ''),
  eliminado_at timestamptz not null default now()
);
alter table public.productos_eliminados enable row level security;

do $$ begin
  if not exists (select 1 from pg_policies where tablename = 'productos_eliminados' and policyname = 'productos_eliminados_leer') then
    create policy productos_eliminados_leer on public.productos_eliminados for select using (public.is_poliplast_crm_user());
  end if;
  if not exists (select 1 from pg_policies where tablename = 'productos_eliminados' and policyname = 'productos_eliminados_alta') then
    create policy productos_eliminados_alta on public.productos_eliminados for insert with check (public.is_poliplast_crm_admin());
  end if;
  if not exists (select 1 from pg_policies where tablename = 'productos_eliminados' and policyname = 'productos_eliminados_cambio') then
    create policy productos_eliminados_cambio on public.productos_eliminados for update using (public.is_poliplast_crm_admin()) with check (public.is_poliplast_crm_admin());
  end if;
end $$;
