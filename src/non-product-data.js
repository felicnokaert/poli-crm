// SKU marcados como «No es producto» en Stock → Clasificar (stock_sku_config.tipo = 'no_producto'). Se lee una vez y
// queda 10 minutos en memoria. Si la base todavía no tiene ese valor (migración 20261203_gerencia_rapida.sql), vacío.
import { remember, forget } from "./read-pages.mjs";
import { markedNonProducts } from "./non-product.mjs";

export const loadNonProductMarks = (supabase) => remember("no-producto", async () => {
  if (!supabase?.from) return new Set();
  try {
    const { data, error } = await supabase.from("stock_sku_config").select("sku,tipo").eq("tipo", "no_producto");
    return error ? new Set() : markedNonProducts(data || []);
  } catch { return new Set(); }
}, { ttlMs: 10 * 60 * 1000 });
export const forgetNonProductMarks = () => forget("no-producto");
