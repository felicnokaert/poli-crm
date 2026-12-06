-- Guardado del espacio de trabajo por partes (06/12/2026).
-- Antes cada cambio subia workspace_states.data ENTERO (el de Felipe: ~3,7 MB crudo, ~1 MB comprimido) y hubo
-- PATCH con 500 por tiempo agotado. Esta funcion recibe solo las claves de primer nivel que cambiaron
-- (p_changes) y las que se borraron (p_removed) y las aplica sobre lo guardado:
--   data = (data - p_removed) || p_changes
-- solo si updated_at sigue siendo p_expected (control optimista, igual que el guardado completo).
-- Devuelve el updated_at nuevo, o NULL si no actualizo nada (conflicto o fila inexistente): el navegador
-- entonces lee lo de afuera, une con mergeWorkspaceState y reintenta, como siempre.
--
-- SECURITY INVOKER: corre con los permisos de quien llama, asi que la politica de la tabla
-- («Cada usuario accede a su propio workspace»: workspace_key = auth.uid() y is_poliplast_crm_user())
-- sigue mandando. Ademas se exige p_key = auth.uid() de forma explicita. La RLS de la tabla no cambia.
-- Se puede correr dos veces (create or replace).

create or replace function public.workspace_patch(
  p_key text,
  p_changes jsonb,
  p_removed text[],
  p_expected timestamptz
) returns timestamptz
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_new timestamptz;
begin
  if p_key is null or p_key is distinct from (select auth.uid())::text then
    raise exception 'workspace_patch: solo se puede guardar el espacio propio' using errcode = '42501';
  end if;
  -- Un parche sin version conocida seria sobre una base desconocida: el navegador hace el alta completa.
  if p_expected is null then
    return null;
  end if;
  if p_changes is not null and jsonb_typeof(p_changes) <> 'object' then
    raise exception 'workspace_patch: p_changes tiene que ser un objeto' using errcode = '22023';
  end if;

  update public.workspace_states
     set data = (data - coalesce(p_removed, '{}'::text[])) || coalesce(p_changes, '{}'::jsonb),
         updated_at = now(),
         updated_by = (select auth.uid()),
         updated_by_email = coalesce((select auth.jwt()) ->> 'email', updated_by_email)
   where workspace_key = p_key
     and updated_at = p_expected
  returning updated_at into v_new;

  return v_new;
end;
$$;

revoke all on function public.workspace_patch(text, jsonb, text[], timestamptz) from public, anon;
grant execute on function public.workspace_patch(text, jsonb, text[], timestamptz) to authenticated;
