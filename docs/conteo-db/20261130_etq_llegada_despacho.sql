-- 30/11 (respuestas de Diego): hora de LLEGADA de cada etiqueta (date_created del envío en Mercado Libre) guardada en la base,
-- para el «Histórico» de cortes y el archivo de seguimiento; y horarios de colecta/Flex editables (etq_config.despacho).
alter table public.etq_escaneos add column if not exists llegada timestamptz;

-- Cualquiera de la app puede completar la llegada de un escaneo que todavía no la tiene (nunca pisa una ya guardada).
create or replace function public.etq_guardar_llegadas(p_items jsonb)
returns integer language plpgsql security definer set search_path to 'public' as $$
declare n integer;
begin
  with x as (
    select (i->>'envio') envio, (i->>'llegada')::timestamptz llegada
    from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) i
    where coalesce(i->>'envio', '') <> '' and (i->>'llegada') ~ '^\d{4}-\d{2}-\d{2}T'
    limit 300
  )
  update public.etq_escaneos e set llegada = x.llegada from x
  where e.envio = x.envio and e.llegada is null and x.llegada between now() - interval '60 days' and now() + interval '1 hour';
  get diagnostics n = row_count;
  return n;
end $$;
grant execute on function public.etq_guardar_llegadas(jsonb) to anon, authenticated;

-- Horarios de despacho editables por un administrador (además de cortes y calendario).
create or replace function public.etq_guardar_config(p_nombre text, p_pin text, p_key text, p_value jsonb)
 returns boolean language plpgsql security definer set search_path to 'public', 'extensions' as $function$
begin
  if p_key not in ('cortes','calendario','despacho') then return false; end if;
  if not public._dosif_admin_ok(p_nombre, p_pin) then return false; end if;
  insert into etq_config(key, value, updated_at) values (p_key, p_value, now())
  on conflict (key) do update set value = excluded.value, updated_at = now();
  return true;
end $function$;

insert into public.etq_config(key, value, updated_at) values ('despacho', '{"colecta":13,"flex":14}'::jsonb, now())
on conflict (key) do nothing;
