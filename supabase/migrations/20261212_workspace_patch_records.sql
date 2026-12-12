-- 12/12 (velocidad): guardar SOLO los registros que cambiaron de las listas grandes del espacio de trabajo.
-- Con workspace_patch (6/12) ya viajaban solo las claves de primer nivel que cambiaron, pero cambiar UN cliente
-- mandaba la lista `clients` entera (1,8 MB en el espacio de Felipe). En los registros del 11/12 esos guardados
-- tardaban de 1 a 35 segundos y, mientras tanto, la base quedaba ocupada y el resto de las pantallas esperaba.
-- Esta función recibe, además de p_changes/p_removed (igual que workspace_patch), p_records:
--   { "clients": { "set": [registros nuevos o cambiados], "del": [ids que ya no están], "order": [ids] (opcional) } }
-- y arma cada lista en la base:
--   * sin "order": cada registro existente se reemplaza por su versión de "set" (mismo id), se sacan los de "del"
--     y los de "set" que no estaban se agregan al final.
--   * con "order": la lista queda exactamente en ese orden de ids, tomando cada uno de "set" o de lo guardado.
-- Mismo control optimista (updated_at = p_expected) y misma seguridad que workspace_patch (SECURITY INVOKER: manda
-- la RLS de workspace_states, y además p_key tiene que ser el propio usuario). Si una clave de p_records no es una
-- lista en lo guardado, da error y el navegador guarda entero, como siempre (src/online.js, src/workspace-save.mjs).

create or replace function public.workspace_records_apply(p_list jsonb, p_patch jsonb)
returns jsonb
language sql
immutable
set search_path = public
as $$
  with ex as (
    select e.elem, e.ord, e.elem ->> 'id' as id
    from jsonb_array_elements(p_list) with ordinality as e(elem, ord)
  ),
  st as (
    select s.rec, s.rec ->> 'id' as id, s.ord
    from jsonb_array_elements(coalesce(p_patch -> 'set', '[]'::jsonb)) with ordinality as s(rec, ord)
  ),
  dl as (
    select d.id from jsonb_array_elements_text(coalesce(p_patch -> 'del', '[]'::jsonb)) as d(id)
  )
  select case
    when jsonb_typeof(p_patch -> 'order') = 'array' then (
      select coalesce(jsonb_agg(coalesce(st.rec, ex.elem) order by o.ord), '[]'::jsonb)
      from jsonb_array_elements_text(p_patch -> 'order') with ordinality as o(id, ord)
      left join st on st.id = o.id
      left join ex on ex.id = o.id
      where coalesce(st.rec, ex.elem) is not null
    )
    else (
      select coalesce(jsonb_agg(coalesce(st.rec, ex.elem) order by ex.ord), '[]'::jsonb)
      from ex left join st on st.id = ex.id
      where ex.id is null or ex.id not in (select id from dl)
    ) || (
      select coalesce(jsonb_agg(st.rec order by st.ord), '[]'::jsonb)
      from st
      where st.id is not null and st.id not in (select id from ex where id is not null)
    )
  end
$$;
revoke all on function public.workspace_records_apply(jsonb, jsonb) from public, anon;
grant execute on function public.workspace_records_apply(jsonb, jsonb) to authenticated;

create or replace function public.workspace_patch_records(
  p_key text,
  p_changes jsonb,
  p_removed text[],
  p_records jsonb,
  p_expected timestamptz
) returns timestamptz
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_data jsonb;
  v_key text;
  v_new timestamptz;
begin
  if p_key is null or p_key is distinct from (select auth.uid())::text then
    raise exception 'workspace_patch_records: solo se puede guardar el espacio propio' using errcode = '42501';
  end if;
  if p_expected is null then
    return null;
  end if;
  if p_changes is not null and jsonb_typeof(p_changes) <> 'object' then
    raise exception 'workspace_patch_records: p_changes tiene que ser un objeto' using errcode = '22023';
  end if;
  if p_records is not null and jsonb_typeof(p_records) <> 'object' then
    raise exception 'workspace_patch_records: p_records tiene que ser un objeto' using errcode = '22023';
  end if;

  select data into v_data
    from public.workspace_states
   where workspace_key = p_key and updated_at = p_expected
   for update;
  if not found then
    return null; -- conflicto: el navegador lee, une y reintenta
  end if;

  for v_key in select jsonb_object_keys(coalesce(p_records, '{}'::jsonb)) loop
    if jsonb_typeof(v_data -> v_key) is distinct from 'array' then
      raise exception 'workspace_patch_records: % no es una lista en lo guardado', v_key using errcode = '22023';
    end if;
    v_data := jsonb_set(v_data, array[v_key], public.workspace_records_apply(v_data -> v_key, p_records -> v_key));
  end loop;

  update public.workspace_states
     set data = (v_data - coalesce(p_removed, '{}'::text[])) || coalesce(p_changes, '{}'::jsonb),
         updated_at = now(),
         updated_by = (select auth.uid()),
         updated_by_email = coalesce((select auth.jwt()) ->> 'email', updated_by_email)
   where workspace_key = p_key
     and updated_at = p_expected
  returning updated_at into v_new;

  return v_new;
end;
$$;

revoke all on function public.workspace_patch_records(text, jsonb, text[], jsonb, timestamptz) from public, anon;
grant execute on function public.workspace_patch_records(text, jsonb, text[], jsonb, timestamptz) to authenticated;
