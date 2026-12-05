// Compras → «Qué comprar» (7/12, Felipe: «un MRP mejor que el de Odoo, NetSuite o MRPeasy»). Lógica pura, sin base ni
// pantalla. Por SKU:
//   demanda = ventas REALES de Contabilium (renglones de FC, COT y NC; las ventas de Mercado Libre ya se facturan en
//             Contabilium desde nov-2025, canal 'ml', así que NO se suman aparte para no contarlas dos veces),
//             ponderada (últimos 90 días pesan más que los 180) y con estacionalidad si hay 12+ meses de historia estable;
//             los picos de una sola venta grande se recortan para no inflar el pedido;
//           + material que piden los trabajos abiertos de Producción (receta de cada carrozado);
//           + los componentes de los kits de Dosificado que se venden (el kit se arma, lo que se compra es el químico);
//   menos stock (Contabilium; si allá está negativo, el conteo del depósito) y lo ya pedido (órdenes de compra abiertas);
//   con el plazo REAL de cada proveedor (pedido → primera recepción) y, si no hay, la demora cargada en Clasificar,
//   la entrega que prometió el proveedor o 15 días.
// Da punto de pedido, cantidad sugerida (redondeada al bulto: unidades por caja de Clasificar o el que se repite en
// las compras), días de cobertura y urgencia. Agrupa por proveedor para armar la orden de compra BORRADOR. También
// mide qué tan bien pronosticó el mes pasado (pronóstico vs. real) contra un promedio simple de 90 días.
// Solo propone: nunca le manda nada a un proveedor.
import { normCode } from './quote-stock.mjs';
import { isNotProduct } from './stock-sheet.mjs';
import { supplierKey } from './purchase-match.mjs';
import { isOpen } from './purchase-orders.mjs';

const DAY = 86400000;
export const DEFAULTS = {
  fallbackLeadDays: 15, // sin ningún dato del proveedor ni del SKU
  reviewDays: 30, // cada cuánto se vuelve a pedir (lo que tiene que cubrir el pedido además del plazo)
  serviceZ: 1.65, // 95 % de las veces no falta (stock de seguridad)
  weight90: 0.6, // peso de los últimos 90 días contra los 180
  spikeShare: 0.4, // un solo día con más del 40 % de lo vendido en 180 días (con 4+ días de venta) es un pico
  seasonMin: 0.5,
  seasonMax: 2,
};
export const URGENCY = [
  ['rojo', 'Se acaba antes de que llegue'],
  ['naranja', 'Pedir ya'],
  ['verde', 'Cubierto'],
  ['revisar', 'Revisar el stock'],
];
export const urgencyLabel = (id) => URGENCY.find(([key]) => key === id)?.[1] || id;
const RANK = { rojo: 0, naranja: 1, revisar: 2, verde: 3 };

export const arToday = (now = Date.now()) => new Date(now - 3 * 3600000).toISOString().slice(0, 10);
const dayIndex = (day) => Math.floor(Date.parse(`${String(day).slice(0, 10)}T12:00:00Z`) / DAY);
const dayOf = (index) => new Date(index * DAY + 12 * 3600000).toISOString().slice(0, 10);
const round = (value, digits = 1) => { const f = 10 ** digits; return Math.round((Number(value) || 0) * f) / f; };
const num = (value) => (value === '' || value == null || !Number.isFinite(Number(value)) ? null : Number(value));
const median = (list) => {
  const sorted = list.filter(Number.isFinite).sort((a, b) => a - b);
  if (!sorted.length) return null;
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};

/**
 * Renglones de Contabilium → unidades por SKU y por día. lines: [{ codigo, fecha, cantidad, signo, tipo, nombre }].
 * FC y COT suman; NC/NCT restan (signo). Sin código o con nombre de no-producto (mano de obra, envío…) no cuenta.
 * Devuelve Map normCode → Map(dayIndex → unidades).
 */
export function dailyUnits(lines = []) {
  const out = new Map();
  for (const line of lines) {
    const code = normCode(line?.codigo);
    if (!code || !line.fecha || (line.nombre && isNotProduct(line.nombre))) continue;
    const qty = Number(line.cantidad) || 0;
    if (!qty) continue;
    const sign = Number(line.signo) || (/^NC/i.test(String(line.tipo || '')) ? -1 : 1);
    const units = Math.abs(qty) * (sign < 0 ? -1 : 1);
    const day = dayIndex(line.fecha);
    if (!out.has(code)) out.set(code, new Map());
    const days = out.get(code);
    days.set(day, (days.get(day) || 0) + units);
  }
  return out;
}

/**
 * Kits de Dosificado: la venta del kit pasa a ser demanda de sus componentes (kits: [{ sku, componentes: [{sku, kg}] }]).
 * Devuelve { daily, kitCodes } con los kits sacados (se arman, no se compran) y sus componentes sumados.
 */
export function explodeKits(daily = new Map(), kits = []) {
  const recipe = new Map();
  for (const kit of kits) {
    const code = normCode(kit?.sku);
    const parts = (Array.isArray(kit?.componentes) ? kit.componentes : [])
      .map((part) => ({ sku: normCode(part?.sku), qty: num(part?.kg ?? part?.cantidad ?? part?.qty) }))
      .filter((part) => part.sku && part.qty > 0 && part.sku !== code);
    if (code && parts.length) recipe.set(code, parts);
  }
  if (!recipe.size) return { daily, kitCodes: new Set(), fromKits: new Map() };
  const out = new Map([...daily].map(([code, days]) => [code, new Map(days)]));
  const kitCodes = new Set();
  const fromKits = new Map(); // componente → kits que lo usan
  for (const [code, parts] of recipe) {
    const days = out.get(code);
    if (!days) continue;
    kitCodes.add(code);
    out.delete(code);
    for (const part of parts) {
      if (!out.has(part.sku)) out.set(part.sku, new Map());
      const target = out.get(part.sku);
      for (const [day, units] of days) target.set(day, (target.get(day) || 0) + units * part.qty);
      if (!fromKits.has(part.sku)) fromKits.set(part.sku, new Set());
      fromKits.get(part.sku).add(code);
    }
  }
  return { daily: out, kitCodes, fromKits };
}

const sumRange = (days, from, to) => { let total = 0; for (const [day, units] of days) if (day >= from && day < to) total += units; return total; };

/**
 * Pronóstico de UN SKU a la fecha `asOf` (día AAAA-MM-DD, excluido) con lo vendido antes.
 * horizon = días que tiene que cubrir (plazo + revisión) para la estacionalidad.
 * Devuelve { rate (u/día), rate90, rate180, simple90, sigmaWeek, season, spike, age, units90, units180, units365 }.
 */
export function forecastDays(days = new Map(), asOf, { horizon = 45, options = {} } = {}) {
  const o = { ...DEFAULTS, ...options };
  const end = dayIndex(asOf);
  const sold = [...days].filter(([day, units]) => day < end && units > 0).map(([day]) => day);
  const first = sold.length ? Math.min(...sold) : null;
  const age = first == null ? 0 : end - first;
  // Picos: en los últimos 180 días, un día que solo él es más del 40 % del total se recorta al segundo día más alto.
  const window180 = [...days].filter(([day]) => day >= end - 180 && day < end);
  const positive = window180.filter(([, units]) => units > 0).sort((a, b) => b[1] - a[1]);
  const total180 = window180.reduce((acc, [, units]) => acc + units, 0);
  let spike = null;
  let adjusted = days;
  if (positive.length >= 4 && total180 > 0 && positive[0][1] > o.spikeShare * total180) {
    const [spikeDay, spikeUnits] = positive[0];
    const capped = positive[1][1];
    adjusted = new Map(days);
    adjusted.set(spikeDay, capped);
    spike = { day: dayOf(spikeDay), units: round(spikeUnits), countedAs: round(capped) };
  }
  const units90 = sumRange(adjusted, end - 90, end);
  const units180 = sumRange(adjusted, end - 180, end);
  const units365 = sumRange(days, end - 365, end);
  const d90 = Math.max(14, Math.min(90, age || 90));
  const d180 = Math.max(14, Math.min(180, age || 180));
  const rate90 = Math.max(0, units90 / d90);
  const rate180 = Math.max(0, units180 / d180);
  const base = o.weight90 * rate90 + (1 - o.weight90) * rate180;
  // Estacionalidad: solo con 12+ meses y venta estable (9 de los últimos 12 meses con venta, 24+ unidades al año).
  let season = null;
  if (age >= 365 && units365 >= 24) {
    let monthsWithSales = 0;
    for (let m = 0; m < 12; m += 1) if (sumRange(days, end - 365 + m * 30.4, end - 365 + (m + 1) * 30.4) > 0) monthsWithSales += 1;
    if (monthsWithSales >= 9) {
      const h = Math.max(30, horizon);
      const lastYear = sumRange(days, end - 365, end - 365 + h) / h;
      const yearAvg = units365 / 365;
      if (yearAvg > 0) season = round(Math.min(o.seasonMax, Math.max(o.seasonMin, lastYear / yearAvg)), 2);
    }
  }
  // Variabilidad semanal (26 semanas) para el stock de seguridad.
  const weeks = [];
  for (let w = 0; w < 26; w += 1) weeks.push(Math.max(0, sumRange(adjusted, end - (w + 1) * 7, end - w * 7)));
  const usedWeeks = age ? weeks.slice(0, Math.max(2, Math.min(26, Math.ceil(age / 7)))) : weeks;
  const mean = usedWeeks.reduce((a, b) => a + b, 0) / usedWeeks.length;
  const sigmaWeek = Math.sqrt(usedWeeks.reduce((acc, value) => acc + (value - mean) ** 2, 0) / Math.max(1, usedWeeks.length - 1));
  return {
    rate: base * (season || 1), rate90, rate180, simple90: Math.max(0, sumRange(days, end - 90, end) / 90),
    sigmaWeek, season, spike, age, units90, units180, units365,
  };
}

/** Plazo de entrega: SKU (demora de Clasificar) → medido con las órdenes → prometido por el proveedor → por defecto. */
export function leadTimeFor({ skuDays = null, supplier = null, fallback = DEFAULTS.fallbackLeadDays } = {}) {
  if (num(skuDays) > 0) return { days: num(skuDays), source: 'demora cargada en Stock → Clasificar' };
  if (supplier?.leadDays != null && supplier.leadSamples > 0) return { days: Math.max(1, supplier.leadDays), source: `medido en ${supplier.leadSamples} ${supplier.leadSamples === 1 ? 'compra' : 'compras'}` };
  const promised = num(supplier?.profile?.entrega_dias);
  if (promised > 0) return { days: promised, source: 'lo que promete el proveedor (sin medir)' };
  return { days: fallback, source: `estimado (${fallback} días: sin compras medidas)` };
}

const gcd = (a, b) => (b ? gcd(b, a % b) : a);
/** Bulto que se repite en las compras: el máximo común divisor de las cantidades pedidas (si es 2 o más). */
export function inferPack(quantities = []) {
  const list = quantities.map(Number).filter((value) => value > 0);
  if (list.length < 2 || list.some((value) => !Number.isInteger(value))) return null;
  const pack = list.reduce((acc, value) => gcd(acc, value));
  return pack >= 2 ? pack : null;
}

/** Redondea hacia arriba al bulto y respeta el mínimo. */
export function roundToPack(qty, { pack = null, min = null } = {}) {
  let value = Math.max(0, Number(qty) || 0);
  if (!value) return 0;
  if (num(min) > 0) value = Math.max(value, num(min));
  if (num(pack) > 0) return Math.ceil(value / num(pack) - 1e-9) * num(pack);
  return Math.ceil(value - 1e-9);
}

/**
 * Proveedor de cada SKU según las compras hechas (el último al que se le compró manda) y las cantidades pedidas.
 * Devuelve Map normCode → { key, name, quantities: [], lastDay, lastCost, currency }.
 */
export function suppliersBySku(orders = [], items = []) {
  const bought = new Set(['pedida', 'en_camino', 'recibida_parcial', 'recibida']);
  const byId = new Map(orders.filter((order) => !order?.is_test && bought.has(order.status) && supplierKey(order.supplier)).map((order) => [order.id, order]));
  const out = new Map();
  for (const item of items) {
    const order = byId.get(item.order_id);
    const code = normCode(item.sku);
    if (!order || !code) continue;
    const day = String(order.ordered_at || order.created_at || '').slice(0, 10);
    const key = supplierKey(order.supplier);
    const current = out.get(code);
    const entry = current && current.key === key ? current : (!current || day >= current.lastDay ? { key, name: String(order.supplier).trim(), quantities: [], lastDay: '', lastCost: null, currency: order.currency === 'ARS' ? 'ARS' : 'USD' } : null);
    if (!entry) continue; // compra vieja a otro proveedor: manda el más reciente
    entry.quantities.push(Number(item.quantity) || 0);
    if (day >= entry.lastDay) {
      entry.lastDay = day;
      const cost = num(item.unit_cost);
      if (cost != null) { entry.lastCost = cost; entry.currency = order.currency === 'ARS' ? 'ARS' : 'USD'; }
    }
    out.set(code, entry);
  }
  return out;
}

/**
 * Material que piden los trabajos ABIERTOS de Producción (en espera o en curso). recipeOf(orden) → items [{ sku, cantidad,
 * label, unidad }] (computeRecipe de produccion.mjs con la configuración). Sin SKU configurado el material no se cuenta
 * (queda en `withoutSku` para avisarlo). Devuelve { bySku: Map code → { qty, jobs: [] }, withoutSku: [labels], jobs }.
 */
export function productionDemand(ordenes = [], recipeOf = () => null) {
  const bySku = new Map();
  const withoutSku = new Set();
  let jobs = 0;
  for (const orden of ordenes) {
    if (orden?.estado !== 'espera' && orden?.estado !== 'en_curso') continue;
    let recipe = null;
    try { recipe = recipeOf(orden); } catch { recipe = null; }
    const items = Array.isArray(recipe?.items) ? recipe.items : [];
    if (!items.length) continue;
    jobs += 1;
    for (const item of items) {
      const qty = Number(item.cantidad) || 0;
      if (qty <= 0) continue;
      const code = normCode(item.sku);
      if (!code) { withoutSku.add(item.label || item.id); continue; }
      const current = bySku.get(code) || { qty: 0, jobs: [], name: item.label || '', unit: item.unidad || '' };
      current.qty += qty;
      current.jobs.push(orden.numero ? `#${orden.numero}` : orden.cliente || '');
      bySku.set(code, current);
    }
  }
  return { bySku, withoutSku: [...withoutSku], jobs };
}

/**
 * Stock disponible de un SKU: Contabilium (V. Domínico + Mar del Plata + general). Si allá está negativo o falta y hay
 * conteo del depósito, manda el conteo (en kilos si se contó por tambor con capacidad).
 */
export function stockFor(code, { contabilium = new Map(), counts = new Map() } = {}) {
  const cb = contabilium.get(code);
  const cbTotal = cb ? (cb.vd || 0) + (cb.mdq || 0) + (cb.gen || 0) : null;
  const counted = counts.get(code);
  if (cbTotal != null && cbTotal >= 0) return { qty: cbTotal, source: 'Contabilium' };
  if (counted != null) return { qty: Math.max(0, counted), source: cbTotal != null ? 'conteo (Contabilium está negativo)' : 'conteo del depósito' };
  if (cbTotal != null) return { qty: 0, source: 'Contabilium negativo', unreliable: true };
  return { qty: 0, source: 'sin dato de stock', unreliable: true, missing: true };
}

/**
 * La lista de «Qué comprar». Entradas:
 *  lines: renglones de Contabilium (ver dailyUnits); names: Map code → { name, rubro };
 *  contabilium: stockMap de quote-stock; counts: Map code → cantidad contada (opcional);
 *  incoming: incomingByCode de purchase-orders; orders/items: órdenes de compra (para el proveedor y el bulto);
 *  book: libreta de proveedores (buildSupplierBook: plazo medido y condiciones); skuConfig: Map code → stock_sku_config
 *  (demora_dias, unidades_por_caja, stock_minimo); kits: Dosificado; production: productionDemand(…).
 */
export function buildNeeds({
  lines = [], names = new Map(), contabilium = new Map(), counts = new Map(), incoming = new Map(),
  orders = [], items = [], book = [], skuConfig = new Map(), kits = [], production = null, today = arToday(), options = {},
} = {}) {
  const o = { ...DEFAULTS, ...options };
  const { daily, kitCodes, fromKits } = explodeKits(dailyUnits(lines), kits);
  const bySku = suppliersBySku(orders, items);
  const bookByKey = new Map(book.map((supplier) => [supplier.key, supplier]));
  const prod = production?.bySku || new Map();
  const codes = new Set([...daily.keys(), ...prod.keys()]);
  const rows = [];
  for (const code of codes) {
    if (kitCodes.has(code)) continue;
    const meta = names.get(code) || {};
    if (meta.name && isNotProduct(meta.name)) continue;
    const config = skuConfig.get(code) || {};
    const supplierHit = bySku.get(code) || null;
    const supplier = supplierHit ? bookByKey.get(supplierHit.key) || { key: supplierHit.key, name: supplierHit.name } : null;
    const lead = leadTimeFor({ skuDays: config.demora_dias, supplier, fallback: o.fallbackLeadDays });
    const horizon = lead.days + o.reviewDays;
    const forecast = forecastDays(daily.get(code) || new Map(), today, { horizon, options: o });
    const productionQty = prod.get(code)?.qty || 0;
    if (forecast.rate <= 0 && !productionQty) continue; // no se vende ni se usa: no hay nada que comprar
    const stock = stockFor(code, { contabilium, counts });
    const coming = incoming.get(code) || null;
    const incomingQty = coming?.qty || 0;
    const daily_ = forecast.rate;
    const safetyCalc = o.serviceZ * forecast.sigmaWeek * Math.sqrt(lead.days / 7);
    const minimum = num(config.stock_minimo);
    const safety = Math.max(safetyCalc, minimum || 0);
    const reorderPoint = daily_ * lead.days + safety + productionQty;
    const position = stock.qty + incomingQty;
    const free = position - productionQty; // lo que queda para vender después de separar lo de Producción
    const coverDays = daily_ > 0 ? Math.max(0, Math.floor(free / daily_)) : (free >= 0 ? null : 0);
    const target = daily_ * (lead.days + o.reviewDays) + safety + productionQty;
    const needed = position < reorderPoint ? Math.max(0, target - position) : 0;
    const pack = num(config.unidades_por_caja) > 1 ? num(config.unidades_por_caja) : supplierHit ? inferPack(supplierHit.quantities) : null;
    const suggested = needed > 0 ? roundToPack(needed, { pack }) : 0;
    let urgency;
    if (stock.unreliable) urgency = 'revisar';
    else if (free < daily_ * lead.days || (daily_ <= 0 && free < 0)) urgency = 'rojo';
    else if (position < reorderPoint) urgency = 'naranja';
    else urgency = 'verde';
    const stockoutDay = daily_ > 0 ? dayOf(dayIndex(today) + Math.max(0, Math.floor((stock.qty - productionQty) / daily_))) : null;
    const arrivalDay = dayOf(dayIndex(today) + lead.days);
    rows.push({
      code, name: meta.name || prod.get(code)?.name || '', rubro: meta.rubro || '',
      perDay: round(daily_, 3), perMonth: round(daily_ * 30), rate90: round(forecast.rate90 * 30), rate180: round(forecast.rate180 * 30),
      season: forecast.season, spike: forecast.spike, newProduct: forecast.age > 0 && forecast.age < 90,
      fromKits: fromKits.has(code) ? [...fromKits.get(code)] : [],
      production: productionQty ? { qty: round(productionQty, 2), jobs: prod.get(code).jobs } : null,
      stock: round(stock.qty, 2), stockSource: stock.source, unreliable: Boolean(stock.unreliable), stockMissing: Boolean(stock.missing),
      incoming: round(incomingQty, 2), incomingOrders: coming?.orders || [], incomingEta: coming?.eta || '',
      leadDays: lead.days, leadSource: lead.source,
      safety: round(safety, 1), safetySource: minimum && minimum >= safetyCalc ? 'stock mínimo de Clasificar' : 'variación de las ventas (95 %)',
      reorderPoint: round(reorderPoint, 1), coverDays, stockoutDay, arrivalDay,
      needed: round(needed, 1), suggested, pack, packSource: num(config.unidades_por_caja) > 1 ? 'unidades por caja (Clasificar)' : pack ? 'el bulto que se repite en las compras' : '',
      supplierKey: supplier?.key || '', supplierName: supplier?.name || supplierHit?.name || '',
      lastCost: supplierHit?.lastCost ?? null, currency: supplierHit?.currency || 'USD',
      urgency,
    });
  }
  return rows.sort((a, b) => RANK[a.urgency] - RANK[b.urgency] || (a.coverDays ?? 1e9) - (b.coverDays ?? 1e9) || b.perMonth - a.perMonth);
}

/** Agrupa por proveedor lo que hay que pedir (sugerido > 0 y stock confiable). Sin proveedor conocido van juntos en «Sin proveedor». */
export function groupBySupplier(rows = [], book = []) {
  const profiles = new Map(book.map((supplier) => [supplier.key, supplier]));
  const groups = new Map();
  for (const row of rows) {
    if (!(row.suggested > 0) || row.urgency === 'revisar') continue; // con el stock dudoso no se arma la orden
    const key = row.supplierKey || '';
    if (!groups.has(key)) {
      const supplier = profiles.get(key);
      groups.set(key, { key, name: row.supplierName || (key ? key : 'Sin proveedor asignado'), rows: [], red: 0, totals: {}, minimo: supplier?.profile?.minimo || '', conditions: supplier?.profile || null });
    }
    const group = groups.get(key);
    group.rows.push(row);
    if (row.urgency === 'rojo') group.red += 1;
    if (row.lastCost != null) group.totals[row.currency] = (group.totals[row.currency] || 0) + row.lastCost * row.suggested;
  }
  return [...groups.values()].sort((a, b) => (a.key ? 0 : 1) - (b.key ? 0 : 1) || b.red - a.red || b.rows.length - a.rows.length);
}

/** Orden de compra BORRADOR para un grupo: cabecera + renglones (para createOrder/addItem de purchase-store). */
export function draftOrder(group = {}, { today = arToday() } = {}) {
  const rows = (group.rows || []).filter((row) => row.suggested > 0);
  return {
    fields: {
      status: 'borrador', depot: 'vd', supplier: group.key ? group.name : '', currency: rows.find((row) => row.lastCost != null)?.currency || 'USD',
      notes: `Armada desde «Qué comprar» el ${today.slice(8, 10)}/${today.slice(5, 7)} (pronóstico de ventas, stock y lo ya pedido). Revisá cantidades y precios antes de mandarla: la app no le envía nada al proveedor.`,
    },
    items: rows.map((row) => ({ sku: row.code, name: row.name || row.code, unit: '', quantity: row.suggested, unit_cost: row.lastCost })),
  };
}

/**
 * ¿Qué tan bien pronostica? Toma el último mes completo antes de `today`: pronóstico hecho el día 1 con lo vendido
 * antes (método de la pantalla) contra lo que se vendió de verdad, y lo mismo con un promedio simple de 90 días.
 * Mide en unidades sobre los SKU que se vendieron en los 180 días previos o en el mes. WAPE = Σ|pronóstico − real| / Σ real.
 */
export function forecastAccuracy(lines = [], { today = arToday(), kits = [], options = {} } = {}) {
  const { daily, kitCodes } = explodeKits(dailyUnits(lines), kits);
  const [year, month] = today.slice(0, 7).split('-').map(Number);
  const start = `${month === 1 ? year - 1 : year}-${String(month === 1 ? 12 : month - 1).padStart(2, '0')}-01`;
  const end = `${today.slice(0, 7)}-01`;
  const from = dayIndex(start);
  const to = dayIndex(end);
  const length = to - from;
  let real = 0; let errWeighted = 0; let errSimple = 0; let biasWeighted = 0; let skus = 0;
  const misses = [];
  for (const [code, days] of daily) {
    if (kitCodes.has(code)) continue;
    const actual = Math.max(0, sumRange(days, from, to));
    const forecast = forecastDays(days, start, { horizon: length, options });
    const predicted = forecast.rate * length;
    const simple = forecast.simple90 * length;
    if (predicted <= 0 && actual <= 0) continue;
    skus += 1;
    real += actual;
    errWeighted += Math.abs(predicted - actual);
    errSimple += Math.abs(simple - actual);
    biasWeighted += predicted - actual;
    misses.push({ code, predicted: round(predicted), actual: round(actual), diff: round(predicted - actual) });
  }
  const pct = (value) => (real > 0 ? Math.round(value * 100) : null);
  return {
    month: start.slice(0, 7), skus, real: round(real),
    wape: pct(errWeighted / real), wapeSimple: pct(errSimple / real),
    accuracy: real > 0 ? Math.max(0, 100 - Math.round((errWeighted / real) * 100)) : null,
    bias: pct(biasWeighted / real),
    misses: misses.sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff)).slice(0, 10),
  };
}

/** Lo que falta saber para que la cuenta sea mejor (para mostrarlo en la pantalla, sin vueltas). */
export function missingData(rows = [], { production = null, book = [] } = {}) {
  const withNeed = rows.filter((row) => row.suggested > 0 || row.urgency === 'rojo');
  const notes = [];
  const noSupplier = withNeed.filter((row) => !row.supplierKey).length;
  if (noSupplier) notes.push(`${noSupplier} ${noSupplier === 1 ? 'producto' : 'productos'} para pedir sin proveedor: todavía no hay órdenes de compra de ese SKU (cargalas al pedir y se aprende solo).`);
  const guessedLead = withNeed.filter((row) => row.leadSource.startsWith('estimado')).length;
  if (guessedLead) notes.push(`${guessedLead} con plazo estimado: falta medirlo (pedido → recepción en las órdenes) o cargar la demora en Stock → Clasificar.`);
  const noPack = withNeed.filter((row) => !row.pack).length;
  if (noPack) notes.push(`${noPack} sin bulto conocido: se redondea a la unidad (cargá «unidades por caja» en Clasificar).`);
  const unreliable = rows.filter((row) => row.unreliable).length;
  if (unreliable) notes.push(`${unreliable} con stock dudoso (Contabilium negativo o sin dato y sin conteo): se marcan «Revisar el stock».`);
  if (production?.withoutSku?.length) notes.push(`Producción: materiales sin SKU configurado (${production.withoutSku.join(', ')}); cargalo en Producción → Políticas y ajustes para que se sumen.`);
  if (!book.some((supplier) => supplier.leadSamples > 0)) notes.push('Ningún proveedor tiene plazo medido todavía (hace falta recibir mercadería desde las órdenes).');
  return notes;
}

/** ¿Entra en «Para pedir»? Sugerido > 0 con el stock confiable (los de stock dudoso se revisan primero). */
export const toOrder = (row) => row.suggested > 0 && row.urgency !== 'revisar';

export const openOrders = (orders = []) => orders.filter((order) => isOpen(order) && !order.is_test);
