// 01/12 (Felipe, Stock unificado): precios y costo por SKU para la hoja y el panel de cada fila. Misma regla que
// Productos: todo en USD; lo que está en pesos se divide por el dólar BNA (nunca pesos × dólar). Lógica pura.
import { currentListPrices } from './assistant-prices.mjs';

const norm = (sku) => String(sku || '').trim().toUpperCase();
const round2 = (value) => (value == null || !Number.isFinite(value) ? null : Math.round(value * 100) / 100);
const toUsd = (amount, currency, rate) => (currency === 'USD' ? amount : rate ? amount / rate : null);

/**
 * variants [{id, sku, name}], prices (variant_prices), lists (price_lists), costs (product_costs con detail),
 * unique (v_costo_sku: el costo que manda), rate (dólar BNA), today 'AAAA-MM-DD'
 * → Map SKU → { variantId, tiers:[{list, wholesale, from, to, gross, currency, usd}], minorista, mayorista, contabilium, cost, margen }
 */
export function pricesBySku({ variants = [], prices = [], lists = [], costs = [], unique = null, rate = 0, today = '' } = {}) {
  const out = new Map();
  const entry = (sku) => { const key = norm(sku); if (!out.has(key)) out.set(key, { tiers: [], minorista: null, mayorista: null, contabilium: null, cost: null, margen: null }); return out.get(key); };
  for (const { variant, rows } of currentListPrices({ variants, prices, lists, today })) {
    const row = entry(variant.sku);
    row.variantId = variant.id;
    row.tiers = rows.map((tier) => ({ list: tier.list, wholesale: tier.wholesale, from: tier.from, to: tier.to, gross: tier.gross, currency: tier.currency, vat: tier.vat, usd: round2(toUsd(tier.gross, tier.currency, rate)) }));
    const retail = row.tiers.find((tier) => !tier.wholesale && tier.from <= 1) || row.tiers.find((tier) => !tier.wholesale) || null;
    const wholesale = row.tiers.find((tier) => tier.wholesale) || null;
    row.minorista = retail ? { usd: retail.usd, gross: retail.gross, currency: retail.currency, vat: retail.vat } : null;
    row.mayorista = wholesale ? { usd: wholesale.usd, gross: wholesale.gross, currency: wholesale.currency, from: wholesale.from } : null;
  }
  for (const variant of variants) if (variant.sku && !out.has(norm(variant.sku))) entry(variant.sku).variantId = variant.id;
  const uniqueBy = unique ? new Map(unique.map((row) => [norm(row.sku), row])) : null;
  for (const cost of costs) {
    const row = out.get(norm(cost.sku)) || (uniqueBy ? null : entry(cost.sku));
    if (!row) continue;
    const final = Number(cost.detail?.precioFinal) || Number(cost.detail?.precio) || 0;
    // El precio de venta de Contabilium siempre está en pesos (01/12).
    if (final > 0 && cost.source === 'contabilium') row.contabilium = { ars: Math.round(final), usd: round2(rate ? final / rate : null) };
    if (!uniqueBy) {
      const amount = Number(cost.cost);
      if (amount > 0) row.cost = { usd: round2(toUsd(amount, cost.currency === 'ARS' ? 'ARS' : 'USD', rate)), source: cost.source || '', at: cost.updated_at || '', by: cost.updated_by || '' };
    }
  }
  if (uniqueBy) {
    const meta = new Map(costs.map((row) => [norm(row.sku), row]));
    for (const [sku, row] of uniqueBy) {
      const amount = Number(row.costo);
      if (!(amount > 0)) continue;
      const target = out.get(sku) || entry(sku);
      const extra = meta.get(sku) || {};
      target.cost = { usd: round2(toUsd(amount, row.moneda === 'ARS' ? 'ARS' : 'USD', rate)), source: row.fuente || '', at: extra.updated_at || '', by: extra.updated_by || '' };
    }
  }
  // Margen sobre el precio minorista sin IVA.
  for (const row of out.values()) {
    if (!row.cost?.usd || !row.minorista?.usd) continue;
    const neto = row.minorista.usd / (1 + (Number(row.minorista.vat) || 0.21));
    row.margen = neto > 0 ? Math.round(((neto - row.cost.usd) / neto) * 100) : null;
  }
  return out;
}

export const COST_SOURCE = { compra: 'orden de compra', contabilium: 'Contabilium', manual: 'cargado a mano' };
