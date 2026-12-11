-- 11/12 (Felipe): turnos de Imperpur desde Mostrador. ESCRITA SIN APLICAR: la aplica Felipe con su OK.
-- Un turno ES un trabajo de Producción (produccion_ordenes): Ezequiel (Mostrador) lo carga y corre sus fechas, y
-- Producción lo arranca y marca las etapas. Hoy esas tablas solo las ven Producción (is_poliplast_produccion: admins,
-- Gerencia o «produccion» tildado). Esta migración suma a quien puede usar Mostrador (puede_usar_mostrador:
-- administradores o «sales.mostrador» tildado), sin DELETE (cancelar = estado), igual que Producción.
-- Sin aplicarla, la pestaña «Turnos» de Mostrador avisa que falta habilitarla y no muestra nada.

create or replace function public.puede_ver_turnos()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_poliplast_produccion() or public.puede_usar_mostrador();
$$;

revoke all on function public.puede_ver_turnos() from public;
grant execute on function public.puede_ver_turnos() to authenticated;

-- produccion_ordenes: leer, cargar y cambiar (fechas del turno; las etapas las mueve Producción desde su tablero).
drop policy if exists produccion_ordenes_lee on public.produccion_ordenes;
create policy produccion_ordenes_lee on public.produccion_ordenes
  for select to authenticated using ((select public.puede_ver_turnos()));

drop policy if exists produccion_ordenes_carga on public.produccion_ordenes;
create policy produccion_ordenes_carga on public.produccion_ordenes
  for insert to authenticated with check ((select public.puede_ver_turnos()));

drop policy if exists produccion_ordenes_cambia on public.produccion_ordenes;
create policy produccion_ordenes_cambia on public.produccion_ordenes
  for update to authenticated using ((select public.puede_ver_turnos())) with check ((select public.puede_ver_turnos()));

-- produccion_eventos: el historial (alta del turno y cambios de fecha quedan anotados).
drop policy if exists produccion_eventos_lee on public.produccion_eventos;
create policy produccion_eventos_lee on public.produccion_eventos
  for select to authenticated using ((select public.puede_ver_turnos()));

drop policy if exists produccion_eventos_carga on public.produccion_eventos;
create policy produccion_eventos_carga on public.produccion_eventos
  for insert to authenticated with check ((select public.puede_ver_turnos()));
