// Compras → «Importación» (7/12): lecturas (solo SELECT) para completar solas las solicitudes (src/purchase-import.mjs).
// La lista se guarda por el servidor (action 'compras-importacion'). Cada fuente que falla deja su parte vacía y la
// pantalla lo dice. try/await (nunca .catch sobre consultas de Supabase).
import { adminFetch } from "./admin-api.mjs";
import { loadPurchaseNeedsData } from "./purchase-needs-data.js";
import { bestListingBySku, normSku, salesLastDays } from "./purchase-import.mjs";

export async function importCall(body, fetcher = adminFetch) {
  const response = await fetcher({ action: "compras-importacion", ...body });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.error) throw new Error(data.error || `HTTP ${response.status}`);
  return data;
}

const ML_COLUMNS = "id,title,permalink,status,sold_quantity,picture_url,thumbnail,sku,variation_skus";
const chunks = (list, size) => { const out = []; for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size)); return out; };

async function safe(label, load, fallback, problems) {
  try { return await load(); }
  catch (failure) { problems.push(`${label}: ${failure?.message || failure}`); return fallback; }
}

/** Catálogo del cotizador por SKU: nombre (producto · variante) y foto. Map SKU → { name, photo }. */
async function loadCatalog(supabase, skus) {
  const out = new Map();
  if (!skus.length) return out;
  const variants = [];
  for (const part of chunks(skus, 150)) {
    const { data, error } = await supabase.from("catalog_variants").select("sku,name,product_id").in("sku", part);
    if (error) throw error;
    variants.push(...(data || []));
  }
  const ids = [...new Set(variants.map((row) => row.product_id).filter(Boolean))];
  const products = new Map();
  const photos = new Map();
  for (const part of chunks(ids, 150)) {
    const [{ data: prod }, { data: pics }] = await Promise.all([
      supabase.from("catalog_products").select("id,name").in("id", part),
      supabase.from("catalog_product_photos").select("product_id,url").in("product_id", part),
    ]);
    for (const row of prod || []) products.set(row.id, row.name || "");
    for (const row of pics || []) if (row.url) photos.set(row.product_id, row.url);
  }
  for (const variant of variants) {
    const base = products.get(variant.product_id) || "";
    const name = base && !String(variant.name || "").toLowerCase().includes(base.toLowerCase()) ? `${base} · ${variant.name || ""}`.trim() : variant.name || base;
    out.set(normSku(variant.sku), { name, photo: photos.get(variant.product_id) || "" });
  }
  return out;
}

/** Nuestras publicaciones de ML por SKU (la que más vende) y las pegadas por ID. */
async function loadMl(supabase, skus, ids) {
  const bySku = [];
  for (const part of chunks(skus, 150)) {
    const { data, error } = await supabase.from("ml_items").select(ML_COLUMNS).in("sku", part).limit(2000);
    if (error) throw error;
    bySku.push(...(data || []));
  }
  const byId = new Map();
  for (const part of chunks(ids, 150)) {
    const { data, error } = await supabase.from("ml_items").select(ML_COLUMNS).in("id", part);
    if (error) throw error;
    for (const row of data || []) byId.set(row.id, row);
  }
  return { bestBySku: bestListingBySku([...bySku, ...byId.values()]), mlById: byId };
}

async function loadReceptions(supabase, orderIds) {
  if (!orderIds.length) return [];
  const { data, error } = await supabase.from("purchase_order_events").select("order_id,kind,detail,at").eq("kind", "recibida").in("order_id", orderIds).order("at").limit(2000);
  if (error) throw error;
  return data || [];
}

/**
 * Todo lo que se completa solo para la lista. needs: los datos de «Qué comprar» (se leen una vez y quedan en memoria).
 * Devuelve { catalogBySku, bestBySku, mlById, stock, sales30, needsData, events, problems }.
 */
export async function loadImportEnrichment(supabase, requests = [], { needsData = null } = {}) {
  const problems = [];
  const skus = [...new Set(requests.map((row) => normSku(row.sku)).filter(Boolean))];
  const ids = [...new Set(requests.map((row) => row.mlId).filter((id) => /^MLA\d+$/.test(String(id || ""))))];
  const orderIds = [...new Set(requests.map((row) => row.orderId).filter(Boolean))];
  const [catalogBySku, ml, events, needs] = await Promise.all([
    safe("Catálogo del cotizador", () => loadCatalog(supabase, skus), new Map(), problems),
    safe("Publicaciones de Mercado Libre", () => loadMl(supabase, skus, ids), { bestBySku: new Map(), mlById: new Map() }, problems),
    safe("Recepciones de las órdenes", () => loadReceptions(supabase, orderIds), [], problems),
    needsData ? needsData : safe("Ventas y stock (Qué comprar)", () => loadPurchaseNeedsData(supabase), null, problems),
  ]);
  // Si el SKU no estaba escrito pero salió de nuestra publicación pegada, también buscamos su catálogo.
  const extra = [...ml.mlById.values()].map((item) => normSku(item.sku)).filter((sku) => sku && !catalogBySku.has(sku));
  if (extra.length) {
    const more = await safe("Catálogo del cotizador", () => loadCatalog(supabase, extra), new Map(), problems);
    for (const [sku, value] of more) catalogBySku.set(sku, value);
  }
  return {
    catalogBySku, ...ml, events, needsData: needs,
    stock: needs?.contabilium || new Map(),
    sales30: salesLastDays(needs?.lines || []),
    problems: [...problems, ...(needs?.problems || [])],
  };
}
