// Compras → comparar la orden de compra (la armamos nosotros) con la factura del proveedor (cada proveedor la hace
// distinta; la lee la IA con lib/purchase-reader.mjs). 30/11, Felipe: «que traiga la OC y la compare con la FC,
// verifique todo y si algo no coincide indicar a qué pertenece, comparar y a partir de ahí compensar o confirmar».
// Lógica pura: empareja renglones (código del proveedor ya vinculado → SKU igual → nombre parecido) y marca
// diferencias de cantidad y precio, lo que falta en la factura y lo que la factura trae sin estar pedido.
import { normCode } from './quote-stock.mjs';

const plain = (value) => String(value || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const LEGAL = /\b(s\.?\s?a\.?|s\.?\s?r\.?\s?l\.?|s\.?\s?a\.?\s?s\.?|sociedad anonima|srl|sa|sas|y cia|cia)\b/g;
const STOP = new Set(['de', 'del', 'la', 'el', 'los', 'las', 'con', 'para', 'por', 'x', 'un', 'una', 'en', 'y']);

/** Clave del proveedor: sin acentos, signos ni S.A./SRL. */
export function supplierKey(name = '') {
  return plain(name).replace(LEGAL, ' ').replace(/[^a-z0-9]+/g, ' ').trim().replace(/\s+/g, ' ');
}

const words = (text) => new Set(plain(text).replace(/,/g, '.').split(/[^a-z0-9.]+/).filter((word) => word && !STOP.has(word) && (word.length >= 3 || /\d/.test(word))));

/** Parecido de nombres 0..1 (palabras en común sobre las del nombre más corto). */
export function nameScore(a = '', b = '') {
  const left = words(a);
  const right = words(b);
  if (!left.size || !right.size) return 0;
  let common = 0;
  for (const word of left) if (right.has(word)) common += 1;
  return common / Math.min(left.size, right.size);
}

/** Mapa «código del proveedor» → SKU nuestro para un proveedor (filas de supplier_codes). */
export function codeMapFor(rows = [], supplier = '') {
  const key = supplierKey(supplier);
  const map = new Map();
  for (const row of rows) if (row.supplier_key === key) map.set(normCode(row.supplier_code), row.sku);
  return map;
}

const close = (a, b, tolerance) => Math.abs(a - b) <= Math.max(tolerance * Math.max(Math.abs(a), Math.abs(b)), 0.005);

/**
 * order: {supplier, currency}; items: renglones de la orden; reading: lo que leyó la IA de la factura
 * ({supplier, currency, number, total, items:[{sku,name,quantity,unit,unit_cost}]}); codes: filas de supplier_codes.
 */
export function compareInvoice(order = {}, items = [], reading = {}, codes = [], { priceTolerance = 0.01 } = {}) {
  const map = codeMapFor(codes, order.supplier || reading.supplier);
  const free = new Set(items.map((item) => item.id));
  const byId = new Map(items.map((item) => [item.id, item]));
  const lines = (reading.items || []).map((line, index) => ({ ...line, index }));
  const pairs = [];
  const pending = [];
  // 1) código vinculado o SKU igual
  for (const line of lines) {
    const code = normCode(line.sku);
    const mapped = code ? map.get(code) : null;
    const target = mapped ? normCode(mapped) : code;
    const item = target ? items.find((row) => free.has(row.id) && normCode(row.sku) === target) : null;
    if (item) { free.delete(item.id); pairs.push({ line, item, by: mapped ? 'codigo' : 'sku' }); }
    else pending.push(line);
  }
  // 2) nombre parecido (el mejor par primero)
  const candidates = [];
  for (const line of pending) for (const id of free) {
    const score = nameScore(line.name, byId.get(id).name);
    if (score >= 0.6) candidates.push({ line, id, score });
  }
  candidates.sort((a, b) => b.score - a.score);
  const usedLines = new Set();
  for (const { line, id } of candidates) {
    if (usedLines.has(line.index) || !free.has(id)) continue;
    usedLines.add(line.index); free.delete(id);
    pairs.push({ line, item: byId.get(id), by: 'nombre' });
  }
  const rows = pairs.map(({ line, item, by }) => {
    const issues = [];
    const ordered = Number(item.quantity) || 0;
    const billed = Number(line.quantity);
    const orderCost = item.unit_cost == null ? null : Number(item.unit_cost);
    const billCost = line.unit_cost == null ? null : Number(line.unit_cost);
    if (Number.isFinite(billed) && !close(ordered, billed, 0)) issues.push('cantidad');
    if (orderCost != null && billCost != null && !close(orderCost, billCost, priceTolerance)) issues.push('precio');
    if (by === 'nombre') issues.push('vincular');
    return { kind: issues.some((issue) => issue !== 'vincular') ? 'distinto' : by === 'nombre' ? 'revisar' : 'ok', line, item, by, issues, qtyDiff: Number.isFinite(billed) ? billed - ordered : null, costDiff: orderCost != null && billCost != null ? billCost - orderCost : null };
  });
  for (const line of lines) if (!pairs.some((pair) => pair.line.index === line.index)) rows.push({ kind: 'no-pedido', line, item: null, by: null, issues: ['no-pedido'] });
  for (const id of free) rows.push({ kind: 'falta', line: null, item: byId.get(id), by: null, issues: ['falta'] });
  const order_total = items.reduce((sum, item) => sum + (Number(item.quantity) || 0) * (Number(item.unit_cost) || 0), 0);
  const lines_total = lines.reduce((sum, line) => sum + (Number(line.quantity) || 0) * (Number(line.unit_cost) || 0), 0);
  const warnings = [];
  if (order.currency && reading.currency && order.currency !== reading.currency) warnings.push(`La orden está en ${order.currency} y la factura en ${reading.currency}: los precios no se pueden comparar tal cual.`);
  if (order.supplier && reading.supplier && supplierKey(order.supplier) !== supplierKey(reading.supplier) && nameScore(order.supplier, reading.supplier) < 0.5) warnings.push(`El proveedor de la orden («${order.supplier}») no parece el de la factura («${reading.supplier}»).`);
  const counts = rows.reduce((acc, row) => { acc[row.kind] = (acc[row.kind] || 0) + 1; return acc; }, {});
  const matches = !warnings.length && rows.every((row) => row.kind === 'ok');
  const rank = { ok: 0, revisar: 1, distinto: 2, 'no-pedido': 3, falta: 4 };
  rows.sort((a, b) => rank[b.kind] - rank[a.kind]);
  return { rows, counts, matches, warnings, orderTotal: order_total, invoiceTotal: reading.total ?? lines_total, linesTotal: lines_total };
}

/** Texto corto de lo que no coincide (para el historial de la orden). */
export function differenceSummary(result) {
  const parts = [];
  for (const row of result.rows) {
    const name = row.item?.sku || row.item?.name || row.line?.sku || row.line?.name || '';
    if (row.kind === 'falta') parts.push(`${name}: no vino en la factura`);
    else if (row.kind === 'no-pedido') parts.push(`${name}: facturado sin estar en la orden`);
    else {
      if (row.issues.includes('cantidad')) parts.push(`${name}: pedido ${row.item.quantity}, facturado ${row.line.quantity}`);
      // 03/12: sin números: el historial lo lee toda la oficina y los costos son solo para quien tiene permiso.
      if (row.issues.includes('precio')) parts.push(`${name}: costo distinto al de la factura`);
    }
  }
  return parts.slice(0, 30);
}

/**
 * 05/12 (testeo): aprender del historial del proveedor. Cuando un código de la factura NO está vinculado a un SKU,
 * propone el SKU que ya le compramos a ese proveedor: primero un renglón viejo que traía el mismo código entre corchetes
 * («[AB-12] Poliol…», como quedan los renglones leídos sin SKU) y después el nombre más parecido (≥ 60 % de palabras;
 * si empata, el que más veces se compró). Es solo una SUGERENCIA: la persona la confirma.
 * history = [{ sku, name }] de renglones de órdenes anteriores del mismo proveedor (con SKU).
 */
export function suggestFromHistory(line = {}, history = []) {
  const rows = history.filter((row) => row?.sku);
  if (!rows.length || !(line.sku || line.name)) return null;
  const code = normCode(line.sku);
  if (code) {
    const byCode = rows.find((row) => {
      const tag = /^\s*\[([^\]]+)\]/.exec(String(row.name || ''));
      return tag && normCode(tag[1]) === code;
    });
    if (byCode) return { sku: byCode.sku, name: byCode.name, by: 'codigo-previo', score: 1 };
  }
  const tally = new Map();
  for (const row of rows) {
    const current = tally.get(row.sku) || { sku: row.sku, name: row.name, times: 0, score: 0 };
    current.times += 1;
    const score = nameScore(line.name, row.name);
    if (score > current.score) { current.score = score; current.name = row.name; }
    tally.set(row.sku, current);
  }
  const best = [...tally.values()].filter((row) => row.score >= 0.6).sort((a, b) => b.score - a.score || b.times - a.times)[0];
  return best ? { sku: best.sku, name: best.name, by: 'nombre', score: best.score, times: best.times } : null;
}

/**
 * 05/12: al confirmar una factura se aprende lo que la persona dio por bueno: los renglones emparejados por NOMBRE que
 * traen código del proveedor quedan vinculados (supplier_codes), así la próxima factura los empareja solos.
 */
export function codesToLearn(result = {}) {
  const out = [];
  for (const row of result.rows || []) {
    if (row.by !== 'nombre' || !row.line?.sku || !row.item?.sku) continue;
    if (normCode(row.line.sku) === normCode(row.item.sku)) continue;
    if (!out.some((item) => normCode(item.code) === normCode(row.line.sku))) out.push({ code: row.line.sku, sku: row.item.sku, name: row.item.name || '' });
  }
  return out;
}
