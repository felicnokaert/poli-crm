// Ventas cargadas a mano ↔ Contabilium (11/12, Felipe: «que lo que se sube a Ventas esté relacionado por número de
// comprobante y cliente, y dentro traiga la info»).
// Lógica pura (sin base): la clave del comprobante, el vínculo con contabilium_comprobantes y lo que todavía cuenta
// aparte. Las lecturas están en sale-link-data.js.
//
// Reglas (medidas el 11/12 con las 128 ventas subidas de Felipe):
// · El mismo número existe en DOS comprobantes de una empresa (FCA de 2022 y COT de 2026 comparten «0006-00001752»):
//   el número solo no alcanza. Vinculada = mismo número + fecha a 15 días o menos + no es nota de crédito.
// · Si hay más de uno así, se elige el del mismo cliente; si sigue habiendo dudas, queda «para confirmar».
// · Sin número que coincida: el mismo cliente (nombre sin S.A./SRL o CUIT) a 7 días con un importe parecido
//   (la COT trae el impuesto interno: 450 → 497,25) se SUGIERE; nunca se vincula sola.
// · Sin nada: hasta 10 días «esperando que Contabilium la copie»; después, «revisar» (número mal cargado, anulada…).
// · Una vinculada deja de contar aparte: ya está en Mis ventas por Contabilium (no se cuenta dos veces).
import { nameKey } from './customer-base.mjs';
import { compNetUsd } from './gerencia-vendedores.mjs';
import { currencyOf } from './billing-view.mjs';

export const LINK_STATES = {
  vinculada: { label: 'Vinculada', help: 'Contabilium ya la tiene: cuenta por Contabilium, no aparte.', tone: 'ok' },
  sugerida: { label: 'Para confirmar', help: 'Hay un comprobante parecido en Contabilium: confirmá si es este.', tone: 'warn' },
  esperando: { label: 'Esperando a Contabilium', help: 'Todavía no apareció en Contabilium (se copia cada pocos minutos). Mientras tanto cuenta aparte.', tone: 'info' },
  revisar: { label: 'Revisar', help: 'Pasaron más de 10 días y Contabilium no tiene ese número: revisá el número o si se anuló.', tone: 'bad' },
};

export const EXACT_DAYS = 15;
export const SUGGEST_DAYS = 7;
export const WAIT_DAYS = 10;

const digits = (value) => String(value ?? '').replace(/\D/g, '');

/** «0006-00011725»: punto de venta de 4 y número de 8, como contabilium_comprobantes.numero. '' si falta algo. */
export function docKey(pointOfSale, number) {
  const pv = digits(pointOfSale);
  const nro = digits(number);
  if (!pv || !nro || Number(nro) === 0) return '';
  return `${pv.slice(-4).padStart(4, '0')}-${nro.slice(-8).padStart(8, '0')}`;
}

/** Clave del comprobante de una venta cargada a mano. Usa documentKey (guardado desde el 11/12, con el número
 *  completo) y, en las viejas, punto de venta + número. */
export function saleDocKey(sale = {}) {
  const stored = String(sale.documentKey || '').trim();
  if (/^\d{4}-\d{8}$/.test(stored)) return stored;
  return docKey(sale.pointOfSale, sale.documentNumber);
}

/** Texto para mostrar: «Factura 0006-00011725» / «COT 0003-00001880». */
export function saleDocLabel(sale = {}) {
  const key = saleDocKey(sale);
  return `${sale.documentType || 'Comprobante'}${key ? ` ${key}` : sale.documentNumber ? ` ${sale.documentNumber}` : ''}`;
}

const compRef = (comp) => `${String(comp?.company || '').toUpperCase()}:${comp?.id ?? ''}`;
export { compRef };

const dayDiff = (a, b) => {
  const x = Date.parse(`${String(a).slice(0, 10)}T12:00:00Z`);
  const y = Date.parse(`${String(b).slice(0, 10)}T12:00:00Z`);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return Infinity;
  return Math.round(Math.abs(x - y) / 86400000);
};

const isCredit = (comp) => /^NC/i.test(String(comp?.tipo || ''));
const isDraft = (comp) => String(comp?.numero || '').endsWith('-00000000');

/** ¿Mismo cliente? Por CUIT si los dos lo tienen; si no, nombre sin acentos, signos ni forma societaria. Acepta que
 *  uno contenga todas las palabras del otro («Polymach (MARCELO ENRIQUE GARCIA)» ≈ «MARCELO ENRIQUE GARCIA»). */
export function sameClient(sale = {}, comp = {}) {
  const a = digits(sale.customerCuit);
  const b = digits(comp.cuit);
  if (a.length === 11 && b.length === 11) return a === b;
  const x = nameKey(sale.customer).split(' ').filter((w) => w.length > 1);
  const y = nameKey(comp.cliente).split(' ').filter((w) => w.length > 1);
  if (!x.length || !y.length) return false;
  const [small, big] = x.length <= y.length ? [x, new Set(y)] : [y, new Set(x)];
  const hits = small.filter((word) => big.has(word)).length;
  return hits === small.length || (small.length >= 3 && hits >= small.length - 1);
}

/** Importe parecido: neto en la moneda de la venta contra el neto del comprobante (la COT trae el impuesto interno
 *  adentro: hasta 25 % de diferencia). */
export function similarAmount(sale = {}, comp = {}) {
  const net = Number(sale.netAmount) || 0;
  const other = Math.abs(Number(comp.neto ?? comp.total) || 0);
  if (!(net > 0) || !(other > 0)) return false;
  const ratio = other / net;
  return ratio >= 0.8 && ratio <= 1.25;
}

/**
 * El vínculo de cada venta cargada a mano.
 * @param sales ventas de data.sales
 * @param comps comprobantes leídos (por número y, para las sin número, por cliente y fecha)
 * @returns Map(sale.id → { state, comp, candidates, reason })
 */
export function linkSales(sales = [], comps = [], { today = '' } = {}) {
  const byRef = new Map();
  const byKey = new Map();
  for (const comp of comps || []) {
    if (!comp || isDraft(comp)) continue;
    byRef.set(compRef(comp), comp);
    if (isCredit(comp)) continue;
    const list = byKey.get(comp.numero) || [];
    list.push(comp);
    byKey.set(comp.numero, list);
  }
  const out = new Map();
  const used = new Set();
  const rest = [];
  // 1) Confirmadas a mano y por número: primero, así un comprobante ya tomado no se sugiere para otra venta.
  for (const sale of sales || []) {
    if (!sale?.id) continue;
    const rejected = new Set(Array.isArray(sale.ctbRejected) ? sale.ctbRejected : []);
    // Confirmada a mano: manda lo que eligió la persona (aunque el comprobante todavía no esté leído).
    if (sale.ctbLink?.company && sale.ctbLink?.id) {
      const ref = compRef(sale.ctbLink);
      used.add(ref);
      out.set(sale.id, { state: 'vinculada', comp: byRef.get(ref) || { ...sale.ctbLink, cliente: sale.customer }, candidates: [], reason: 'confirmada' });
      continue;
    }
    const key = saleDocKey(sale);
    const exact = (byKey.get(key) || []).filter((comp) => !rejected.has(compRef(comp)) && dayDiff(comp.fecha, sale.date) <= EXACT_DAYS);
    const sameName = exact.length > 1 ? exact.filter((comp) => sameClient(sale, comp)) : exact;
    if (sameName.length === 1) { used.add(compRef(sameName[0])); out.set(sale.id, { state: 'vinculada', comp: sameName[0], candidates: [], reason: 'numero' }); continue; }
    if (exact.length > 1) { out.set(sale.id, { state: 'sugerida', comp: null, candidates: exact, reason: 'varios con el mismo número' }); continue; }
    rest.push({ sale, rejected, key });
  }
  // 2) Sin número que coincida: el mismo cliente, a pocos días y con un importe parecido (solo se sugiere).
  for (const { sale, rejected, key } of rest) {
    const near = [];
    for (const comp of comps || []) {
      if (!comp || isDraft(comp) || isCredit(comp) || used.has(compRef(comp)) || rejected.has(compRef(comp))) continue;
      if (dayDiff(comp.fecha, sale.date) > SUGGEST_DAYS || !sameClient(sale, comp) || !similarAmount(sale, comp)) continue;
      near.push(comp);
    }
    near.sort((a, b) => dayDiff(a.fecha, sale.date) - dayDiff(b.fecha, sale.date));
    if (near.length) { out.set(sale.id, { state: 'sugerida', comp: null, candidates: near.slice(0, 3), reason: 'mismo cliente, fecha e importe parecidos' }); continue; }
    const waiting = today ? dayDiff(today, sale.date) <= WAIT_DAYS : true;
    out.set(sale.id, { state: waiting ? 'esperando' : 'revisar', comp: null, candidates: [], reason: key ? `Contabilium no tiene ${key}` : 'la venta no tiene número de comprobante' });
  }
  return out;
}

/** Ventas que todavía cuentan APARTE de Contabilium (no vinculadas). Sin vínculos leídos (sin conexión), todas. */
export function pendingSales(sales = [], links = null) {
  if (!links) return [...(sales || [])];
  return (sales || []).filter((sale) => links.get(sale.id)?.state !== 'vinculada');
}

/** Cuántas hay en cada estado. */
export function linkCounts(sales = [], links = null) {
  const counts = { todas: 0, vinculada: 0, sugerida: 0, esperando: 0, revisar: 0 };
  for (const sale of sales || []) {
    counts.todas += 1;
    const state = links?.get(sale.id)?.state;
    if (state && state in counts) counts[state] += 1;
  }
  return counts;
}

/** Lo que leer de Contabilium para vincular: los números y, para las ventas sin número que coincida, la ventana de
 *  fechas y una palabra del cliente para buscar sugerencias. */
export function lookupPlan(sales = []) {
  const keys = new Set();
  for (const sale of sales || []) {
    const key = saleDocKey(sale);
    if (key) keys.add(key);
    if (sale?.ctbLink?.numero) keys.add(sale.ctbLink.numero);
  }
  return { keys: [...keys].sort() };
}

/** Las que quedaron sin vínculo después de leer por número: se buscan por cliente y fecha (hasta `max`). */
export function suggestionPlan(sales = [], links = new Map(), { max = 40 } = {}) {
  const out = [];
  for (const sale of sales || []) {
    const state = links.get(sale.id)?.state;
    if (state === 'vinculada' || (state === 'sugerida' && links.get(sale.id)?.candidates?.length)) continue;
    const word = nameKey(sale.customer).split(' ').filter((w) => w.length >= 4).sort((a, b) => b.length - a.length)[0];
    if (!word || !sale.date) continue;
    out.push({ id: sale.id, word, from: shift(sale.date, -SUGGEST_DAYS), to: shift(sale.date, SUGGEST_DAYS) });
    if (out.length >= max) break;
  }
  return out;
}

function shift(date, days) {
  const time = Date.parse(`${String(date).slice(0, 10)}T12:00:00Z`);
  if (!Number.isFinite(time)) return String(date).slice(0, 10);
  return new Date(time + days * 86400000).toISOString().slice(0, 10);
}

/** Totales del comprobante para la ficha: neto en su moneda, total, TC y neto en dólares (al dólar de ese
 *  comprobante, como Gerencia). */
export function compTotals(comp = {}) {
  const usdMoneda = currencyOf(comp.moneda) === 'USD' || /^(USD|U\$S)$/i.test(String(comp.moneda ?? ''));
  return {
    currency: usdMoneda ? 'USD' : 'ARS',
    neto: Number(comp.neto ?? 0) || 0,
    total: Number(comp.total ?? 0) || 0,
    saldo: comp.saldo === null || comp.saldo === undefined ? null : Number(comp.saldo) || 0,
    tc: Number(String(comp.tc ?? '').replace(',', '.')) || 0,
    netoUsd: compNetUsd(comp),
  };
}

/** Ficha de la cartera para un comprobante (o una venta): ficha de Contabilium → CUIT → nombre. */
export function findAppClient(clients = [], { company = '', clienteId = '', cuit = '', name = '' } = {}) {
  const ficha = company && clienteId ? `${String(company).toUpperCase()}:${clienteId}` : '';
  const tax = digits(cuit);
  const key = nameKey(name);
  let byName = null;
  for (const client of clients || []) {
    if (!client?.id) continue;
    if (ficha && (client.contabilium?.fichas || []).some((f) => String(f).toUpperCase() === ficha)) return client;
    if (tax.length === 11 && digits(client.cuit) === tax) return client;
    if (!byName && key && nameKey(client.name || client.company || '') === key) byName = client;
  }
  return byName;
}

/** Lista unificada para Mis ventas → «Comprobantes»: los de Contabilium del período y las cargadas a mano que todavía
 *  no están vinculadas (las vinculadas ya vienen por Contabilium, marcadas). Más reciente primero. */
export function unifiedRows({ comps = [], sales = [], links = null, from = '', to = '' } = {}) {
  const linkedBy = new Map();
  for (const sale of sales || []) {
    const link = links?.get(sale.id);
    if (link?.state === 'vinculada' && link.comp) linkedBy.set(compRef(link.comp), sale);
  }
  const rows = [];
  for (const comp of comps || []) {
    if (isDraft(comp)) continue;
    rows.push({ key: `c:${compRef(comp)}`, kind: 'contabilium', date: String(comp.fecha || '').slice(0, 10), number: comp.numero, tipo: comp.tipo, customer: comp.cliente, comp, sale: linkedBy.get(compRef(comp)) || null, state: linkedBy.has(compRef(comp)) ? 'vinculada' : 'contabilium', usd: compNetUsd(comp) });
  }
  for (const sale of sales || []) {
    const date = String(sale.date || '').slice(0, 10);
    if ((from && date < from) || (to && date > to)) continue;
    const link = links?.get(sale.id);
    if (link?.state === 'vinculada') {
      // Si el comprobante vinculado no está en el período leído (otro vendedor, otra fecha), igual se muestra.
      if (link.comp && rows.some((row) => row.kind === 'contabilium' && compRef(row.comp) === compRef(link.comp))) continue;
    }
    rows.push({ key: `s:${sale.id}`, kind: 'manual', date, number: saleDocKey(sale), tipo: sale.documentType, customer: sale.customer, comp: link?.comp || null, sale, state: link?.state || 'esperando', usd: null });
  }
  return rows.sort((a, b) => b.date.localeCompare(a.date) || String(b.number).localeCompare(String(a.number)));
}
