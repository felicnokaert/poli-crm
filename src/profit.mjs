// Ganancia real (02/12, Felipe: «formular la ganancia real»). Lógica pura, sin pantalla.
// Por renglón de venta de Contabilium (contabilium_items, ya sin IVA y en USD en neto_usd):
//   ganancia = venta neta sin IVA − costo del producto − comisión del canal − envío que paga el vendedor.
// - Costo: el del sistema (v_costo_sku: compra > Contabilium > manual), por SKU, con packs armados (src/sku-cost.mjs).
//   Si se edita un costo, todo se recalcula solo (no se guarda nada calculado).
// - Mercado Libre: comisión y envío con el % REAL de los últimos 30 días de cada SKU (ml_item_economics: sale_fee y
//   envío medido) sobre la venta del período; si el SKU no tiene medida, el % de todas las cuentas. Es un estimado.
// - Shopify: comisión de cobro solo si se carga (shopifyFee); hoy 0. Directa: 0.
// - El renglón «IMPUESTO INTERNO» de las COT no es venta (isInternalTaxLine). Las notas de crédito restan (signo).
// - Lo que no tiene costo, o tiene un costo que no cierra (más del doble de lo vendido o 11 veces menos), NO entra en
//   la ganancia: se cuenta aparte para que se vea cuánto falta. Nunca se cuenta como 0.
import { isInternalTaxLine } from './tax-lines.mjs';
import { isDraftComprobante } from './contabilium-draft.mjs';
import { costForItem, normSku, skusOfItem } from './sku-cost.mjs';
import { canalOf, CANALES, companyName } from './gerencia-model.mjs';

const round2 = (value) => Math.round((Number(value) || 0) * 100) / 100;
// Un costo «no cierra» si es más del doble de lo vendido o lo vendido es más de 11 veces el costo (casi siempre un
// costo por kilo contra una venta por unidad, un servicio como «Mano de obra» o un costo en otra moneda).
export const COST_CHECK = { maxCostOverSale: 2, maxSaleOverCost: 11 };

/** % de comisión y de envío de Mercado Libre por SKU, con lo vendido en 30 días (ml_item_economics + ml_items). */
export function mlRates({ economics = [], items = [] } = {}) {
  const skusById = new Map(items.map((item) => [String(item.id), skusOfItem(item)]));
  const acc = new Map();
  const all = { revenue: 0, fees: 0, shipRevenue: 0, ship: 0 };
  for (const row of economics) {
    const revenue = Number(row.revenue_30d) || 0;
    if (!(revenue > 0)) continue;
    const fees = Number(row.fees_30d) || 0;
    const measured = row.shipping_per_unit != null && Number(row.units_30d) > 0;
    const ship = measured ? Number(row.shipping_per_unit) * Number(row.units_30d) : 0;
    all.revenue += revenue; all.fees += fees;
    if (measured) { all.shipRevenue += revenue; all.ship += ship; }
    for (const sku of skusById.get(String(row.id)) || []) {
      const entry = acc.get(sku) || { revenue: 0, fees: 0, shipRevenue: 0, ship: 0 };
      entry.revenue += revenue; entry.fees += fees;
      if (measured) { entry.shipRevenue += revenue; entry.ship += ship; }
      acc.set(sku, entry);
    }
  }
  const overall = { fee: all.revenue ? all.fees / all.revenue : null, ship: all.shipRevenue ? all.ship / all.shipRevenue : null };
  const bySku = new Map([...acc].map(([sku, entry]) => [sku, { fee: entry.fees / entry.revenue, ship: entry.shipRevenue ? entry.ship / entry.shipRevenue : overall.ship }]));
  return { bySku, overall };
}

// Costo por unidad en USD (sin IVA). ARS ÷ dólar BNA; sin dólar no hay costo.
function unitCostUsd(cost, rate) {
  if (!cost) return null;
  if (cost.usd != null) return Number(cost.usd);
  if (cost.ars != null) return rate > 0 ? Number(cost.ars) / rate : null;
  return null;
}

const empty = () => ({ venta: 0, ventaMedida: 0, costo: 0, comision: 0, envio: 0, ganancia: 0, sinCosto: 0, revisar: 0, productos: new Set(), productosSinCosto: new Set() });
function addTo(map, key, row, extra = {}) {
  if (!map.has(key)) map.set(key, { ...empty(), ...extra });
  addRow(map.get(key), row);
}
function addRow(entry, row) {
  entry.venta += row.venta;
  if (row.sku) entry.productos.add(row.sku);
  if (row.status === 'ok') {
    entry.ventaMedida += row.venta; entry.costo += row.costo; entry.comision += row.comision; entry.envio += row.envio; entry.ganancia += row.ganancia;
  } else if (row.status === 'revisar') entry.revisar += row.venta;
  else { entry.sinCosto += row.venta; if (row.sku) entry.productosSinCosto.add(row.sku); }
}
function finish(entry) {
  return {
    ...entry,
    venta: round2(entry.venta), ventaMedida: round2(entry.ventaMedida), costo: round2(entry.costo), comision: round2(entry.comision), envio: round2(entry.envio), ganancia: round2(entry.ganancia),
    sinCosto: round2(entry.sinCosto), revisar: round2(entry.revisar),
    margen: entry.ventaMedida > 0 ? Math.round((entry.ganancia / entry.ventaMedida) * 1000) / 10 : null,
    cobertura: entry.venta !== 0 ? Math.round((entry.ventaMedida / entry.venta) * 100) : null,
    productos: entry.productos.size, productosSinCosto: entry.productosSinCosto.size,
  };
}

/**
 * comprobantes: los de loadPeriodSales (directos con `origen`, y los de Mercado Libre con canal 'ml').
 * items: renglones de contabilium_items. costs: Map SKU normalizado → { cost, currency, source } (v_costo_sku).
 * rate: dólar BNA. rates: mlRates(). families: Map SKU → familia del catálogo. shopifyFee: comisión de cobro (0 a 1).
 */
export function periodProfit({ comprobantes = [], items = [], costs = new Map(), rate = 0, rates = { bySku: new Map(), overall: {} }, families = new Map(), shopifyFee = 0 } = {}) {
  const linesOf = new Map();
  for (const item of items) {
    if (isInternalTaxLine(item)) continue;
    const key = `${item.company}|${item.comprobante_id}`;
    if (!linesOf.has(key)) linesOf.set(key, []);
    linesOf.get(key).push(item);
  }
  // 1) Se junta por canal + empresa + producto (el control de «costo que no cierra» se hace sobre el total del período).
  const groups = new Map();
  let sinDetalle = 0;
  for (const comp of comprobantes) {
    if (isDraftComprobante(comp)) continue;
    const lines = linesOf.get(`${comp.company}|${comp.id}`) || [];
    if (!lines.length) { sinDetalle += 1; continue; }
    for (const line of lines) {
      const canal = canalOf(comp, line);
      const sku = normSku(line.codigo);
      const key = `${canal}|${comp.company}|${sku || `sin-codigo:${String(line.nombre || '').trim().toLowerCase()}`}`;
      const sign = Number(line.signo) || 1;
      const entry = groups.get(key) || { canal, company: comp.company, sku, nombre: String(line.nombre || '').trim(), cantidad: 0, venta: 0 };
      entry.cantidad += sign * (Number(line.cantidad) || 0);
      entry.venta += sign * (Number(line.neto_usd) || 0);
      groups.set(key, entry);
    }
  }
  // 2) Costo, comisión y envío de cada grupo.
  const rows = [];
  for (const group of groups.values()) {
    const row = { ...group, venta: round2(group.venta), costoUnitario: null, costo: 0, comision: 0, envio: 0, ganancia: 0, status: 'ok', motivo: '', familia: families.get(group.sku) || 'Sin familia', estimado: false };
    if (!group.sku) { row.status = 'sin-costo'; row.motivo = 'Sin código en la factura'; rows.push(row); continue; }
    const found = costForItem({ sku: group.sku, title: group.nombre }, costs);
    const unit = unitCostUsd(found.cost, rate);
    if (unit == null) {
      row.status = 'sin-costo';
      row.motivo = found.cost ? 'Falta el dólar' : 'Sin costo en el sistema';
      rows.push(row); continue;
    }
    row.costoUnitario = round2(unit);
    row.costoFuente = found.cost?.source || 'contabilium';
    row.estimado = Boolean(found.cost?.estimated);
    const cost = unit * group.cantidad;
    const sale = group.venta;
    const absCost = Math.abs(cost); const absSale = Math.abs(sale);
    if (absSale < 0.01 || (absCost > 0.01 && Math.sign(cost) !== Math.sign(sale)) || absCost > COST_CHECK.maxCostOverSale * absSale || (absCost > 0 && absSale > COST_CHECK.maxSaleOverCost * absCost)) {
      row.status = 'revisar';
      row.motivo = absSale < 0.01 ? 'Vendido sin precio' : absCost > absSale ? 'El costo es más alto que lo vendido' : 'El costo parece muy bajo';
      row.costo = round2(cost);
      rows.push(row); continue;
    }
    let fee = 0; let ship = 0;
    if (group.canal === 'ml') {
      const own = rates.bySku?.get(group.sku);
      const feeRate = own?.fee ?? rates.overall?.fee ?? 0;
      const shipRate = own?.ship ?? rates.overall?.ship ?? 0;
      fee = sale * feeRate; ship = sale * shipRate;
      row.comisionMedida = own ? 'sku' : 'promedio';
    } else if (group.canal === 'shopify' && shopifyFee > 0) fee = sale * shopifyFee;
    row.costo = round2(cost); row.comision = round2(fee); row.envio = round2(ship);
    row.ganancia = round2(sale - cost - fee - ship);
    rows.push(row);
  }
  // 3) Totales por canal, empresa y familia.
  const byCanal = new Map(CANALES.map(([id, label]) => [id, { ...empty(), id, label }]));
  const byCompany = new Map();
  const byFamily = new Map();
  const total = empty();
  for (const row of rows) {
    addTo(byCanal, row.canal, row);
    addTo(byCompany, row.company, row, { id: row.company, label: companyName(row.company) });
    addTo(byFamily, row.familia, row, { id: row.familia, label: row.familia });
    addRow(total, row);
  }
  const sortByVenta = (list) => list.sort((a, b) => Math.abs(b.venta) - Math.abs(a.venta));
  const missing = sortByVenta(rows.filter((row) => row.status === 'sin-costo').map((row) => ({ ...row })));
  const review = sortByVenta(rows.filter((row) => row.status === 'revisar').map((row) => ({ ...row })));
  const skus = new Set(rows.filter((row) => row.sku).map((row) => row.sku));
  const skusSinCosto = new Set(rows.filter((row) => row.sku && row.status === 'sin-costo').map((row) => row.sku));
  return {
    rows,
    byCanal: [...byCanal.values()].map(finish),
    byCompany: sortByVenta([...byCompany.values()].map(finish)),
    byFamily: sortByVenta([...byFamily.values()].map(finish)),
    total: finish(total),
    missing, review,
    productos: { total: skus.size, conCosto: skus.size - skusSinCosto.size, sinCosto: skusSinCosto.size },
    sinDetalle,
    comisionMl: rates.overall || {},
  };
}

/** Índice de costos: filas de v_costo_sku ({ sku, costo, moneda, fuente }) o product_costs ({ sku, cost, currency, source }). */
export function costMap(rows = []) {
  return new Map(rows.map((row) => [normSku(row.sku), { cost: row.cost ?? row.costo, currency: row.currency ?? row.moneda, source: row.source ?? row.fuente }]));
}

/** SKU → familia del catálogo (catalog_variants + catalog_products). */
export function familyMap(variants = [], products = []) {
  const familyOf = new Map(products.map((product) => [String(product.id), String(product.family || '').trim()]));
  const out = new Map();
  for (const variant of variants) {
    const sku = normSku(variant.sku);
    const family = familyOf.get(String(variant.product_id));
    if (sku && family && !out.has(sku)) out.set(sku, family);
  }
  return out;
}
