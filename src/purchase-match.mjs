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
const bare = (code) => normCode(code).replace(/[^A-Z0-9]/g, '');

/** Parecido de dos códigos 0..1: el prefijo en común sobre el largo del más largo (BT0.3R300AL ≈ BT0.3R300B46). */
export function codeScore(a = '', b = '') {
  const left = bare(a);
  const right = bare(b);
  if (!left || !right) return 0;
  if (left === right) return 1;
  let common = 0;
  while (common < left.length && common < right.length && left[common] === right[common]) common += 1;
  return common >= 4 ? common / Math.max(left.length, right.length) : 0;
}

/**
 * 11/12 (Felipe y Diego): moneda e inteligencia de tipo de cambio. La orden puede estar en dólares y la factura en
 * pesos (UNIPLAST: «TC $1650.0 del día 9/12/26»). Devuelve el tipo de cambio a usar y de dónde salió:
 * el que trae la factura (lo leyó la IA), el de la orden o el que se pasa (dólar BNA de hoy, estimado).
 */
export function exchangeFor(order = {}, reading = {}, { tc = 0, fallback = 0 } = {}) {
  const from = String(reading.currency || '').toUpperCase();
  const to = String(order.currency || '').toUpperCase();
  if (!from || !to || from === to) return { rate: 1, source: '', convert: false };
  const options = [[Number(tc), 'a mano'], [Number(reading.exchangeRate), 'de la factura'], [Number(order.exchange_rate || order.tc), 'de la orden'], [Number(fallback), 'dólar BNA de hoy (estimado)']];
  const [rate, source] = options.find(([value]) => Number.isFinite(value) && value > 1) || [0, ''];
  return { rate, source, convert: rate > 0, from, to };
}

/** Precio de la factura pasado a la moneda de la orden. */
export function convertCost(cost, exchange = {}) {
  if (cost == null || cost === '' || !exchange.convert) return cost == null || cost === '' ? null : Number(cost);
  const value = Number(cost);
  if (!Number.isFinite(value)) return null;
  return exchange.from === 'ARS' && exchange.to === 'USD' ? value / exchange.rate : exchange.from === 'USD' && exchange.to === 'ARS' ? value * exchange.rate : value;
}

/**
 * Parecido de un renglón de la factura con uno de la orden cuando ni el código ni el nombre alcanzan (el proveedor
 * usa otros códigos): código parecido, mismo precio (ya en la moneda de la orden), nombre y cantidad parecida.
 */
export function lineScore(line = {}, item = {}, cost = null) {
  const code = codeScore(line.sku, item.sku);
  const itemCost = item.unit_cost == null || item.unit_cost === '' ? null : Number(item.unit_cost);
  const price = cost != null && itemCost != null && cost > 0 && itemCost > 0 ? (close(cost, itemCost, 0.02) ? 1 : close(cost, itemCost, 0.1) ? 0.5 : 0) : 0;
  const name = nameScore(line.name, item.name);
  const a = Number(line.quantity) || 0;
  const b = Number(item.quantity) || 0;
  const ratio = a > 0 && b > 0 ? Math.min(a, b) / Math.max(a, b) : 0;
  const qty = ratio >= 0.9 ? 1 : ratio >= 0.5 ? 0.5 : 0;
  return Math.round((0.4 * code + 0.35 * price + 0.15 * name + 0.1 * qty) * 100) / 100;
}

/**
 * order: {supplier, currency}; items: renglones de la orden; reading: lo que leyó la IA de la factura
 * ({supplier, currency, exchangeRate, number, total, items:[{sku,name,quantity,unit,unit_cost}]}); codes: filas de supplier_codes.
 * options: tc (a mano), fallbackRate (dólar BNA), links (Map índice del renglón de la factura → id del renglón de la orden,
 * lo que la persona eligió con «Es este»).
 */
export function compareInvoice(order = {}, items = [], reading = {}, codes = [], { priceTolerance = 0.01, tc = 0, fallbackRate = 0, links = null } = {}) {
  const map = codeMapFor(codes, order.supplier || reading.supplier);
  const exchange = exchangeFor(order, reading, { tc, fallback: fallbackRate });
  const free = new Set(items.map((item) => item.id));
  const byId = new Map(items.map((item) => [item.id, item]));
  const lines = (reading.items || []).map((line, index) => ({ ...line, index, cost: convertCost(line.unit_cost, exchange) }));
  const pairs = [];
  const pending = [];
  // 0) lo que eligió la persona («Es este»)
  for (const line of lines) {
    const id = links?.get?.(line.index);
    if (id && byId.has(id) && free.has(id)) { free.delete(id); pairs.push({ line, item: byId.get(id), by: 'manual' }); }
  }
  const taken = new Set(pairs.map((pair) => pair.line.index));
  // 1) código vinculado o SKU igual
  for (const line of lines) {
    if (taken.has(line.index)) continue;
    const code = normCode(line.sku);
    const mapped = code ? map.get(code) : null;
    const target = mapped ? normCode(mapped) : code;
    const item = target ? items.find((row) => free.has(row.id) && normCode(row.sku) === target) : null;
    if (item) { free.delete(item.id); pairs.push({ line, item, by: mapped ? 'codigo' : 'sku' }); }
    else pending.push(line);
  }
  // 2) y 3) nombre parecido, o (11/12) parecido por código, precio y cantidad cuando el proveedor usa otros códigos.
  // Se elige el mejor par primero; el nombre solo no alcanza si los precios difieren más de 10 % (BOTELLA 1/2 LT ≠ 1 LT).
  const priceConflict = (line, item) => { const a = line.cost; const b = item.unit_cost == null || item.unit_cost === '' ? null : Number(item.unit_cost); return a != null && b != null && a > 0 && b > 0 && !close(a, b, 0.1); };
  const candidates = [];
  for (const line of pending) for (const id of free) {
    const item = byId.get(id);
    const name = nameScore(line.name, item.name) >= 0.6 && !priceConflict(line, item);
    const score = lineScore(line, item, line.cost);
    if (name || score >= 0.45) candidates.push({ line, id, score: score + (name ? 0.2 : 0), by: name ? 'nombre' : 'parecido' });
  }
  candidates.sort((a, b) => b.score - a.score);
  const usedLines = new Set();
  for (const { line, id, score, by } of candidates) {
    if (usedLines.has(line.index) || !free.has(id)) continue;
    usedLines.add(line.index); free.delete(id);
    pairs.push({ line, item: byId.get(id), by, score });
  }
  // 4) 11/12: otra variante del mismo renglón (B2.5C12046N y B2.5C12046B, mismo precio): se suma a ese renglón.
  const extra = new Map();
  for (const line of lines) {
    if (pairs.some((pair) => pair.line.index === line.index)) continue;
    const cost = line.cost;
    const host = pairs.find((pair) => pair.line.sku && line.sku && codeScore(pair.line.sku, line.sku) >= 0.85 && (cost == null || pair.line.cost == null || close(cost, pair.line.cost, 0.02)) && Number(line.unit_cost) !== 0);
    if (!host) continue;
    if (!extra.has(host.line.index)) extra.set(host.line.index, []);
    extra.get(host.line.index).push(line);
  }
  const extraIndex = new Set([...extra.values()].flat().map((line) => line.index));
  const rows = pairs.map(({ line, item, by, score }) => {
    const issues = [];
    const ordered = Number(item.quantity) || 0;
    const variants = extra.get(line.index) || [];
    const billedOne = Number(line.quantity);
    const billed = Number.isFinite(billedOne) ? billedOne + variants.reduce((sum, row) => sum + (Number(row.quantity) || 0), 0) : billedOne;
    const orderCost = item.unit_cost == null ? null : Number(item.unit_cost);
    const billCost = line.cost;
    if (Number.isFinite(billed) && !close(ordered, billed, 0)) issues.push('cantidad');
    if (orderCost != null && billCost != null && !close(orderCost, billCost, priceTolerance)) issues.push('precio');
    if (by === 'nombre' || by === 'parecido') issues.push('vincular');
    const line2 = variants.length ? { ...line, quantity: billed, variants } : line;
    return { kind: issues.some((issue) => issue !== 'vincular') ? 'distinto' : by === 'nombre' || by === 'parecido' ? 'revisar' : 'ok', line: line2, item, by, score, issues, qtyDiff: Number.isFinite(billed) ? billed - ordered : null, costDiff: orderCost != null && billCost != null ? billCost - orderCost : null };
  });
  for (const line of lines) {
    if (pairs.some((pair) => pair.line.index === line.index) || extraIndex.has(line.index)) continue;
    // Sugerencias: los 3 renglones de la orden más parecidos (aunque ya estén emparejados) para «Es este».
    const suggestions = items.map((item) => ({ id: item.id, sku: item.sku || '', name: item.name || '', score: lineScore(line, item, line.cost) })).filter((row) => row.score >= 0.15).sort((a, b) => b.score - a.score).slice(0, 3);
    rows.push({ kind: 'no-pedido', line, item: null, by: null, issues: ['no-pedido'], free: Number(line.unit_cost) === 0, suggestions });
  }
  for (const id of free) rows.push({ kind: 'falta', line: null, item: byId.get(id), by: null, issues: ['falta'] });
  const order_total = items.reduce((sum, item) => sum + (Number(item.quantity) || 0) * (Number(item.unit_cost) || 0), 0);
  const lines_total = lines.reduce((sum, line) => sum + (Number(line.quantity) || 0) * (Number(line.unit_cost) || 0), 0);
  const warnings = [];
  const notes = [];
  if (order.currency && reading.currency && order.currency !== reading.currency) {
    if (exchange.convert) notes.push(`La orden está en ${order.currency === 'USD' ? 'dólares' : 'pesos'} y la factura en ${reading.currency === 'USD' ? 'dólares' : 'pesos'}: los precios se pasaron con TC ${exchange.rate.toLocaleString('es-AR')} (${exchange.source}).`);
    else warnings.push(`La orden está en ${order.currency} y la factura en ${reading.currency}: los precios no se pueden comparar tal cual (falta el tipo de cambio).`);
  }
  if (order.supplier && reading.supplier && supplierKey(order.supplier) !== supplierKey(reading.supplier) && nameScore(order.supplier, reading.supplier) < 0.5) warnings.push(`El proveedor de la orden («${order.supplier}») no parece el de la factura («${reading.supplier}»).`);
  const counts = rows.reduce((acc, row) => { acc[row.kind] = (acc[row.kind] || 0) + 1; return acc; }, {});
  const matches = !warnings.length && rows.every((row) => row.kind === 'ok' || (row.kind === 'no-pedido' && row.free));
  const rank = { ok: 0, revisar: 1, distinto: 2, 'no-pedido': 3, falta: 4 };
  rows.sort((a, b) => rank[b.kind] - rank[a.kind]);
  return { rows, counts, matches, warnings, notes, exchange, orderTotal: order_total, invoiceTotal: reading.total ?? lines_total, linesTotal: lines_total };
}

/** Texto corto de lo que no coincide (para el historial de la orden). */
export function differenceSummary(result) {
  const parts = [];
  for (const row of result.rows) {
    const name = row.item?.sku || row.item?.name || row.line?.sku || row.line?.name || '';
    if (row.kind === 'falta') parts.push(`${name}: no vino en la factura`);
    else if (row.kind === 'no-pedido') parts.push(`${name}: ${row.free ? 'vino sin cargo sin estar en la orden' : 'facturado sin estar en la orden'}`);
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
    if (!['nombre', 'parecido', 'manual'].includes(row.by) || !row.line?.sku || !row.item?.sku) continue;
    if (normCode(row.line.sku) === normCode(row.item.sku)) continue;
    for (const code of [row.line.sku, ...(row.line.variants || []).map((variant) => variant.sku)].filter(Boolean)) {
      if (!out.some((item) => normCode(item.code) === normCode(code))) out.push({ code, sku: row.item.sku, name: row.item.name || '' });
    }
  }
  return out;
}
