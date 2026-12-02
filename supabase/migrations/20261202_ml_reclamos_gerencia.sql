-- 02/12 (Felipe: reportes de reclamos para Gerencia; SIN APLICAR hasta que el orquestador lo apruebe con Felipe).
-- 1) Gerencia (perfil 'gerencia' de app_user_roles) también ve los casos y puede confirmar o corregir la causa.
-- 2) La causa (motivo_real) suma los valores nuevos: título confuso, SKU mal cargado, mal preparado, arrepentido. Los de la
--    primera versión siguen valiendo (nada se borra ni se cambia).
-- No borra datos: cambia una restricción y reemplaza dos políticas.
create or replace function public.puede_ver_reclamos()
returns boolean language sql stable security definer set search_path to 'public' as $$
  select public.puede_editar_deposito_layout() or exists (
    select 1 from public.app_user_roles r
    where lower(r.email) = lower(coalesce(auth.jwt() ->> 'email', ''))
      and r.role = 'gerencia'
      and lower(r.email) like '%@grupopoliplast.com.ar'
      and lower(r.email) <> 'expedicion@grupopoliplast.com.ar'
  );
$$;
revoke all on function public.puede_ver_reclamos() from public, anon;
grant execute on function public.puede_ver_reclamos() to authenticated;

drop policy if exists ml_reclamos_select on public.ml_reclamos;
create policy ml_reclamos_select on public.ml_reclamos for select to authenticated using ((select public.puede_ver_reclamos()));
drop policy if exists ml_reclamos_update on public.ml_reclamos;
create policy ml_reclamos_update on public.ml_reclamos for update to authenticated using ((select public.puede_ver_reclamos())) with check ((select public.puede_ver_reclamos()));

alter table public.ml_reclamos drop constraint if exists ml_reclamos_motivo_real_check;
alter table public.ml_reclamos add constraint ml_reclamos_motivo_real_check check (motivo_real is null or motivo_real in (
  'titulo_confuso', 'sku_mal_cargado', 'mal_preparado', 'embalaje', 'transporte', 'falla_producto', 'arrepentido', 'otro',
  'producto_equivocado', 'variante_equivocada', 'cantidad', 'faltante', 'error_cliente'));
