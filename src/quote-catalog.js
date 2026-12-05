// Búsqueda en el catálogo y precio de lista por renglón (lo usan Presupuestos, el presupuesto de obra, Precios,
// el motor de precios y Compras). Antes vivía en QuoteBuilder.jsx (sigue reexportado desde ahí).
import { currentListPrices } from "./assistant-prices.mjs";
import { channelRefs } from "./quote-model.mjs";

const today = () => new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10);
const plain = (value) => String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

export async function searchVariants(supabase, text) {
  const words = plain(text).split(/[^a-z0-9.-]+/).filter((word) => word.length > 1).slice(0, 3);
  if (!words.length) return [];
  let query = supabase.from("catalog_variants").select("id,sku,name,product_id,unit,attributes").eq("active", true);
  for (const word of words) query = query.or(`name.ilike.%${word}%,sku.ilike.%${word}%`);
  let { data: variants } = await query.limit(20);
  if (!variants?.length) {
    let products = supabase.from("catalog_products").select("id");
    for (const word of words) products = products.ilike("name", `%${word}%`);
    const { data } = await products.limit(10);
    if (data?.length) ({ data: variants } = await supabase.from("catalog_variants").select("id,sku,name,product_id,unit,attributes").eq("active", true).in("product_id", data.map((row) => row.id)).limit(20));
  }
  if (!variants?.length) return [];
  const { data: products } = await supabase.from("catalog_products").select("id,name,brand,family").in("id", [...new Set(variants.map((variant) => variant.product_id))]);
  const byId = new Map((products || []).map((product) => [product.id, product]));
  return variants.map((variant) => {
    const product = byId.get(variant.product_id) || {};
    const base = product.name || "";
    return { ...variant, brand: product.brand || "", family: product.family || "", name: base && !plain(variant.name).includes(plain(base)) ? `${base} · ${variant.name}` : variant.name };
  });
}

export async function loadLineData(supabase, variant, lists) {
  const [prices, photo, ml, shop] = await Promise.all([
    supabase.from("variant_prices").select("price_list_id,variant_id,min_quantity,max_quantity,amount,status").eq("variant_id", variant.id),
    supabase.from("catalog_product_photos").select("url").eq("product_id", variant.product_id).limit(1),
    variant.sku ? supabase.from("ml_items").select("title,permalink,status,price,sold_quantity,sku,variation_skus").eq("sku", variant.sku).limit(20) : { data: [] },
    variant.sku ? supabase.from("shopify_variants").select("sku,price,compare_at_price").eq("sku", variant.sku).limit(5) : { data: [] },
  ]);
  const [entry] = currentListPrices({ variants: [variant], prices: prices.data || [], lists, today: today() });
  return { rows: entry?.rows || [], photo: photo.data?.[0]?.url || "", refs: channelRefs(variant.sku, { mlItems: ml.data || [], shopVariants: shop.data || [] }) };
}

// Filas de precio de lista por SKU exacto (para los materiales del presupuesto de obra). { SKU: { variant, rows } }.
export async function loadSkuRows(supabase, skus = [], lists = []) {
  const list = [...new Set(skus.map((sku) => String(sku || "").trim().toUpperCase()).filter(Boolean))];
  if (!supabase || !list.length) return {};
  const out = {};
  try {
    const { data: variants, error } = await supabase.from("catalog_variants").select("id,sku,name,product_id,unit,attributes").eq("active", true).in("sku", list);
    if (error) throw error;
    const done = await Promise.all((variants || []).map(async (variant) => {
      try { return [String(variant.sku).toUpperCase(), { variant, ...(await loadLineData(supabase, variant, lists)) }]; } catch { return null; }
    }));
    for (const entry of done) if (entry) out[entry[0]] = entry[1];
  } catch { /* sin catálogo: quedan sin precio y se cargan a mano */ }
  return out;
}
