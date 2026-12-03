-- 03/12 (Felipe): el vendedor puede marcar impreso (y deshacerlo) SOLO en sus pedidos
-- (mostrador de Resinplast en Mar del Plata: imprime y entrega él mismo).
-- Misma regla que entregas/src/lib/estados.ts (REGLAS). El resto no cambia.
create or replace function public.entregas_transicion_ok(p_de text, p_a text, p_rol text, p_es_dueno boolean)
returns boolean
language sql
immutable
set search_path to 'public'
as $function$
  select case
    when p_de = p_a then false
    when p_rol = 'admin' then true
    when p_a = 'impreso' and p_de = 'cargado' then p_rol = 'expedicion' or (p_rol = 'vendedor' and p_es_dueno)
    when p_a = 'cargado' and p_de = 'impreso' then p_rol = 'expedicion' or (p_rol = 'vendedor' and p_es_dueno)
    when p_a = 'bloqueado' and p_de in ('cargado', 'impreso') then p_rol in ('expedicion', 'vendedor')
    when p_a = 'cargado' and p_de = 'bloqueado' then p_rol in ('expedicion', 'vendedor')
    when p_a = 'impreso' and p_de = 'bloqueado' then p_rol = 'expedicion'
    when p_a = 'despachado' and p_de in ('cargado', 'impreso', 'bloqueado', 'incidencia') then p_rol in ('expedicion', 'vendedor')
    when p_a = 'entregado' and p_de in ('despachado', 'incidencia') then p_rol in ('expedicion', 'vendedor')
    when p_a = 'incidencia' and p_de = 'despachado' then p_rol in ('expedicion', 'vendedor')
    when p_a = 'cancelado' and p_de in ('cargado', 'impreso', 'bloqueado', 'incidencia') then p_rol = 'vendedor' and p_es_dueno
    else false
  end;
$function$;
