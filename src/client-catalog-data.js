// 9/12: lecturas del «Catálogo para clientes» (Vender → Presupuestos). Las mismas tablas que Presupuestos: catálogo,
// listas vigentes, precios confirmados y fotos. Solo lee; nada de costos. Queda en memoria 10 minutos.
import { readPages } from "./read-pages.mjs";
import { buildClientCatalog } from "./client-catalog.mjs";
import { loadDollar } from "./product-hub-data.js";
import { PHOTO_BUCKET } from "./stock-photos.mjs";

const today = () => new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10);
let cache = null;

export async function loadClientCatalog(supabase, { fresh = false } = {}) {
  if (!fresh && cache && Date.now() - cache.at < 10 * 60000) return cache.data;
  const [products, variants, prices, listsRes, photos, dollar] = await Promise.all([
    readPages(() => supabase.from("catalog_products").select("id,name,brand,family,subfamily,status,photo_path").order("id")),
    readPages(() => supabase.from("catalog_variants").select("id,sku,name,product_id,attributes,active").eq("active", true).order("id")),
    readPages(() => supabase.from("variant_prices").select("id,price_list_id,variant_id,min_quantity,max_quantity,amount,status").eq("status", "confirmado").order("id")),
    supabase.from("price_lists").select("id,name,currency,vat_rate,valid_from,valid_until,status"),
    readPages(() => supabase.from("catalog_product_photos").select("product_id,url").order("product_id")).catch(() => []),
    loadDollar().catch(() => null),
  ]);
  const photoUrl = (path) => supabase.storage.from(PHOTO_BUCKET).getPublicUrl(path).data.publicUrl;
  const catalog = buildClientCatalog({ products, variants, prices, lists: listsRes?.data || [], photos, today: today(), photoUrl });
  const data = { ...catalog, dollar };
  cache = { at: Date.now(), data };
  return data;
}
