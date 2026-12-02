-- 02/12 (testeo por perfil): 59 de 67 despachos de los últimos 45 días quedaron SIN operario: los marcaron cuentas con
-- nombre (Diego, Felipe) desde Entregas, y la base solo tomaba el operario de la cuenta compartida de Expedición
-- (header x-operador). Ahora la pantalla pide «¿Quién lo despachó?» y lo manda en datos.despacho_operador: este
-- disparador lo copia a la columna operador del evento, SOLO si es un nombre de la lista (entregas_config.operadores)
-- y el evento no trae ya uno. El depósito del evento, si falta, es el de salida del pedido. No toca datos viejos.
create or replace function public.entregas_evento_operador_despacho()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_ops text[];
  v_op text := trim(coalesce(new.datos ->> 'despacho_operador', ''));
begin
  if new.tipo = 'estado' and new.a_estado = 'despachado' then
    if new.operador is null and v_op <> '' then
      select operadores into v_ops from public.entregas_config where id = 1;
      if v_op = any(coalesce(v_ops, '{}')) then new.operador := v_op; end if;
    end if;
    if new.deposito is null then
      select nullif(trim(deposito_salida), '') into new.deposito from public.entregas_pedidos where id = new.pedido_id;
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.entregas_evento_operador_despacho() from public, anon, authenticated;

drop trigger if exists entregas_evento_operador_despacho on public.entregas_eventos;
create trigger entregas_evento_operador_despacho
  before insert on public.entregas_eventos
  for each row execute function public.entregas_evento_operador_despacho();
