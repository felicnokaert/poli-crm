// Lectura para el control de precios (Productos y alertas): lista minorista de la app, precio de Contabilium por empresa,
// Mercado Libre (activas, con los SKU de las variantes) y Shopify.
import { controlPrecios } from "./precio-control.mjs";

async function readAll(build, limit = 20000) {
  const out = [];
  for (let from = 0; from < limit; from += 1000) {
    const { data, error } = await build().range(from, from + 999);
    if (error) throw error;
    out.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  return out;
}

export async function loadControlPrecios(supabase, rate = 0) {
  const [lista, precios, ml, shopify] = await Promise.all([
    readAll(() => supabase.from("v_precio_minorista").select("sku,nombre,precio_final_usd").order("sku")),
    readAll(() => supabase.from("contabilium_precios").select("sku,company,precio_final").order("sku")).catch(() => []),
    readAll(() => supabase.from("ml_items").select("sku,variation_skus,price,status").eq("status", "active").order("id")).catch(() => []),
    readAll(() => supabase.from("shopify_variants").select("sku,price").not("sku", "is", null).order("id")).catch(() => []),
  ]);
  const mlRows = ml.flatMap((row) => [row.sku, ...(Array.isArray(row.variation_skus) ? row.variation_skus : [])].filter(Boolean).map((sku) => ({ sku, price: row.price, status: row.status })));
  return controlPrecios({ lista, contabilium: precios, ml: mlRows, shopify, rate });
}
