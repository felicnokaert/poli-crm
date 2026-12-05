// Costos por SKU en un solo lugar (29/11). Fuentes, en orden: la última compra recibida con costo ('compra') o lo
// cargado a mano ('manual') > Contabilium (CostoInterno, copia diaria) > kit armado en Dosificado (suma de sus
// componentes por kilo). Lógica pura; la lectura está en ProductCosts.jsx.
import { normCode } from './quote-stock.mjs';

/** Kilos de una unidad de venta según el SKU o el nombre («-100G» = 0,1 kg, «1KG», «X 20 KG»); null si no se sabe. */
export function kgPerUnit(sku = '', name = '') {
  const text = `${sku} ${name}`.toUpperCase().replace(',', '.');
  const kg = text.match(/(\d+(?:\.\d+)?)\s*(KG|KILOS?|K)\b/);
  if (kg) return Number(kg[1]) || null;
  const g = text.match(/(\d+(?:\.\d+)?)\s*(G|GR|GRS|GRAMOS)\b/);
  if (g) return (Number(g[1]) || 0) / 1000 || null;
  return null;
}

const toUsd = (cost, currency, rate) => (currency === 'ARS' ? (rate > 0 ? cost / rate : null) : cost);

/** Mapa SKU normalizado → fila de product_costs. */
export function costIndex(rows = []) {
  const map = new Map();
  for (const row of rows) map.set(normCode(row.sku), { ...row, cost: Number(row.cost) });
  return map;
}

/**
 * Costo de un kit de Dosificado: Σ kg del componente × costo por kg del componente. El costo por kg sale del costo de la
 * unidad dividido los kilos que trae (por el SKU o el nombre); si no se sabe, se asume que el costo ya es por kilo y
 * queda marcado como «estimado». Todo en USD (lo que está en pesos se pasa con el dólar del día).
 */
export function kitCost(kit = {}, costs = new Map(), { rate = 0 } = {}) {
  const parts = [];
  let total = 0;
  let estimated = false;
  const missing = [];
  for (const component of Array.isArray(kit.componentes) ? kit.componentes : []) {
    const kg = Number(component.kg) || 0;
    const cost = costs.get(normCode(component.sku));
    if (!cost || !kg) { missing.push(component.sku); continue; }
    const usd = toUsd(cost.cost, cost.currency, rate);
    if (usd == null) { missing.push(component.sku); continue; }
    const perUnitKg = kgPerUnit(component.sku, cost.name || component.descripcion);
    if (!perUnitKg) estimated = true;
    const perKg = usd / (perUnitKg || 1);
    const amount = perKg * kg;
    total += amount;
    parts.push({ sku: component.sku, name: component.descripcion || cost.name || component.sku, kg, perKg, amount, source: cost.source });
  }
  return { cost: missing.length ? null : total, partial: total, parts, missing, estimated };
}

/** Costo en USD de un SKU (o null), con su fuente. Los kits se calculan si no tienen costo propio. */
export function costOf(sku, { costs = new Map(), kits = new Map(), rate = 0 } = {}) {
  const key = normCode(sku);
  const own = costs.get(key);
  if (own) {
    const usd = toUsd(own.cost, own.currency, rate);
    if (usd != null) return { usd, source: own.source, currency: own.currency, original: own.cost, at: own.updated_at };
  }
  const kit = kits.get(key);
  if (kit) {
    const result = kitCost(kit, costs, { rate });
    if (result.cost != null) return { usd: result.cost, source: 'kit', estimated: result.estimated, parts: result.parts };
    return { usd: null, source: 'kit', missing: result.missing, parts: result.parts };
  }
  return null;
}

export const SOURCE_LABEL = { compra: 'Última compra', manual: 'Cargado a mano', contabilium: 'Contabilium', kit: 'Kit (Dosificado)' };

/**
 * Fila de costo de compra para guardar al recibir una orden (solo si el renglón tiene SKU y costo).
 * real (07/12, opcional): { cost, detail } con el COSTO REAL (neto + lo no recuperable, sin el IVA que es crédito
 * fiscal; src/cost-taxes.mjs). Sin real, queda como siempre: el costo c/u de la orden (neto sin IVA).
 */
export function purchaseCostRow(item = {}, order = {}, who = '', real = null) {
  const sku = normCode(item.sku);
  const neto = Number(item.unit_cost);
  if (!sku || !Number.isFinite(neto) || neto <= 0) return null;
  const useReal = real && Number.isFinite(Number(real.cost)) && Number(real.cost) > 0;
  const cost = useReal ? Number(real.cost) : neto;
  const detail = { orden: order.number || '', proveedor: order.supplier || '', unidad: item.unit || '', ...(useReal ? { costo_real: true, impuestos: real.detail || {} } : {}) };
  return { sku, name: item.name || '', cost, currency: order.currency === 'ARS' ? 'ARS' : 'USD', source: 'compra', company: order.company || '', detail, updated_by: who || '', updated_at: new Date().toISOString() };
}
