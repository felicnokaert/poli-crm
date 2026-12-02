-- 02/12 (Felipe): el Depósito 3D es para VER. Editar el plano (deposito_layout) lo pueden SOLO Felipe (felipe@ y
-- felipecnokaert@gmail.com) y Diego (diegoraul@). Función nueva: puede_editar_deposito_layout() NO se toca porque la
-- usan Reclamos (puede_ver_reclamos) y Clasificar. Misma lista que src/logistica/plano3d-editores.mjs.
create or replace function public.puede_editar_plano_3d()
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $$
  select lower(coalesce(auth.jwt() ->> 'email', '')) in
    ('felipe@grupopoliplast.com.ar', 'felipecnokaert@gmail.com', 'diegoraul@grupopoliplast.com.ar');
$$;
revoke all on function public.puede_editar_plano_3d() from public, anon;
grant execute on function public.puede_editar_plano_3d() to authenticated;

drop policy if exists deposito_layout_insert on public.deposito_layout;
create policy deposito_layout_insert on public.deposito_layout for insert to authenticated
  with check ((select public.puede_editar_plano_3d()));
drop policy if exists deposito_layout_update on public.deposito_layout;
create policy deposito_layout_update on public.deposito_layout for update to authenticated
  using ((select public.puede_editar_plano_3d())) with check ((select public.puede_editar_plano_3d()));
