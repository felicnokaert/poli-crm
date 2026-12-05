-- 05/12 Bloqueo de despacho por facturas de más de 30 días (Felipe, «lunes cobranzas»: «la factura se abona entre 15 y
-- 30 días; si no, la mercadería no sale salvo autorización del comercial, gerencia o David»). ESCRITA SIN APLICAR: la
-- aplica el orquestador con OK de Felipe. Va DESPUÉS de 20261204_cobranza_gestiones.sql (usa su tabla).
--
-- La vista cobranza_frenos (Entregas → Cargar remito, Mostrador y presupuestos) hoy lista solo los clientes cuyo último
-- reclamo fue nivel 4. Se le suman los clientes con facturas de más de 30 días sin pagar, que el servidor calcula con la
-- MISMA cuenta de saldos de la app (clientBalances: corte al 01/01/2026, notas de crédito aplicadas, sin Mercado Libre) y
-- guarda en crm_system_status key «cobranza-vencidos» (lib/cobranza-vencidos.mjs, con las alertas de cada hora).
-- Salen de la lista los que tienen prórroga o salida autorizada vigente (cobranza_gestiones, queda anotado quién).
-- Columnas nuevas al final: motivo ('reclamo' | 'vencida') y dias (días de la factura más vieja). SOLO AVISA: no bloquea.
-- security_invoker + is_poliplast_oficina(): Expedición no ve deudas. No borra ni crea tablas. Se puede correr dos veces.

create or replace view public.cobranza_frenos with (security_invoker = true) as
with ultimo as (
  select distinct on (company, cliente_id) *
  from public.cobranza_gestiones
  where tipo = 'reclamo'
  order by company, cliente_id, created_at desc
), hoy as (select (now() at time zone 'America/Argentina/Buenos_Aires')::date as d),
reclamos as (
  select u.company, u.cliente_id, u.cliente, u.cuit, u.created_at as frenado_at, u.created_by_name as frenado_por, u.comprobantes,
    'reclamo'::text as motivo, null::integer as dias
  from ultimo u, hoy
  where u.nivel = 4
    and coalesce(u.respuesta_tipo, '') <> 'pago'
    and u.created_at > now() - interval '30 days'
    and not exists (
      select 1 from public.cobranza_gestiones g
      where g.company = u.company and g.cliente_id = u.cliente_id
        and g.tipo in ('prorroga', 'autoriza_salida') and g.hasta >= hoy.d
    )
), foto as (
  select s.detail
  from public.crm_system_status s
  where s.key = 'cobranza-vencidos' and (select public.is_poliplast_oficina())
), vencidas as (
  select v->>'company' as company, v->>'cliente_id' as cliente_id, coalesce(v->>'cliente', '') as cliente,
    nullif(v->>'cuit', '') as cuit, (f.detail->>'at')::timestamptz as frenado_at, null::text as frenado_por,
    coalesce(v->'comprobantes', '[]'::jsonb) as comprobantes, 'vencida'::text as motivo,
    case when (v->>'dias') ~ '^[0-9]+$' then (v->>'dias')::integer end as dias
  from foto f, jsonb_array_elements(coalesce(f.detail->'clientes', '[]'::jsonb)) v
)
select r.company, r.cliente_id, r.cliente, r.cuit, r.frenado_at, r.frenado_por, r.comprobantes, r.motivo, r.dias
from reclamos r
union all
select v.company, v.cliente_id, v.cliente, v.cuit, v.frenado_at, v.frenado_por, v.comprobantes, v.motivo, v.dias
from vencidas v, hoy
where v.company is not null and v.cliente_id is not null
  and not exists (select 1 from reclamos r where r.company = v.company and r.cliente_id = v.cliente_id)
  and not exists (
    select 1 from public.cobranza_gestiones g
    where g.company = v.company and g.cliente_id = v.cliente_id
      and g.tipo in ('prorroga', 'autoriza_salida') and g.hasta >= hoy.d
  );

grant select on public.cobranza_frenos to authenticated;
