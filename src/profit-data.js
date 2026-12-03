// Lecturas de «Ganancia» (Gerencia, 02/12). Solo lee: ventas del período (las mismas de Gerencia → Ventas), costos del
// sistema (v_costo_sku), % real de comisión y envío de Mercado Libre, familias del catálogo y el dólar BNA.
import { loadPeriodSales } from "./gerencia-data.js";
import { readPages, remember } from "./read-pages.mjs";
import { costMap, familyMap, mlRates, periodProfit } from "./profit.mjs";
import { normSku } from "./sku-cost.mjs";
import { markedNonProducts } from "./non-product.mjs";

const TTL = 5 * 60 * 1000;

export async function loadDollarRate() {
  try {
    const response = await fetch("/api/dolar");
    if (!response.ok) return 0;
    const body = await response.json();
    return Number(body?.rate) > 0 ? Number(body.rate) : 0;
  } catch { return 0; }
}

// Lo que no depende del período (costos, comisión de ML, familias): se comparte unos minutos.
export const loadProfitBase = (supabase) => remember("ganancia:base", async () => {
  const safe = (promise, fallback) => Promise.resolve(promise).then((value) => value, () => fallback);
  const [costRows, economics, mlItems, variants, products, rate, stockConfig] = await Promise.all([
    safe(readPages(() => supabase.from("v_costo_sku").select("sku,costo,moneda,fuente").order("sku")), null)
      .then((rows) => rows || safe(readPages(() => supabase.from("product_costs").select("sku,cost,currency,source").order("sku")), [])),
    safe(readPages(() => supabase.from("ml_item_economics").select("id,units_30d,revenue_30d,fees_30d,shipping_per_unit").order("id")), []),
    safe(readPages(() => supabase.from("ml_items").select("id,sku,variation_skus").order("id")), []),
    safe(readPages(() => supabase.from("catalog_variants").select("sku,product_id").order("id")), []),
    safe(readPages(() => supabase.from("catalog_products").select("id,family").order("id")), []),
    loadDollarRate(),
    // 03/12: familia y «No es producto» cargados en Stock → Clasificar.
    safe(readPages(() => supabase.from("stock_sku_config").select("sku,familia,tipo").order("sku")), []),
  ]);
  const stockFamilies = new Map((stockConfig || []).filter((row) => row.familia).map((row) => [normSku(row.sku), String(row.familia).trim()]));
  return { costs: costMap(costRows || []), rates: mlRates({ economics, items: mlItems }), families: familyMap(variants, products), rate, costRows: (costRows || []).length, stockFamilies, marked: markedNonProducts(stockConfig || []) };
}, { ttlMs: TTL });

/** Ganancia bruta de un período (USD sin IVA). */
export async function loadProfit(supabase, { from, to }) {
  const [sales, base] = await Promise.all([loadPeriodSales(supabase, { from, to }), loadProfitBase(supabase)]);
  return { ...periodProfit({ comprobantes: sales.comprobantes, items: sales.items, costs: base.costs, rate: base.rate, rates: base.rates, families: base.families, stockFamilies: base.stockFamilies, marked: base.marked }), rate: base.rate, costRows: base.costRows };
}
