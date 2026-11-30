-- 30/11 (Felipe): en Dosificado, «Eliminar esta línea» y «Eliminar toda la planilla» solo para administradores o jefe de
-- depósito, frenado también en el servidor. Base de conteo (coldwrbfxpdfutbekysr). APLICAR SOLO CON OK DE FELIPE.
-- La app (src/logistica/Dosificado.jsx) ya usa dosif_borrar si existe y, si no, borra como antes: se puede aplicar en cualquier momento.

-- 1) Borrado de administrador: verifica la sesión (la misma que usan los cortes de Etiquetas: _dosif_admin_ok).
create or replace function public.dosif_borrar(p_nombre text, p_pin text, p_tipo text, p_id uuid)
returns boolean language plpgsql security definer set search_path to 'public', 'extensions' as $$
begin
  if p_tipo not in ('linea', 'planilla') then return false; end if;
  if not public._dosif_admin_ok(p_nombre, p_pin) then return false; end if;
  if p_tipo = 'linea' then
    delete from dosif_lineas where id = p_id;
  else
    delete from dosif_lineas where planilla_id = p_id;
    delete from dosif_planillas where id = p_id;
  end if;
  return found;
end $$;
revoke all on function public.dosif_borrar(text, text, text, uuid) from public;
grant execute on function public.dosif_borrar(text, text, text, uuid) to anon;

-- 2) Sin sesión de administrador: el operario solo puede quitar una línea que acaba de cargar (Cargar → ✕, últimas 2 horas);
--    las planillas ya no se pueden borrar directo.
drop policy if exists dosif_lineas_delete on public.dosif_lineas;
create policy dosif_lineas_delete on public.dosif_lineas for delete to anon using (created_at > now() - interval '2 hours');
drop policy if exists dosif_planillas_delete on public.dosif_planillas;
