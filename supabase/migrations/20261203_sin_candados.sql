-- 03/12 (Felipe: «sacá los candados, no los quiero»). ESCRITA SIN APLICAR: la aplica Felipe. Se puede correr dos veces.
-- En «Qué ve» ya no hay casillas bloqueadas. Lo que la base restringía a administradores y ahora se puede tildar:
--   Gastos → Categorías (gasto_categorias): además de los administradores, quien tenga Gastos (is_poliplast_gastos) Y
--   el tilde «Categorías» (module_access 'gastos.categorias' = true) puede crear, renombrar y apagar categorías.
-- El Fichero va en 20261203_fichero_tildado.sql. Lo demás que era «solo Felipe» (Prospección, Mapa → Prospectos,
-- Mercado Libre → Publicidad) no tiene tabla propia restringida: vive en el espacio de trabajo de cada persona.

create or replace function public.puede_editar_gasto_categorias()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_poliplast_crm_admin()
      or (
        public.is_poliplast_gastos()
        and exists (
          select 1 from public.module_access m
           where m.module = 'gastos.categorias' and m.allowed
             and lower(m.email) = lower(coalesce((select auth.jwt() ->> 'email'), ''))
        )
      );
$$;
revoke all on function public.puede_editar_gasto_categorias() from public, anon;
grant execute on function public.puede_editar_gasto_categorias() to authenticated;

drop policy if exists gasto_categorias_admin on public.gasto_categorias;
create policy gasto_categorias_admin on public.gasto_categorias for all to authenticated
  using ((select public.puede_editar_gasto_categorias()))
  with check ((select public.puede_editar_gasto_categorias()));
