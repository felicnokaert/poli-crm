// Ventas → Embudo (7/12, Felipe: «un embudo de oportunidades como Pipedrive o HubSpot, pero automático»).
// Lógica pura, sin red. Cada presupuesto del cotizador (sales_quotes) y cada «Coticé hoy» de la ficha es una OPORTUNIDAD:
// monto en dólares sin IVA, comercial, cliente (CUIT), etapa, probabilidad por etapa, cierre esperado y motivo de pérdida.
//
// Reglas (todo automático; lo que una persona marca a mano solo existe si se aplicó la migración 20261207_oportunidades):
// - GANADA sola: dentro de los 60 días del presupuesto aparecen ventas de Contabilium (FC* o COT: la COT es venta) del
//   mismo CUIT (si el presupuesto no tiene CUIT, del mismo nombre) que suman al menos el 70 % del monto. Cada comprobante
//   cuenta para un solo presupuesto (misma idea que «Presupuestos que terminan en venta», quote-conversion.mjs).
// - Sin movimiento hace más de 60 días → se SUGIERE perdida (una persona la confirma con el motivo). Nunca se cierra sola.
// - Sin marca a mano, la etapa sale del estado del presupuesto: borrador/enviado → Presupuestado, aceptado → Negociación,
//   facturado → Ganada, no aceptado → Perdida.
import { compNetUsd } from './gerencia-vendedores.mjs';
import { quoteNameKey } from './quote-conversion.mjs';

export const WIN_WINDOW_DAYS = 60;
export const WIN_SHARE = 0.7;
export const STALE_DAYS = 60;
export const DEFAULT_CLOSE_DAYS = 30;

export const STAGES = [
  { id: 'presupuestado', label: 'Presupuestado', prob: 10, open: true },
  { id: 'conversacion', label: 'En conversación', prob: 30, open: true },
  { id: 'negociacion', label: 'Negociación', prob: 60, open: true },
  { id: 'ganada', label: 'Ganada', prob: 100, open: false },
  { id: 'perdida', label: 'Perdida', prob: 0, open: false },
];
export const STAGE_IDS = STAGES.map((stage) => stage.id);
export const OPEN_STAGES = STAGES.filter((stage) => stage.open).map((stage) => stage.id);
export const DEFAULT_PROBABILITIES = Object.fromEntries(STAGES.map((stage) => [stage.id, stage.prob]));
export const stageLabel = (id) => STAGES.find((stage) => stage.id === id)?.label || id;

export const LOSS_REASONS = [['precio', 'Precio'], ['plazo', 'Plazo'], ['proveedor', 'Ya tiene proveedor'], ['no-respondio', 'No respondió'], ['otro', 'Otro']];
export const NO_REASON = 'sin-motivo';
export const lossLabel = (id) => (id === NO_REASON ? 'Sin motivo cargado' : LOSS_REASONS.find(([key]) => key === id)?.[1] || 'Otro');

const DAY = 86400000;
const day = (value) => String(value || '').slice(0, 10);
const daysBetween = (from, to) => Math.round((Date.parse(to) - Date.parse(from)) / DAY);
const addDays = (iso, days) => new Date(Date.parse(`${iso}T12:00:00Z`) + days * DAY).toISOString().slice(0, 10);
const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const digits = (value) => String(value ?? '').replace(/\D/g, '');
const SALE = /^(FC[A-Z]?|COT)$/i;

/** Probabilidades: las de fábrica con lo que se haya cambiado (0 a 100; lo que no es número se ignora). */
export function probabilitiesWith(custom = {}) {
  const out = { ...DEFAULT_PROBABILITIES };
  for (const id of OPEN_STAGES) {
    const value = Number(custom?.[id]);
    if (custom?.[id] !== '' && custom?.[id] != null && Number.isFinite(value)) out[id] = Math.min(100, Math.max(0, Math.round(value)));
  }
  return out;
}

/**
 * Monto en dólares SIN IVA de un presupuesto: cada renglón activo es precio final (con IVA) × cantidad; se le saca el IVA
 * de ese renglón; si está en pesos, se pasa al dólar guardado en el presupuesto; al final, descuento y recargo de la forma
 * de pago. missing = algún renglón en pesos sin dólar (no se suma: se avisa).
 */
export function quoteAmountUsd(quote = {}, items = []) {
  let net = 0; let missing = false;
  for (const item of items) {
    if (item.active === false) continue;
    const gross = (Number(item.unit_amount) || 0) * (Number(item.quantity) || 0);
    const vat = Number.isFinite(Number(item.vat_rate)) && item.vat_rate !== null && item.vat_rate !== '' ? Number(item.vat_rate) : 0.21;
    const lineNet = gross / (1 + vat);
    if (String(item.currency || 'USD').toUpperCase() === 'ARS') {
      const rate = Number(quote.exchange_rate) || 0;
      if (rate > 0) net += lineNet / rate; else missing = true;
    } else net += lineNet;
  }
  const factor = 1 - (Number(quote.discount_percent) || 0) / 100 + (Number(quote.surcharge_percent) || 0) / 100;
  return { usd: round2(net * factor), missing };
}

/** Presupuestos guardados (+ renglones + equipo) → oportunidades base. users: [{ user_id, email, full_name }]. */
export function opportunitiesFromQuotes(quotes = [], items = [], users = []) {
  const byQuote = new Map();
  for (const item of items) byQuote.set(item.quote_id, [...(byQuote.get(item.quote_id) || []), item]);
  const byUser = new Map(users.filter((user) => user?.user_id).map((user) => [String(user.user_id), user]));
  return quotes.map((quote) => {
    const amount = quoteAmountUsd(quote, byQuote.get(quote.id) || []);
    const user = byUser.get(String(quote.owner_id)) || null;
    return {
      id: String(quote.id), source: 'presupuesto', number: quote.quote_number || '',
      client: quote.client_name || '', cuit: digits(quote.client_cuit),
      date: day(quote.issued_at || quote.created_at), updatedAt: day(quote.updated_at || quote.created_at),
      status: quote.status || 'borrador', ownerId: quote.owner_id ? String(quote.owner_id) : '',
      ownerEmail: String(user?.email || '').toLowerCase(), ownerName: user?.full_name || user?.email || '',
      amountUsd: amount.usd, amountMissing: amount.missing, validDays: Number(quote.valid_days) || 0,
    };
  });
}

/** «Coticé hoy» de la ficha (client.lastQuotedAt) sin presupuesto guardado del mismo cliente ±3 días: oportunidad sin monto. */
export function opportunitiesFromCotice(clients = [], opportunities = [], { ownerEmail = '', ownerName = '' } = {}) {
  const near = new Map();
  for (const opp of opportunities) for (const key of matchKeys(opp)) near.set(key, [...(near.get(key) || []), opp.date]);
  const out = [];
  for (const client of clients) {
    const date = day(client?.lastQuotedAt);
    if (!date || client.deleted) continue;
    const opp = {
      id: `cotice:${client.id}`, source: 'cotice', number: '', client: client.company || client.legalName || '', cuit: digits(client.cuit),
      date, updatedAt: date, status: '', ownerId: '', ownerEmail: String(ownerEmail || '').toLowerCase(), ownerName,
      amountUsd: 0, amountMissing: false, validDays: 0, clientId: client.id,
    };
    if (!matchKeys(opp).some((key) => (near.get(key) || []).some((other) => Math.abs(daysBetween(other, date)) <= 3))) out.push(opp);
  }
  return out;
}

/** Claves para emparejar con ventas: CUIT si tiene (y solo CUIT, para no cruzar homónimos); si no, el nombre. */
export function matchKeys(row = {}) {
  const cuit = digits(row.cuit);
  if (cuit.length === 11) return [`cuit:${cuit}`];
  const name = quoteNameKey(row.client ?? row.cliente ?? '');
  return name ? [`nombre:${name}`] : [];
}

/** Ventas de Contabilium (FC*, COT; sin borradores) → índice por clave, en dólares sin IVA y en orden de fecha. */
export function salesIndex(comprobantes = []) {
  const index = new Map();
  let id = 0;
  for (const row of comprobantes) {
    if (!SALE.test(String(row.tipo || '')) || /-0{8}$/.test(String(row.numero || ''))) continue;
    const usd = compNetUsd(row);
    id += 1;
    const sale = { id, when: day(row.fecha), usd: usd === null ? null : Math.abs(usd), tipo: row.tipo, numero: row.numero || '', company: row.company || '' };
    const keys = new Set([...matchKeys({ cuit: row.cuit, cliente: row.cliente })]);
    if (digits(row.cuit).length === 11) { const name = quoteNameKey(row.cliente || ''); if (name) keys.add(`nombre:${name}`); }
    for (const key of keys) index.set(key, [...(index.get(key) || []), sale]);
  }
  for (const list of index.values()) list.sort((a, b) => a.when.localeCompare(b.when) || a.id - b.id);
  return index;
}

/**
 * El embudo. opportunities: opportunitiesFromQuotes + opportunitiesFromCotice. manual: { id: { stage, loss_reason, note,
 * expected_close, updated_at } } (tabla oportunidades; vacío si no está). Devuelve cada oportunidad con stage, auto
 * (cómo se decidió), wonSales, probability, weighted, expectedClose, lastMove, idleDays y suggestLost.
 */
export function buildPipeline({ opportunities = [], comprobantes = [], manual = {}, probabilities = DEFAULT_PROBABILITIES, today } = {}) {
  const probs = probabilitiesWith(probabilities);
  const index = salesIndex(comprobantes);
  const used = new Set();
  const sorted = [...opportunities].filter((opp) => opp.date && opp.date <= today).sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  return sorted.map((opp) => {
    const mark = manual?.[opp.id] || null;
    // ¿Ganada sola? Ventas del cliente en los 60 días, en orden, hasta cubrir el 70 % del monto.
    const candidates = matchKeys(opp).flatMap((key) => index.get(key) || [])
      .filter((sale) => !used.has(sale.id) && sale.when >= opp.date && daysBetween(opp.date, sale.when) <= WIN_WINDOW_DAYS)
      .filter((sale, i, list) => list.findIndex((other) => other.id === sale.id) === i)
      .sort((a, b) => a.when.localeCompare(b.when) || a.id - b.id);
    const target = opp.amountUsd > 0 ? opp.amountUsd * WIN_SHARE : 0;
    let covered = 0; const picked = [];
    for (const sale of candidates) {
      if (sale.usd === null && target > 0) continue;
      picked.push(sale); covered += sale.usd || 0;
      if (covered >= target - 0.005) break;
    }
    const autoWon = picked.length > 0 && covered >= target - 0.005;
    if (autoWon) for (const sale of picked) used.add(sale.id);
    let stage; let auto;
    if (autoWon) { stage = 'ganada'; auto = 'venta'; }
    else if (mark?.stage && STAGE_IDS.includes(mark.stage)) { stage = mark.stage; auto = 'manual'; }
    else if (opp.status === 'facturada') { stage = 'ganada'; auto = 'estado'; }
    else if (opp.status === 'rechazada') { stage = 'perdida'; auto = 'estado'; }
    else if (opp.status === 'aceptada') { stage = 'negociacion'; auto = 'estado'; }
    else { stage = 'presupuestado'; auto = 'estado'; }
    const lastMove = [opp.date, opp.updatedAt, day(mark?.updated_at)].filter(Boolean).sort().pop();
    const idleDays = daysBetween(lastMove, today);
    const open = OPEN_STAGES.includes(stage);
    const expectedClose = day(mark?.expected_close) || addDays(opp.date, DEFAULT_CLOSE_DAYS);
    const probability = probs[stage] ?? 0;
    const partial = autoWon ? 0 : round2(candidates.reduce((sum, sale) => sum + (sale.usd || 0), 0));
    return {
      ...opp, stage, auto, open,
      wonSales: autoWon ? picked.map(({ tipo, numero, when, usd, company }) => ({ tipo, numero, when, usd, company })) : [],
      wonAt: autoWon ? picked[picked.length - 1].when : '', wonUsd: autoWon ? round2(covered) : 0,
      partialUsd: partial, // ventas en la ventana que todavía no llegan al 70 %
      lossReason: stage === 'perdida' ? (mark?.loss_reason || NO_REASON) : '',
      note: mark?.note || '', expectedClose, overdue: open && expectedClose < today,
      probability, weighted: open ? round2(opp.amountUsd * probability / 100) : 0,
      lastMove, idleDays, suggestLost: open && idleDays > STALE_DAYS,
    };
  });
}

/** Totales por etapa: cantidad, USD y USD ponderado (solo abiertas ponderan). */
export function stageTotals(pipeline = []) {
  const out = Object.fromEntries(STAGES.map((stage) => [stage.id, { id: stage.id, label: stage.label, count: 0, usd: 0, weighted: 0 }]));
  for (const opp of pipeline) {
    const row = out[opp.stage]; if (!row) continue;
    row.count += 1; row.usd += opp.amountUsd || 0; row.weighted += opp.weighted || 0;
  }
  const list = STAGES.map((stage) => ({ ...out[stage.id], usd: round2(out[stage.id].usd), weighted: round2(out[stage.id].weighted) }));
  const open = list.filter((row) => OPEN_STAGES.includes(row.id));
  return { stages: list, open: { count: open.reduce((s, r) => s + r.count, 0), usd: round2(open.reduce((s, r) => s + r.usd, 0)), weighted: round2(open.reduce((s, r) => s + r.weighted, 0)) } };
}

/** Por comercial: abiertas, ganadas y perdidas con montos y % de cierre (ganadas ÷ decididas). */
export function bySeller(pipeline = []) {
  const map = new Map();
  for (const opp of pipeline) {
    const key = opp.ownerEmail || 'sin-comercial';
    const row = map.get(key) || { key, name: opp.ownerName || (key === 'sin-comercial' ? 'Sin comercial' : key), open: 0, openUsd: 0, weighted: 0, won: 0, wonUsd: 0, lost: 0, lostUsd: 0, stale: 0 };
    if (opp.open) { row.open += 1; row.openUsd += opp.amountUsd; row.weighted += opp.weighted; if (opp.suggestLost) row.stale += 1; }
    else if (opp.stage === 'ganada') { row.won += 1; row.wonUsd += opp.amountUsd; }
    else { row.lost += 1; row.lostUsd += opp.amountUsd; }
    map.set(key, row);
  }
  return [...map.values()].map((row) => ({ ...row, openUsd: round2(row.openUsd), weighted: round2(row.weighted), wonUsd: round2(row.wonUsd), lostUsd: round2(row.lostUsd), rate: row.won + row.lost ? Math.round((row.won / (row.won + row.lost)) * 100) : null }))
    .sort((a, b) => b.weighted - a.weighted || b.openUsd - a.openUsd);
}

/** Último día del mes de «today». */
export const monthEnd = (today) => { const [y, m] = today.split('-').map(Number); return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10); };

/**
 * Pronóstico del mes = lo ya facturado + lo ponderado de las abiertas con cierre esperado hasta fin de mes (las vencidas
 * también: se espera que cierren ahora). goal: objetivo del mes (null si no hay). Las ganadas no se suman aparte: su
 * venta ya está en lo facturado.
 */
export function monthForecast({ pipeline = [], invoicedUsd = 0, goalUsd = null, today } = {}) {
  const end = monthEnd(today);
  const inMonth = pipeline.filter((opp) => opp.open && opp.expectedClose <= end);
  const weighted = round2(inMonth.reduce((sum, opp) => sum + opp.weighted, 0));
  const forecast = round2((Number(invoicedUsd) || 0) + weighted);
  const goal = Number(goalUsd) > 0 ? Number(goalUsd) : null;
  return {
    invoiced: round2(invoicedUsd), weighted, forecast, count: inMonth.length, goal,
    pct: goal ? Math.round((forecast / goal) * 100) : null, gap: goal ? round2(Math.max(0, goal - forecast)) : null,
    month: today.slice(0, 7),
  };
}

/** «Por qué perdemos»: perdidas por motivo, de mayor a menor (cantidad), con USD y % acumulado (Pareto). */
export function lossPareto(pipeline = []) {
  const map = new Map();
  for (const opp of pipeline) {
    if (opp.stage !== 'perdida') continue;
    const key = opp.lossReason || NO_REASON;
    const row = map.get(key) || { key, label: lossLabel(key), count: 0, usd: 0 };
    row.count += 1; row.usd += opp.amountUsd || 0;
    map.set(key, row);
  }
  const rows = [...map.values()].sort((a, b) => (a.key === NO_REASON) - (b.key === NO_REASON) || b.count - a.count || b.usd - a.usd);
  const total = rows.reduce((sum, row) => sum + row.count, 0);
  let acc = 0;
  return { total, rows: rows.map((row) => { acc += row.count; return { ...row, usd: round2(row.usd), pct: total ? Math.round((row.count / total) * 100) : 0, cumulative: total ? Math.round((acc / total) * 100) : 0 }; }) };
}

/** Lo que el comercial ve: solo lo suyo salvo seeAll (administradores, Gerencia y Jefe de ventas), con filtro opcional. */
export function visibleFor(pipeline = [], { email = '', userId = '', seeAll = false, seller = '' } = {}) {
  const me = String(email || '').toLowerCase();
  if (!seeAll) return pipeline.filter((opp) => (me && opp.ownerEmail === me) || (userId && opp.ownerId === String(userId)));
  return seller ? pipeline.filter((opp) => (opp.ownerEmail || 'sin-comercial') === seller) : pipeline;
}

/** Fila para la tabla oportunidades (cambio a mano). Valida etapa y motivo; perdida sin motivo → 'otro' no: se exige. */
export function manualRow({ id, stage, lossReason = '', note = '', expectedClose = '', ownerId = '' } = {}, userId = '') {
  if (!id) return { error: 'Falta la oportunidad.' };
  if (stage && !STAGE_IDS.includes(stage)) return { error: 'Etapa desconocida.' };
  if (stage === 'perdida' && !LOSS_REASONS.some(([key]) => key === lossReason)) return { error: 'Elegí por qué se perdió.' };
  return {
    row: {
      id: String(id), owner_id: ownerId || userId || null, stage: stage || null,
      loss_reason: stage === 'perdida' ? lossReason : null, note: String(note || '').slice(0, 1000),
      expected_close: /^\d{4}-\d{2}-\d{2}$/.test(expectedClose) ? expectedClose : null,
      updated_by: userId || null, updated_at: new Date().toISOString(),
    },
  };
}

/** Objetivo del mes: el de un comercial (clave = mail o «cb:<id>») o, sin comercial, la suma de los objetivos totales
 *  de todos (las claves sin «|»: las partes por razón social/unidad/familia no se suman para no contar dos veces). */
export function monthGoal(meses = {}, month = '', sellerKey = '') {
  const row = meses?.[month] || {};
  if (sellerKey) { const value = Number(row[String(sellerKey).toLowerCase()]); return value > 0 ? value : null; }
  const total = Object.entries(row).filter(([key]) => !key.includes('|')).reduce((sum, [, value]) => sum + (Number(value) > 0 ? Number(value) : 0), 0);
  return total > 0 ? round2(total) : null;
}
