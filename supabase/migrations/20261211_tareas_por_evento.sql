-- 11/12: tareas automáticas por evento (lib/tareas-evento.mjs). Cierra una tarea creada por la app cuando el evento ya pasó
-- (presupuesto respondido, factura de compra cargada, remito de MAS TIN armado). Marca done y autoClosed; no borra nada.
-- Devuelve true si la cerró. Solo service_role.
create or replace function public.close_workspace_task(p_workspace_key text, p_external_id text)
returns boolean
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_rows integer;
begin
  update public.workspace_states
     set data = jsonb_set(
           data,
           '{tasks}',
           (select coalesce(jsonb_agg(case
                     when t ->> 'externalId' = p_external_id and coalesce((t ->> 'done')::boolean, false) = false
                       then t || jsonb_build_object('done', true, 'autoClosed', true, 'completedAt', to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'updatedAt', to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'))
                     else t end), '[]'::jsonb)
              from jsonb_array_elements(coalesce(data -> 'tasks', '[]'::jsonb)) t),
           true
         ),
         updated_at = now()
   where workspace_key = p_workspace_key
     and exists (
       select 1 from jsonb_array_elements(coalesce(data -> 'tasks', '[]'::jsonb)) t
        where t ->> 'externalId' = p_external_id and coalesce((t ->> 'done')::boolean, false) = false
     );
  get diagnostics v_rows = row_count;
  return v_rows > 0;
end;
$$;

revoke all on function public.close_workspace_task(text, text) from public, anon, authenticated;
grant execute on function public.close_workspace_task(text, text) to service_role;
