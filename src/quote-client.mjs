// Cotizador nativo (28/11): lo que ya sabemos del cliente y de los productos, desde la copia de Contabilium
// (contabilium_comprobantes + contabilium_items, solo lectura). Lógica pura; la lectura está en loadClientHistory y
// loadBoughtTogether. No inventa nada: si no hay datos, devuelve vacío.
import { normCode } from './quote-stock.mjs';
import { withoutDrafts } from './contabilium-draft.mjs';
import { isNotProduct } from './stock-sheet.mjs';
import { saldoCuenta } from './saldos-corte.mjs';

const DAY = 86400000;
const plain = (value) => String(value || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const LEGAL = /\b(s\.?\s?a\.?|s\.?\s?r\.?\s?l\.?|s\.?\s?a\.?\s?s\.?|srl|sa|sas|sociedad anonima|de|la|el|y)\b/g;

/** Palabra más larga del nombre (sin S.A./SRL) para buscar en Contabilium; '' si el nombre es muy corto o genérico. */
export function searchWord(name = '') {
  const words = plain(name).replace(LEGAL, ' ').split(/[^a-z0-9]+/).filter((word) => word.length >= 4 && word !== 'consumidor' && word !== 'final');
  return words.sort((a, b) => b.length - a.length)[0] || '';
}

/** Mismo cliente si todas las palabras útiles del nombre elegido están en el de Contabilium. */
export function sameClient(chosen = '', billed = '') {
  const want = plain(chosen).replace(LEGAL, ' ').split(/[^a-z0-9]+/).filter((word) => word.length >= 3);
  if (!want.length) return false;
  const have = new Set(plain(billed).replace(LEGAL, ' ').split(/[^a-z0-9]+/));
  return want.every((word) => have.has(word));
}

// 30/11 (Felipe): la COT de Contabilium es una VENTA sin factura, no una cotización.
const isInvoice = (tipo = '') => /^(FC|COT)/i.test(String(tipo));
const isQuote = () => false;

/**
 * comprobantes: [{id, company, tipo, numero, fecha, cliente, saldo}] ya filtrados al cliente.
 * items: [{comprobante_id, codigo, nombre, cantidad, neto_usd, fecha}] de esos comprobantes.
 */
export function clientHistory(comprobantes = [], items = [], now = Date.now(), { maxInvoices = 10 } = {}) {
  const invoices = comprobantes.filter((row) => isInvoice(row.tipo)).sort((a, b) => String(b.fecha).localeCompare(String(a.fecha)));
  const quotes = comprobantes.filter((row) => isQuote(row.tipo)).sort((a, b) => String(b.fecha).localeCompare(String(a.fecha)));
  const since12 = new Date(now - 365 * DAY).toISOString().slice(0, 10);
  const invoiceIds = new Set(invoices.map((row) => String(row.id)));
  const products = new Map();
  let usd12 = 0;
  for (const item of items) {
    if (!invoiceIds.has(String(item.comprobante_id))) continue;
    const code = normCode(item.codigo);
    if (!code || isNotProduct(item.nombre)) continue;
    const fecha = String(item.fecha || '');
    const usd = Number(item.neto_usd) || 0;
    if (fecha >= since12) usd12 += usd;
    const current = products.get(code) || { code, name: item.nombre || '', qty: 0, times: 0, last: '', usd: 0 };
    current.qty += Number(item.cantidad) || 0;
    current.times += 1;
    current.usd += usd;
    if (fecha > current.last) current.last = fecha;
    if (!current.name && item.nombre) current.name = item.nombre;
    products.set(code, current);
  }
  const saldo = invoices.reduce((sum, row) => sum + Math.max(0, saldoCuenta(row)), 0); // sin lo anterior al 01/01/2026
  return {
    found: comprobantes.length > 0,
    names: [...new Set(comprobantes.map((row) => row.cliente).filter(Boolean))].slice(0, 3),
    companies: [...new Set(comprobantes.map((row) => row.company).filter(Boolean))],
    lastPurchase: invoices[0]?.fecha || '',
    purchases12: invoices.filter((row) => String(row.fecha) >= since12).length,
    usd12: Math.round(usd12),
    saldo: Math.round(saldo),
    lastQuote: quotes[0]?.fecha || '',
    products: [...products.values()].sort((a, b) => b.times - a.times || String(b.last).localeCompare(String(a.last))).slice(0, 8),
    lastInvoices: lastInvoices(invoices, items, maxInvoices),
  };
}

/**
 * 01/12 (Felipe): al elegir el cliente, sus ÚLTIMAS 10 FACTURAS con productos y precio por unidad (USD neto, como la lista).
 * invoices ya ordenadas de la más nueva a la más vieja.
 */
export function lastInvoices(invoices = [], items = [], max = 10) {
  const byInvoice = new Map();
  for (const item of items) {
    const key = String(item.comprobante_id);
    if (isNotProduct(item.nombre)) continue;
    const list = byInvoice.get(key) || [];
    const qty = Number(item.cantidad) || 0;
    const usd = Number(item.neto_usd) || 0;
    list.push({ code: normCode(item.codigo), name: String(item.nombre || '').trim(), qty, usd, unitUsd: qty ? usd / qty : 0 });
    byInvoice.set(key, list);
  }
  return invoices.slice(0, max).map((row) => {
    const lines = byInvoice.get(String(row.id)) || [];
    const { pv, nro } = splitNumber(row.numero);
    return { id: row.id, tipo: row.tipo || '', numero: row.numero || '', pv, nro, fecha: String(row.fecha || '').slice(0, 10), company: row.company || '', lines, usd: lines.reduce((sum, line) => sum + line.usd, 0) };
  });
}

/** 02/12: «0006-00011425» → punto de venta «0006» y número «00011425» (los 4 primeros dígitos son el punto de venta). */
export function splitNumber(numero = '') {
  const text = String(numero || '').trim();
  const match = text.match(/^(\d{1,5})\s*-\s*(\d+)$/);
  if (match) return { pv: match[1].padStart(4, '0').slice(-4), nro: match[2] };
  const digits = text.replace(/\D/g, '');
  return digits.length > 4 ? { pv: digits.slice(0, 4), nro: digits.slice(4) } : { pv: '', nro: text };
}

/**
 * Se suele comprar junto: items de las facturas que tienen alguno de los códigos de la cotización.
 * rows: [{comprobante_id, codigo, nombre, cantidad?}]. Devuelve los 5 códigos que más aparecen en esas facturas (sin los
 * que ya están). 9/12: con la cantidad de cada renglón suma `ratio` (mediana de «cantidad de este ÷ cantidad de los
 * productos del presupuesto en esa factura»), `integer` (si siempre se llevó en unidades enteras) y `bases` (con qué
 * códigos del presupuesto apareció), para que «Recomendado» proponga una cantidad proporcional.
 */
export function boughtTogether(rows = [], currentCodes = [], { max = 5, minTimes = 2 } = {}) {
  const current = new Set(currentCodes.map(normCode).filter(Boolean));
  if (!current.size) return [];
  const byInvoice = new Map();
  for (const row of rows) {
    const code = normCode(row.codigo);
    if (!code || isNotProduct(row.nombre)) continue;
    const list = byInvoice.get(String(row.comprobante_id)) || [];
    list.push({ code, name: row.nombre || '', qty: Math.abs(Number(row.cantidad) || 0) });
    byInvoice.set(String(row.comprobante_id), list);
  }
  const counts = new Map();
  for (const list of byInvoice.values()) {
    const baseEntries = list.filter((entry) => current.has(entry.code));
    if (!baseEntries.length) continue;
    const baseQty = baseEntries.reduce((sum, entry) => sum + entry.qty, 0);
    const baseCodes = [...new Set(baseEntries.map((entry) => entry.code))];
    const perCode = new Map();
    for (const entry of list) {
      if (current.has(entry.code)) continue;
      const seen = perCode.get(entry.code) || { name: entry.name, qty: 0 };
      seen.qty += entry.qty;
      if (!seen.name && entry.name) seen.name = entry.name;
      perCode.set(entry.code, seen);
    }
    for (const [code, seen] of perCode) {
      const item = counts.get(code) || { code, name: seen.name, times: 0, ratios: [], integer: true, bases: new Set() };
      item.times += 1;
      if (!item.name && seen.name) item.name = seen.name;
      if (baseQty > 0 && seen.qty > 0) item.ratios.push(seen.qty / baseQty);
      if (seen.qty > 0 && !Number.isInteger(seen.qty)) item.integer = false;
      baseCodes.forEach((base) => item.bases.add(base));
      counts.set(code, item);
    }
  }
  const median = (list) => {
    if (!list.length) return 0;
    const sorted = [...list].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  };
  return [...counts.values()]
    .filter((item) => item.times >= minTimes)
    .sort((a, b) => b.times - a.times)
    .slice(0, max)
    .map(({ ratios, bases, ...item }) => ({ ...item, ratio: median(ratios), bases: [...bases] }));
}

// Primero por CUIT (ficha del cliente en la cartera → contabilium_clientes → sus comprobantes); si no hay CUIT o no
// aparece, por el nombre (la palabra más larga, y todas las palabras tienen que estar en el nombre facturado).
export async function loadClientHistory(supabase, name, { cuit = '', maxInvoices = 10 } = {}) {
  const since = new Date(Date.now() - 730 * DAY).toISOString().slice(0, 10);
  const columns = 'id,company,tipo,numero,fecha,cliente,cliente_id,saldo';
  let mine = [];
  const doc = String(cuit || '').replace(/\D/g, '');
  if (doc.length >= 7) {
    const { data: ids } = await supabase.from('contabilium_clientes').select('company,id').eq('cuit', doc).limit(20);
    for (const company of [...new Set((ids || []).map((row) => row.company))]) {
      const clientIds = ids.filter((row) => row.company === company).map((row) => String(row.id));
      const { data } = await withoutDrafts(supabase.from('contabilium_comprobantes').select(columns).eq('company', company)).in('cliente_id', clientIds).gte('fecha', since).order('fecha', { ascending: false }).limit(300);
      mine.push(...(data || []));
    }
  }
  if (!mine.length) {
    const word = searchWord(name);
    if (!word) return doc.length >= 7 ? clientHistory([], []) : null;
    const { data, error } = await withoutDrafts(supabase.from('contabilium_comprobantes').select(columns).ilike('cliente', `%${word}%`)).gte('fecha', since).order('fecha', { ascending: false }).limit(300);
    if (error) throw error;
    mine = (data || []).filter((row) => sameClient(name, row.cliente));
  }
  const ids = mine.filter((row) => isInvoice(row.tipo)).map((row) => String(row.id)).slice(0, 150);
  let items = [];
  if (ids.length) {
    const result = await supabase.from('contabilium_items').select('comprobante_id,codigo,nombre,cantidad,neto_usd,fecha').in('comprobante_id', ids).limit(1500);
    items = result.data || [];
  }
  return clientHistory(mine, items, Date.now(), { maxInvoices });
}

export async function loadBoughtTogether(supabase, codes = []) {
  const list = [...new Set(codes.map(normCode).filter(Boolean))].slice(0, 10);
  if (!list.length) return [];
  const since = new Date(Date.now() - 365 * DAY).toISOString().slice(0, 10);
  const { data: hits } = await supabase.from('contabilium_items').select('comprobante_id').in('codigo', list).gte('fecha', since).limit(400);
  const ids = [...new Set((hits || []).map((row) => String(row.comprobante_id)))].slice(0, 200);
  if (!ids.length) return [];
  const { data: rows } = await supabase.from('contabilium_items').select('comprobante_id,codigo,nombre,cantidad').in('comprobante_id', ids).limit(2000);
  return boughtTogether(rows || [], list);
}
