// ¿Cuántas cotizaciones se cierran? (22/10, revisión: "cerrar cotización → factura"). Cruza cada COT de
// Contabilium con la primera factura (FC…) del mismo cliente y empresa dentro de los 60 días siguientes.
// Solo lectura, sin IA: usa los comprobantes que ya lee la Cola del día.
import { comprobanteAmount, cuitKey } from './customer-base.mjs';

export const CLOSE_WINDOW_DAYS = 60;
const DAY = 86400000;
const day = (value) => String(value || '').slice(0, 10);
const daysBetween = (from, to) => Math.round((Date.parse(to) - Date.parse(from)) / DAY);
// 23/10: se empareja por CUIT (de la ficha de Contabilium) además del id de cliente: el mismo cliente cargado dos veces
// en la misma empresa tiene dos ids pero un solo CUIT. Sin CUIT (ficha sin traer) se usa el id o el nombre, como antes.
const clientKeys = (row) => {
  const cuit = cuitKey(row.cuit);
  return [`${row.company}|${row.cliente_id || String(row.cliente || '').trim().toLowerCase()}`, ...(cuit ? [`${row.company}|${cuit}`] : [])];
};
// 24/10: el mismo CUIT también cruza ENTRE empresas del grupo (cotizó en POLIPLAST y compró en COMARG o FOAMFACTORY).
// Solo cuenta si no hubo factura en la misma empresa; se informa aparte (crossCompany) para no inflar el número sin avisar.
const groupKey = (row) => { const cuit = cuitKey(row.cuit); return cuit ? `grupo|${cuit}` : ''; };

// 30/11 (Felipe): la COT de Contabilium es una VENTA sin factura, no una cotización, y Contabilium no expone
// presupuestos por API. Sin tipos de cotización el panel queda vacío (no se muestra) hasta medirlo con el cotizador.
export const QUOTE_TYPES = new Set();

export function quoteConversion(rows = [], { today, months = 12, quoteTypes = QUOTE_TYPES } = {}) {
  const since = new Date(Date.parse(today) - months * 30.4 * DAY).toISOString().slice(0, 10);
  // Cada factura cierra UNA sola cotización (4/11): antes una factura cerraba todas las cotizaciones del cliente en 60 días (3 COT + 1 FC = 100 %).
  const invoices = new Map();
  let invoiceId = 0;
  const usedInvoices = new Set();
  for (const row of rows) {
    if (!/^(FC|COT)/.test(row.tipo || '') || quoteTypes.has(row.tipo)) continue;
    invoiceId += 1;
    for (const key of [...clientKeys(row), groupKey(row)].filter(Boolean)) {
      if (!invoices.has(key)) invoices.set(key, []);
      invoices.get(key).push({ when: day(row.fecha), id: invoiceId });
    }
  }
  for (const list of invoices.values()) list.sort((a, b) => a.when.localeCompare(b.when));
  const quotes = rows.filter((row) => quoteTypes.has(row.tipo) && day(row.fecha) >= since && day(row.fecha) <= today).sort((a, b) => day(a.fecha).localeCompare(day(b.fecha)));
  const byCompany = new Map();
  const byMonth = new Map();
  const closedDays = [];
  let closed = 0;
  let crossCompany = 0;
  let pending = 0;
  let quotedAmount = 0;
  let closedAmount = 0;
  for (const quote of quotes) {
    const date = day(quote.fecha);
    const age = daysBetween(date, today);
    const within = (keys) => {
      const pick = keys.flatMap((key) => invoices.get(key) || []).filter((entry) => !usedInvoices.has(entry.id) && entry.when >= date && daysBetween(date, entry.when) <= CLOSE_WINDOW_DAYS).sort((a, b) => a.when.localeCompare(b.when))[0];
      if (!pick) return undefined;
      usedInvoices.add(pick.id);
      return pick.when;
    };
    const sameCompany = within(clientKeys(quote));
    const otherCompany = sameCompany ? undefined : within([groupKey(quote)].filter(Boolean));
    const invoice = sameCompany || otherCompany;
    if (otherCompany) crossCompany += 1;
    const amount = comprobanteAmount(quote);
    quotedAmount += amount;
    const state = invoice ? 'cerrada' : age <= CLOSE_WINDOW_DAYS ? 'en curso' : 'perdida';
    if (state === 'cerrada') { closed += 1; closedAmount += amount; closedDays.push(daysBetween(date, invoice)); }
    if (state === 'en curso') pending += 1;
    for (const [map, key] of [[byCompany, quote.company || '?'], [byMonth, date.slice(0, 7)]]) {
      const group = map.get(key) || { key, quotes: 0, closed: 0, pending: 0 };
      group.quotes += 1;
      if (state === 'cerrada') group.closed += 1;
      if (state === 'en curso') group.pending += 1;
      map.set(key, group);
    }
  }
  closedDays.sort((a, b) => a - b);
  const decided = quotes.length - pending;
  const rate = (group) => { const base = group.quotes - group.pending; return base ? Math.round((group.closed / base) * 100) : null; };
  return {
    quotes: quotes.length,
    closed,
    crossCompany,
    pending,
    lost: decided - closed,
    rate: decided ? Math.round((closed / decided) * 100) : null,
    medianDays: closedDays.length ? closedDays[Math.floor(closedDays.length / 2)] : null,
    quotedAmount: Math.round(quotedAmount),
    closedAmount: Math.round(closedAmount),
    byCompany: [...byCompany.values()].map((group) => ({ ...group, rate: rate(group) })).sort((a, b) => b.quotes - a.quotes),
    byMonth: [...byMonth.values()].map((group) => ({ ...group, rate: rate(group) })).sort((a, b) => a.key.localeCompare(b.key)),
  };
}

// ── 5/12 (testeo de Felipe): presupuestos del cotizador → ¿terminaron en venta? ─────────────────────────────────────
// Como la COT es una venta, lo que se mide ahora son los PRESUPUESTOS de la app (sales_quotes) y el «Coticé hoy» de la
// ficha (client.lastQuotedAt): cada uno contra la primera venta (factura FC* o COT de Contabilium) del mismo cliente en
// los 60 días siguientes, en cualquier empresa del grupo. Se empareja por CUIT y, si el presupuesto no tiene CUIT, por
// nombre (sin acentos, sin S.A./SRL, en cualquier orden). Cada venta cierra un solo presupuesto. Solo lee.
export const MIN_DECIDED = 5; // con menos presupuestos ya decididos, el % no dice nada: se muestra el estado vacío
const SALE = /^(FC[A-Z]?|COT)$/;
const onlyDigits = (value) => String(value ?? '').replace(/\D/g, '');
const LEGAL = /\b(s\.?\s?a\.?\s?s?|s\.?\s?r\.?\s?l\.?|s\.?\s?a\.?\s?c\.?\s?i\.?\s?f?\.?|sociedad anonima|sociedad de responsabilidad limitada|y cia|e hijos|hnos|hermanos)\b/g;
export const quoteNameKey = (value = '') => String(value).toLocaleLowerCase('es-AR').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9 ]+/g, ' ').replace(LEGAL, ' ').split(/\s+/).filter(Boolean).sort().join(' ');
const keysOf = (row) => {
  const cuit = onlyDigits(row.cuit);
  const keys = [];
  if (cuit.length === 11) keys.push(`cuit:${cuit}`);
  const name = quoteNameKey(row.cliente ?? row.client ?? '');
  if (name) keys.push(`nombre:${name}`);
  return keys;
};

/** Presupuestos guardados (sales_quotes + total de sus renglones) → la forma que mide presupuestoConversion. */
export function quotesFromStore(quotes = [], items = []) {
  const totals = new Map();
  for (const item of items) {
    if (item.active === false) continue;
    totals.set(item.quote_id, (totals.get(item.quote_id) || 0) + (Number(item.unit_amount) || 0) * (Number(item.quantity) || 0));
  }
  return quotes.map((quote) => ({
    id: String(quote.id), number: quote.quote_number || '', client: quote.client_name || '', cuit: quote.client_cuit || '',
    date: day(quote.issued_at || quote.created_at), status: quote.status || 'borrador', amount: Math.round((totals.get(quote.id) || 0) * 100) / 100, source: 'presupuesto',
  }));
}

/** «Coticé hoy» de la ficha (client.lastQuotedAt) que no tenga ya un presupuesto guardado del mismo cliente ±3 días. */
export function quotesFromClients(clients = [], quotes = []) {
  const near = new Map();
  for (const quote of quotes) for (const key of keysOf(quote)) { if (!near.has(key)) near.set(key, []); near.get(key).push(quote.date); }
  const out = [];
  for (const client of clients) {
    const date = day(client.lastQuotedAt);
    if (!date || client.deleted) continue;
    const row = { id: `cotice:${client.id}`, number: '', client: client.company || client.legalName || '', cuit: client.cuit || '', date, status: '', amount: 0, source: 'cotice' };
    const dup = keysOf(row).some((key) => (near.get(key) || []).some((other) => Math.abs(daysBetween(other, date)) <= 3));
    if (!dup) out.push(row);
  }
  return out;
}

export function presupuestoConversion({ quotes = [], comprobantes = [], today, months = 12 } = {}) {
  const since = new Date(Date.parse(today) - months * 30.4 * DAY).toISOString().slice(0, 10);
  const sales = new Map();
  let saleId = 0;
  for (const row of comprobantes) {
    if (!SALE.test(String(row.tipo || ''))) continue;
    saleId += 1;
    for (const key of keysOf(row)) {
      if (!sales.has(key)) sales.set(key, []);
      sales.get(key).push({ when: day(row.fecha), id: saleId });
    }
  }
  const used = new Set();
  const list = quotes.filter((quote) => quote.date && quote.date >= since && quote.date <= today).sort((a, b) => a.date.localeCompare(b.date));
  const byMonth = new Map();
  const closedDays = [];
  let closed = 0; let pending = 0; let lost = 0; let byName = 0; let manual = 0; let noKey = 0;
  let quotedAmount = 0; let closedAmount = 0;
  for (const quote of list) {
    const keys = keysOf(quote);
    if (!keys.length) noKey += 1;
    // CUIT primero; el nombre solo si el presupuesto no tiene CUIT (para no cruzar homónimos con CUIT distinto).
    const withCuit = keys.some((key) => key.startsWith('cuit:'));
    const useKeys = withCuit ? keys.filter((key) => key.startsWith('cuit:')) : keys;
    const pick = useKeys.flatMap((key) => sales.get(key) || []).filter((entry) => !used.has(entry.id) && entry.when >= quote.date && daysBetween(quote.date, entry.when) <= CLOSE_WINDOW_DAYS).sort((a, b) => a.when.localeCompare(b.when))[0];
    const age = daysBetween(quote.date, today);
    let state;
    if (pick) { used.add(pick.id); state = 'cerrada'; closedDays.push(daysBetween(quote.date, pick.when)); if (!withCuit) byName += 1; }
    else if (quote.status === 'facturada') { state = 'cerrada'; manual += 1; }
    else if (quote.status === 'rechazada') state = 'perdida';
    else state = age <= CLOSE_WINDOW_DAYS ? 'en curso' : 'perdida';
    quotedAmount += Number(quote.amount) || 0;
    if (state === 'cerrada') { closed += 1; closedAmount += Number(quote.amount) || 0; }
    else if (state === 'en curso') pending += 1;
    else lost += 1;
    const month = quote.date.slice(0, 7);
    const group = byMonth.get(month) || { key: month, quotes: 0, closed: 0, pending: 0 };
    group.quotes += 1; if (state === 'cerrada') group.closed += 1; if (state === 'en curso') group.pending += 1;
    byMonth.set(month, group);
  }
  closedDays.sort((a, b) => a - b);
  const decided = closed + lost;
  const rate = (group) => { const base = group.quotes - group.pending; return base ? Math.round((group.closed / base) * 100) : null; };
  return {
    quotes: list.length, closed, lost, pending, decided, byName, manual, noKey,
    enough: decided >= MIN_DECIDED,
    rate: decided ? Math.round((closed / decided) * 100) : null,
    medianDays: closedDays.length ? closedDays[Math.floor(closedDays.length / 2)] : null,
    quotedAmount: Math.round(quotedAmount), closedAmount: Math.round(closedAmount),
    fromCotice: list.filter((quote) => quote.source === 'cotice').length,
    byMonth: [...byMonth.values()].map((group) => ({ ...group, rate: rate(group) })).sort((a, b) => a.key.localeCompare(b.key)),
  };
}
