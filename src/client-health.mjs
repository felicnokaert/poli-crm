// Salud del cliente (05/12, benchmark contra Salesforce/HubSpot/HighRadius; Felipe: «donde somos peores seremos
// mejores»). Un semáforo por cliente (verde / amarillo / rojo) con un puntaje de 0 a 100, el POR QUÉ y el QUÉ HACER
// (llamar, ofrecer, cobrar). Lógica pura: no lee la base ni inventa datos; si un dato falta, ese punto no cuenta.
//
// Qué mira (todo sale de lo que la app ya lee):
//  - Frecuencia: cada cuántos días compra ESTE cliente (mediana de sus compras) contra hace cuánto no compra.
//  - Tendencia: lo comprado en los últimos 12 meses contra los 12 anteriores, en dólares al dólar de cada comprobante
//    (COT suma como venta, las notas de crédito restan).
//  - Ticket: compra promedio de los 12 meses contra los 12 anteriores.
//  - Deuda vencida: lo pendiente de más de 30 días (misma cuenta que Facturación → Saldos, con el corte al 01/01/2026,
//    sin Mercado Libre).
//  - Días que tarda en pagar: mediana de sus comprobantes ya cobrados (misma regla que la proyección de caja).
//  - BCRA: situación y cheques sin pagar, solo si ya está consultado (caché bcra_deudores).
//  - Cobranza: nivel de reclamo y mercadería frenada (si la pantalla los tiene).
//  - Línea de negocio (público objetivo): para sugerir qué ofrecer.
import { buildCustomerBase, clientMatcher } from './customer-base.mjs';
import { clientBalances, toUsd } from './client-balances.mjs';
import { diasDePago, clienteKey } from './caja-proyeccion.mjs';
import { LINES, lineOf } from './metricas.mjs';
import { firstName, recentlyWorked } from './daily-queues.mjs';

export const HEALTH_TONES = { verde: 'Bien', amarillo: 'Atención', rojo: 'En riesgo' };
export const HEALTH_FILTERS = [['', 'Todas'], ['rojo', 'Rojo'], ['amarillo', 'Amarillo'], ['verde', 'Verde'], ['riesgo', 'Grandes que bajan'], ['sin', 'Sin datos']];
export const VENCIDA_DIAS = 30; // plazo de cuenta corriente de casi todas las facturas
const MIN_USD = 50; // menos de US$ 50 vencidos no se cuenta (centavos y redondeos)
const LINE_NAME = Object.fromEntries(LINES.map((line) => [line.id, line.name.split(' (')[0]]));
const digits = (value) => String(value ?? '').replace(/\D/g, '');
const usd = (n) => `US$ ${Math.round(Number(n) || 0).toLocaleString('es-AR')}`;
const pct = (ratio) => `${Math.round(Math.abs(1 - ratio) * 100)} %`;

/** Verde 70+, amarillo 40 a 69, rojo menos de 40. */
export const toneOf = (score) => (score >= 70 ? 'verde' : score >= 40 ? 'amarillo' : 'rojo');

/**
 * info: ficha de buildCustomerBase (o null) · debt: { debeUsd, vencidaUsd, oldestDays } · pago: { dias, n } ·
 * bcra: fila de bcra_deudores · cobranza: { nivel, frenada } · line: id de línea (metricas.mjs LINES).
 * Devuelve null si no hay ni compras ni deuda (no se puede opinar).
 */
export function clientHealth({ info = null, debt = null, pago = null, bcra = null, cobranza = null, line = '' } = {}) {
  const hasSales = Boolean(info?.purchaseCount);
  const hasDebt = Boolean(debt && (debt.debeUsd > MIN_USD || debt.vencidaUsd > MIN_USD));
  if (!hasSales && !hasDebt) return null;
  const reasons = [];
  const add = (points, text, kind) => reasons.push({ points, text, kind });
  const metrics = {};
  let late = false; let drop = false; let ticketDrop = false;

  // 1) Frecuencia propia: ¿se pasó de su ritmo?
  if (hasSales) {
    const freq = Number(info.frequencyDays) || 0;
    const since = info.daysSince;
    metrics.diasSinComprar = since; metrics.frecuencia = freq || null;
    if (freq && since !== null && since !== undefined) {
      if (since > freq * 2.5 && since - freq >= 30) { late = true; add(-30, `Compra cada ~${freq} días y hace ${since} que no compra (muy atrasado).`, 'frecuencia'); }
      else if (since > freq * 1.5 && since - freq >= 15) { late = true; add(-15, `Compra cada ~${freq} días y hace ${since} que no compra.`, 'frecuencia'); }
      else add(0, `Compra a su ritmo (cada ~${freq} días; la última hace ${since}).`, 'frecuencia');
    } else if (info.status === 'inactivo') { late = true; add(-35, `No compra hace más de un año (${since} días).`, 'frecuencia'); }
    else if (info.status === 'dormido') { late = true; add(-15, `Dormido: no compra hace ${since} días.`, 'frecuencia'); }
  }

  // 2) Tendencia 12 meses contra los 12 anteriores (en dólares).
  if (hasSales) {
    const now = Number(info.usd12) || 0; const before = Number(info.usdPrev12) || 0;
    metrics.usd12 = now; metrics.usdPrev12 = before;
    if (before >= 300) {
      const ratio = now / before;
      metrics.tendencia = Math.round((ratio - 1) * 100);
      if (ratio < 0.5) { drop = true; add(-25, `Compró ${pct(ratio)} menos que el año anterior (${usd(now)} contra ${usd(before)}).`, 'tendencia'); }
      else if (ratio < 0.8) { drop = true; add(-12, `Compró ${pct(ratio)} menos que el año anterior (${usd(now)} contra ${usd(before)}).`, 'tendencia'); }
      else if (ratio >= 1.2) add(0, `Compró ${pct(ratio)} más que el año anterior (${usd(now)}).`, 'tendencia');
    } else if (now > 0 && before === 0 && info.count12 && info.countPrev12 === 0) add(0, `Cliente nuevo: ${usd(now)} en los últimos 12 meses.`, 'tendencia');
  }

  // 3) Ticket promedio.
  if (hasSales && info.count12 >= 2 && info.countPrev12 >= 2 && info.ticketPrev12 > 0) {
    const ratio = info.ticket12 / info.ticketPrev12;
    metrics.ticket12 = info.ticket12;
    if (ratio < 0.7) { ticketDrop = true; add(-8, `Compra más chico: ticket promedio ${usd(info.ticket12)} contra ${usd(info.ticketPrev12)}.`, 'ticket'); }
  }

  // 4) Deuda vencida.
  if (debt) {
    metrics.debeUsd = Math.round(debt.debeUsd || 0); metrics.vencidaUsd = Math.round(debt.vencidaUsd || 0);
    if (debt.vencidaUsd > MIN_USD) {
      const days = debt.oldestDays || 0;
      const points = days > 90 ? -30 : days > 60 ? -20 : -10;
      add(points, `Debe ${usd(debt.vencidaUsd)} vencido (lo más viejo, ${days} días).`, 'deuda');
    }
  }

  // 5) Días que tarda en pagar.
  if (pago?.dias) {
    metrics.diasPago = pago.dias;
    if (pago.dias > 60) add(-12, `Tarda ~${pago.dias} días en pagar (de ${pago.n} comprobantes).`, 'pago');
    else if (pago.dias > 45) add(-6, `Tarda ~${pago.dias} días en pagar (de ${pago.n} comprobantes).`, 'pago');
  }

  // 6) BCRA (solo lo ya consultado).
  if (bcra && !bcra.error) {
    const sit = Number(bcra.situacion_max) || 0;
    metrics.bcra = sit || null;
    if (sit >= 3) add(-30, `BCRA: situación ${sit} (con problemas de pago con los bancos).`, 'bcra');
    else if (sit === 2) add(-10, 'BCRA: situación 2 (riesgo bajo, atrasos cortos).', 'bcra');
    if (Number(bcra.cheques_sin_pagar) > 0) add(-15, `BCRA: ${bcra.cheques_sin_pagar} cheque(s) rechazado(s) sin pagar.`, 'bcra');
  }

  // 7) Cobranza.
  if (cobranza) {
    if (cobranza.frenada) add(-15, 'Mercadería frenada por deuda.', 'cobranza');
    else if (cobranza.nivel >= 3) add(-10, `Cobranza: reclamo nivel ${cobranza.nivel}.`, 'cobranza');
    else if (cobranza.nivel === 2) add(-5, 'Cobranza: ya se le reclamó.', 'cobranza');
  }

  const score = Math.max(0, Math.min(100, 100 + reasons.reduce((sum, item) => sum + item.points, 0)));
  const tone = toneOf(score);
  const big = Boolean(info?.big); const recurrent = Boolean(info?.recurrent);
  const actions = [];
  const owes = reasons.some((item) => item.kind === 'deuda' && item.points < 0) || cobranza?.frenada || (cobranza?.nivel || 0) >= 2;
  if (owes) actions.push({ kind: 'cobrar', text: debt?.vencidaUsd > MIN_USD ? `Cobrar los ${usd(debt.vencidaUsd)} vencidos antes de venderle más.` : 'Seguir la cobranza antes de venderle más.' });
  if (late || drop) actions.push({ kind: 'llamar', text: drop && big ? 'Llamarlo: es de los grandes y está comprando menos. Preguntar qué cambió (precio, proveedor, obra).' : late ? 'Llamarlo: se pasó de su frecuencia de compra. Preguntar si necesita reponer.' : 'Llamarlo para saber por qué compra menos.' });
  if (!owes && (tone === 'verde' || ticketDrop)) {
    const lineName = LINE_NAME[line];
    actions.push({ kind: 'ofrecer', text: ticketDrop ? `Ofrecerle volumen o un producto complementario${lineName ? ` de ${lineName}` : ''}: compra más chico que antes.` : lineName ? `Ofrecerle lo nuevo o complementario de ${lineName}.` : 'Ofrecerle algo complementario a lo que ya compra.' });
  }
  // «En riesgo»: los que importan (grandes o recurrentes) y están comprando menos o se pasaron de su ritmo.
  const risk = Boolean((big || recurrent) && (drop || late) && info?.status !== 'inactivo');
  return { score, tone, label: HEALTH_TONES[tone], reasons: reasons.sort((a, b) => a.points - b.points), actions, metrics, line, lineName: LINE_NAME[line] || '', big, recurrent, risk };
}

/** Texto corto para un renglón: «72 · Bien» o «35 · En riesgo». */
export const healthText = (health) => (health ? `${health.score} · ${health.label}` : 'Sin datos');

/** ¿Pasa el filtro de Empresas? filter: '' | 'rojo' | 'amarillo' | 'verde' | 'riesgo' | 'sin'. */
export function matchesHealth(health, filter = '') {
  if (!filter) return true;
  if (filter === 'sin') return !health;
  if (filter === 'riesgo') return Boolean(health?.risk);
  return health?.tone === filter;
}

/** Deuda por fila de clientBalances: lo pendiente, lo vencido (más de 30 días) y lo más viejo, en dólares. Sin ML. */
export function debtOf(balance) {
  let debeUsd = 0; let vencidaUsd = 0; let oldestDays = 0;
  for (const item of balance?.items || []) {
    if (item.credit || !(item.pendiente > 0) || item.ml) continue;
    const value = toUsd(item.pendiente, item.currency, item.tc);
    if (value === null) continue;
    debeUsd += value;
    if (item.days > VENCIDA_DIAS) { vencidaUsd += value; oldestDays = Math.max(oldestDays, item.days); }
  }
  return { debeUsd, vencidaUsd, oldestDays };
}

const clientLine = (client = {}) => lineOf([client.family, client.industry, client.mainProduct, client.product, client.need].filter(Boolean).join(' '));

/**
 * Salud de toda la cartera. Entradas (todo lo que ya leen otras pantallas):
 *  clients: Empresas (ficha de la app, con cuit) · rows: comprobantes de venta (FC/COT/NC, con moneda y tc, cuit/tel)
 *  saldoRows: comprobantes con saldo (loadSaldos) · pagadas: comprobantes cobrados del último año (saldo 0)
 *  cuits: Map «EMPRESA|id» → CUIT · bcraRows: filas de bcra_deudores · cobranza: Map clientId → { nivel, frenada }
 * Devuelve Map clientId → salud (o sin entrada si no hay datos).
 */
export function healthIndex({ clients = [], rows = [], saldoRows = [], pagadas = [], cuits = new Map(), bcraRows = [], cobranza = new Map(), today = '' } = {}) {
  const out = new Map();
  if (!clients.length) return out;
  const { byClient } = buildCustomerBase(rows, clients, { today });
  const match = clientMatcher(clients);
  const idOf = (company, clienteId, cliente) => match({ cuit: cuits.get?.(`${company}|${clienteId}`) || '', cliente });
  const debts = new Map();
  for (const balance of clientBalances(saldoRows, { today }).clients) {
    const id = idOf(balance.company, balance.clienteId, balance.cliente);
    if (!id) continue;
    const part = debtOf(balance);
    const prev = debts.get(id) || { debeUsd: 0, vencidaUsd: 0, oldestDays: 0 };
    debts.set(id, { debeUsd: prev.debeUsd + part.debeUsd, vencidaUsd: prev.vencidaUsd + part.vencidaUsd, oldestDays: Math.max(prev.oldestDays, part.oldestDays) });
  }
  const pagos = new Map();
  if (pagadas.length) {
    const { porCliente } = diasDePago(pagadas);
    const names = new Map(pagadas.map((row) => [clienteKey(row), row]));
    for (const [key, value] of porCliente) {
      const row = names.get(key);
      const id = row ? idOf(row.company, row.cliente_id, row.cliente) : '';
      if (!id) continue;
      const prev = pagos.get(id) || { total: 0, n: 0 };
      pagos.set(id, { total: prev.total + value.dias * value.n, n: prev.n + value.n });
    }
  }
  const bcraBy = new Map(bcraRows.map((row) => [digits(row.cuit), row]));
  for (const client of clients) {
    const pago = pagos.get(client.id);
    const health = clientHealth({
      info: byClient.get(client.id) || null,
      debt: debts.get(client.id) || null,
      pago: pago ? { dias: Math.round(pago.total / pago.n), n: pago.n } : null,
      bcra: bcraBy.get(digits(client.cuit)) || null,
      cobranza: cobranza.get?.(client.id) || null,
      line: clientLine(client),
    });
    if (health) out.set(client.id, health);
  }
  return out;
}

/** Clientes en riesgo (grandes o recurrentes que bajan), peor primero. Para RADAR, Cola del día y la Mesa chica. */
export function riskList(index = new Map(), clients = [], { max = 25 } = {}) {
  const byId = new Map(clients.map((client) => [client.id, client]));
  return [...index.entries()]
    .filter(([id, health]) => health.risk && byId.has(id))
    .map(([id, health]) => ({ client: byId.get(id), health }))
    .sort((a, b) => a.health.score - b.health.score || (b.health.metrics.usdPrev12 || 0) - (a.health.metrics.usdPrev12 || 0))
    .slice(0, max);
}

/** Cola del día → «Clientes en riesgo»: los grandes o recurrentes que bajan, sin los trabajados en 14 días. */
export function riskQueue({ clients = [], index = new Map(), today = '', limit = 10 } = {}) {
  return riskList(index, clients, { max: 1000 })
    .filter(({ client }) => !recentlyWorked(client, 'riesgo', today))
    .slice(0, limit)
    .map(({ client, health }) => ({ client, health, info: health.metrics, reason: `salud ${health.score}/100 · ${health.reasons.filter((r) => r.points < 0).map((r) => r.text.replace(/\.$/, '')).join(' · ')}` }));
}

/** Mensaje para un cliente que baja: pregunta antes de vender, sin precios ni promesas. */
export function riskMessage(client = {}, health = null, sender = '') {
  const who = sender || '[tu nombre]';
  const name = firstName(client) || client.company || 'equipo';
  const product = String(client.mainProduct || '').trim();
  const owes = health?.actions?.some((action) => action.kind === 'cobrar');
  return `Hola ${name}, ¿cómo va? Soy ${who} de Grupo Poliplast. Vi que este año nos vienen pidiendo menos${product ? ` ${product}` : ''} y quería saber cómo están: ¿cambió algo en el trabajo, el precio o la entrega? Si hay algo que podamos mejorar, contame.${owes ? ' De paso, si te queda cómodo, revisemos juntos la cuenta.' : ''}`;
}

/** Resumen del semáforo: cuántos en cada color y en riesgo. */
export function healthCounts(index = new Map()) {
  const counts = { verde: 0, amarillo: 0, rojo: 0, riesgo: 0, total: index.size };
  for (const health of index.values()) { counts[health.tone] += 1; if (health.risk) counts.riesgo += 1; }
  return counts;
}

/**
 * Lista compacta para la Mesa chica (Ventas y Cobranzas). El servidor no tiene la cartera de cada persona: arma los
 * «clientes» con clientes_compras (uno por CUIT o ficha). focus 'ventas' = grandes que bajan; 'cobranzas' = deuda
 * vencida y días de pago.
 */
export const SALUD_KEY = 'salud-clientes';
const TITLES = { ventas: 'Clientes en riesgo: grandes que bajan (Salud del cliente)', cobranzas: 'Clientes en riesgo de cobro (Salud del cliente)' };

function riskLine({ client, health }) {
  const m = health.metrics;
  const bits = [`salud ${health.score} (${health.label})`];
  if (m.tendencia !== undefined) bits.push(`12 m ${usd(m.usd12)} vs ${usd(m.usdPrev12)} (${m.tendencia > 0 ? '+' : ''}${m.tendencia} %)`);
  if (m.frecuencia) bits.push(`compra cada ~${m.frecuencia} d, hace ${m.diasSinComprar} d`);
  if (m.vencidaUsd) bits.push(`vencido ${usd(m.vencidaUsd)}`);
  if (m.diasPago) bits.push(`paga a ~${m.diasPago} d`);
  if (health.metrics.bcra) bits.push(`BCRA situación ${health.metrics.bcra}`);
  if (health.lineName) bits.push(health.lineName);
  return `- ${client.company}: ${bits.join(' · ')}`;
}

/**
 * Foto para la Mesa chica (la calcula el servidor una vez por día; ver lib/metricas.mjs). El servidor no tiene la
 * cartera de cada persona: arma los «clientes» con clientes_compras (uno por CUIT o ficha). Devuelve las líneas
 * compactas de Ventas (grandes que bajan) y de Cobranzas (deuda vencida y días de pago), con métricas.
 */
export function riskSnapshot({ fichas = [], rows = [], saldoRows = [], pagadas = [], bcraRows = [], today = '', max = 10 } = {}) {
  const clients = []; const seen = new Set(); const cuits = new Map();
  for (const row of fichas) {
    const cuit = digits(row.cuit);
    if (row.cuit) cuits.set(`${row.company}|${row.cliente_id}`, row.cuit);
    const key = cuit.length === 11 ? `cuit:${cuit}` : `ficha:${row.company}:${row.cliente_id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    clients.push({ id: key, company: row.razon_social || 'Sin nombre', cuit: row.cuit || '' });
  }
  // Los comprobantes no traen el CUIT: se toma de la ficha (así se empareja aunque el nombre difiera).
  const withCuit = rows.map((row) => (row.cuit ? row : { ...row, cuit: cuits.get(`${row.company}|${row.cliente_id}`) || '' }));
  const index = healthIndex({ clients, rows: withCuit, saldoRows, pagadas, cuits, bcraRows, today });
  const byId = new Map(clients.map((client) => [client.id, client]));
  const cobro = [...index.entries()]
    .filter(([, h]) => h.metrics.vencidaUsd > MIN_USD || h.metrics.diasPago > 45 || (h.metrics.bcra || 0) >= 3)
    .sort((a, b) => (b[1].metrics.vencidaUsd || 0) - (a[1].metrics.vencidaUsd || 0) || a[1].score - b[1].score)
    .map(([id, health]) => ({ client: byId.get(id), health }));
  return {
    today,
    counts: healthCounts(index),
    ventas: riskList(index, clients, { max }).map(riskLine),
    cobranzas: cobro.slice(0, max).map(riskLine),
  };
}

/** Texto de la sección para la Mesa chica a partir de la foto. focus 'ventas' | 'cobranzas'. */
export function riskSectionText(snapshot, focus = 'ventas') {
  const title = TITLES[focus] || TITLES.ventas;
  if (!snapshot?.counts) return `## ${title}\n(todavía no hay foto: se calcula una vez por día con las métricas)`;
  const c = snapshot.counts;
  const lines = snapshot[focus] || [];
  return `## ${title}\nFoto del ${snapshot.today || 's/d'}. Cartera con datos: ${c.total} · verde ${c.verde} · amarillo ${c.amarillo} · rojo ${c.rojo} · grandes que bajan ${c.riesgo}.\n${lines.length ? lines.join('\n') : 'Ninguno.'}`;
}

/** Atajo (pruebas): foto + texto en un paso. */
export function riskSection({ focus = 'ventas', ...input } = {}) {
  return riskSectionText(riskSnapshot(input), focus);
}
