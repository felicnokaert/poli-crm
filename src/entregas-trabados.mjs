// Pedidos trabados en Entregas (5/12, testeo de Felipe): «Impreso hace más de 3 días hábiles» (no salió del depósito)
// y «Despachado hace más de 5 días hábiles sin pasar a Entregado». Arma una alerta por pedido para crm_alerts (la ve
// el panel «Qué atender hoy» y la campanita de Diego, expedición y administradores). Solo avisa: no cambia el pedido.
// Días hábiles = lunes a viernes sin feriados (PLAN_HOLIDAYS es el respaldo del calendario; mismo criterio que Entregas,
// entregas/src/lib/trabados.ts).
import { PLAN_HOLIDAYS } from './plan-calendar.mjs';

export const LIMITE_IMPRESO = 3;
export const LIMITE_DESPACHADO = 5;

const DAY = 86400000;
// Día argentino (UTC-3) de un instante.
const arDay = (ms) => new Date(ms - 3 * 3600000).toISOString().slice(0, 10);

/** Días hábiles completos entre dos días 'AAAA-MM-DD' (no cuenta el de inicio; cuenta el final si es hábil). */
export function diasHabiles(desde, hasta, feriados = PLAN_HOLIDAYS) {
  if (!desde || !hasta || hasta <= desde) return 0;
  const cerrados = new Set(feriados);
  let dias = 0;
  let cursor = Date.parse(`${desde}T12:00:00Z`);
  const fin = Date.parse(`${hasta}T12:00:00Z`);
  while (cursor < fin) {
    cursor += DAY;
    const dia = new Date(cursor);
    const semana = dia.getUTCDay();
    if (semana !== 0 && semana !== 6 && !cerrados.has(dia.toISOString().slice(0, 10))) dias += 1;
  }
  return dias;
}

/** Lista de pedidos trabados. pedidos = filas de entregas_pedidos (id, codigo, cliente, estado, estado_desde, fecha_despacho, deposito_salida). */
export function pedidosTrabados(pedidos = [], now = Date.now(), feriados = PLAN_HOLIDAYS) {
  const hoy = arDay(now);
  const out = [];
  for (const p of pedidos) {
    if (!p?.id) continue;
    if (p.estado === 'impreso') {
      const desde = Date.parse(p.estado_desde || '');
      if (!desde) continue;
      const dias = diasHabiles(arDay(desde), hoy, feriados);
      if (dias > LIMITE_IMPRESO) out.push({ ...p, tipo: 'impreso', dias });
    } else if (p.estado === 'despachado') {
      const desde = /^\d{4}-\d{2}-\d{2}/.test(p.fecha_despacho || '') ? String(p.fecha_despacho).slice(0, 10) : (Date.parse(p.estado_desde || '') ? arDay(Date.parse(p.estado_desde)) : '');
      if (!desde) continue;
      const dias = diasHabiles(desde, hoy, feriados);
      if (dias > LIMITE_DESPACHADO) out.push({ ...p, tipo: 'despachado', dias });
    }
  }
  return out.sort((a, b) => b.dias - a.dias);
}

const nombre = (p) => `${p.codigo ? `#${p.codigo} ` : ''}${p.cliente || 'Pedido'}`;

/** Alertas para crm_alerts: una por pedido (entity_id = id del pedido), con link al pedido en Entregas. */
export function entregasTrabadosAlerts(pedidos = [], now = Date.now(), feriados = PLAN_HOLIDAYS) {
  return pedidosTrabados(pedidos, now, feriados).map((p) => p.tipo === 'impreso'
    ? {
      type: 'entregas-impreso', entity_id: String(p.id), source: 'entregas', severity: p.dias > LIMITE_IMPRESO * 2 ? 'alta' : 'media',
      title: `Entregas ${nombre(p)}: impreso hace ${p.dias} días hábiles y no salió`,
      detail: `${p.deposito_salida ? `${p.deposito_salida} · ` : ''}Despachalo, o frenalo e indicá por qué.`,
      link: { view: 'entregas', codigo: p.codigo ?? null },
    }
    : {
      type: 'entregas-despachado', entity_id: String(p.id), source: 'entregas', severity: p.dias > LIMITE_DESPACHADO * 2 ? 'alta' : 'media',
      title: `Entregas ${nombre(p)}: despachado hace ${p.dias} días hábiles y sigue sin entregar`,
      detail: 'Confirmá con el expreso o el cliente si llegó y pasalo a Entregado (o cargá la incidencia).',
      link: { view: 'entregas', codigo: p.codigo ?? null },
    });
}
