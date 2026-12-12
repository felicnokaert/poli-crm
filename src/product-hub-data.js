import { currentListPrices } from "./assistant-prices.mjs";
import { readPaged } from "./ml-improve-data.js";
import { retailPrice } from "./ml-economics-view.mjs";
import { buildProductHub, conteoStockBySku, normSku } from "./product-hub.mjs";
import { latestCounts, pivotStock, stockNow } from "./stock-model.mjs";
import { conteoDb } from "./logistica/conteo-db.js";
import { withContabiliumPrices } from "./contabilium-precios.mjs";
import { isUnreviewedPhoto } from "./stock-photos.mjs";
import { contabiliumBySku, contabiliumInfo } from "./sku-compare.mjs";

// 20/11: todo lo que necesita Productos (y el asistente) en una sola lectura. Solo lee.
const ITEM_COLUMNS = "id,seller_id,title,permalink,status,price,listing_type,category_id,sold_quantity,available_quantity,visits_7d,visits_30d,thumbnail,picture_url,sku,variation_skus";
const today = () => new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10);

const safe = (promise, fallback) => promise.then((value) => value, () => fallback);

export async function loadDollar(http = typeof fetch === "function" ? fetch : null) {
  if (!http) return null;
  try {
    const response = await http("/api/dolar");
    if (!response.ok) return null;
    const body = await response.json();
    return Number(body?.rate) > 0 ? { rate: Number(body.rate), source: body.source || "BNA", date: body.quotationDate || null } : null;
  } catch {
    return null;
  }
}

// 01/12 (Felipe: «tarda mucho en cargar»): los precios de lista se leen en paralelo con todo lo demás (antes, 11 tandas
// en fila después de la primera lectura).
function listPricesFrom(variants, prices, lists) {
  const out = {};
  for (const entry of currentListPrices({ variants, prices, lists: lists || [], today: today() })) {
    const row = retailPrice(entry);
    if (row) out[normSku(entry.variant.sku)] = row;
  }
  return out;
}

// Kits de Dosificado (base de la app de conteo): qué trae cada combo. Si no responde, la ficha sale sin componentes.
export async function loadKits() {
  try {
    const result = await Promise.race([conteoDb().from("dosif_catalogo").select("sku,descripcion,componentes").eq("tipo", "kit").eq("activo", true), new Promise((resolve) => setTimeout(() => resolve({ data: [] }), 8000))]);
    return Array.isArray(result?.data) ? result.data : [];
  } catch { return []; }
}

// Primera tanda: lo que hace falta para ver la lista. Segunda tanda (extras): calidad, catálogo de ML, preguntas,
// tendencias y nombres de cuenta, que se suman después sin frenar la pantalla.
export async function fetchHubBase(supabase, { http } = {}) {
  const [rawCosts, skuCosts, items, economics, shopVariants, shopProducts, variants, photos, products, prices, lists, dollar] = await Promise.all([
    safe(readPaged(() => supabase.from("product_costs").select("sku,name,cost,currency,source,detail").order("sku")), []),
    // 1/12 (contrato): el costo sale de v_costo_sku; product_costs queda para el precio de Contabilium (detail).
    safe(readPaged(() => supabase.from("v_costo_sku").select("sku,costo,moneda,fuente").order("sku")), null),
    readPaged(() => supabase.from("ml_items").select(ITEM_COLUMNS).eq("status", "active").order("id")),
    safe(readPaged(() => supabase.from("ml_item_economics").select("id,units_30d,revenue_30d,fees_30d,shipping_per_unit").order("id")), []),
    safe(readPaged(() => supabase.from("shopify_variants").select("id,product_id,sku,price,compare_at_price,inventory_quantity,inventory_policy,weight_grams").order("id")), []),
    safe(readPaged(() => supabase.from("shopify_products").select("id,title,status,online_url").order("id")), []),
    safe(readPaged(() => supabase.from("catalog_variants").select("id,sku,name,product_id,active").eq("active", true).order("id")), []),
    safe(readPaged(() => supabase.from("catalog_product_photos").select("product_id,url,approved_by").order("product_id")), []),
    safe(readPaged(() => supabase.from("catalog_products").select("id,photo_path,status").order("id")), []),
    safe(readPaged(() => supabase.from("variant_prices").select("price_list_id,variant_id,min_quantity,max_quantity,amount,status").order("id")), []),
    safe(Promise.resolve(supabase.from("price_lists").select("id,name,currency,vat_rate,valid_from,valid_until,status")).then(({ data }) => data || []), []),
    loadDollar(http),
  ]);
  // 02/12 (seguridad): quien no ve costos recibe product_costs vacío; el precio de Contabilium le llega aparte (sin costo).
  const withPrices = await withContabiliumPrices(rawCosts, () => readPaged(() => supabase.rpc("contabilium_precios_sku").order("sku")));
  return { rawCosts: withPrices, skuCosts, items, economics, shopVariants, shopProducts, variants, photos, products, prices, lists, dollar };
}

// 02/12 (velocidad): de las tendencias solo se usa la foto MÁS NUEVA de cada categoría, pero se bajaba el historial
// entero con todas las palabras (1,4 MB). Ahora se mira primero qué fechas hacen falta (liviano) y se traen solo esas.
export async function latestTrends(supabase) {
  const index = await readPaged(() => supabase.from("ml_trends").select("category_id,taken_on").order("taken_on", { ascending: false }));
  const newest = new Map();
  for (const row of index) if (!newest.has(row.category_id)) newest.set(row.category_id, row.taken_on);
  const days = [...new Set(newest.values())].filter(Boolean);
  if (!days.length) return [];
  const rows = await readPaged(() => supabase.from("ml_trends").select("category_id,taken_on,keywords").in("taken_on", days).order("taken_on", { ascending: false }));
  return rows.filter((row) => newest.get(row.category_id) === row.taken_on);
}

export async function fetchHubExtras(supabase) {
  const [health, catalog, questions, trendRows, names] = await Promise.all([
    safe(readPaged(() => supabase.from("ml_item_health").select("id,quality_level,quality_score,px_color").order("id")), []),
    safe(readPaged(() => supabase.from("ml_catalog_status").select("item_id,status,winner_is_ours,price_to_win,winner_price,winner_nickname").order("item_id")), []),
    safe(readPaged(() => supabase.from("ml_questions").select("item_id").order("id")), []),
    safe(latestTrends(supabase), []),
    safe(supabase.rpc("ml_account_names"), { data: [] }),
  ]);
  return { health, catalog, questions, trendRows, names };
}

// 11/12 (Felipe: «sumale lo de Contabilium a todo»): catálogo (nombre por empresa), stock por empresa y depósito y ventas
// de 30/90 días por código, en UNA lectura compartida en paralelo con lo demás. Las ventas salen de la vista agregada
// contabilium_ventas_por_codigo (≈1 s, 1.700 filas): nunca se bajan los renglones. Si algo falla, sigue sin eso.
export async function loadContabiliumSku(supabase) {
  const [precios, stock, sales] = await Promise.all([
    safe(readPaged(() => supabase.from("contabilium_precios").select("sku,company,nombre").order("sku").order("company")), []),
    safe(Promise.resolve(supabase.from("crm_system_status").select("detail").eq("key", "contabilium-stock").maybeSingle()).then(({ data }) => data?.detail || null), null),
    safe(readPaged(() => supabase.from("contabilium_ventas_por_codigo").select("codigo,nombre,unidades_1m,unidades_3m,ultima_venta,empresas").order("codigo")), []),
  ]);
  const stockAt = Object.values(stock?.companies || {}).map((company) => company?.at || "").sort().pop() || "";
  const map = contabiliumBySku({ precios, stockDetail: stock, sales });
  return { map, stockAt, ok: map.size > 0 };
}

export function buildHubData(base, extras = null) {
  const { rawCosts, skuCosts, items, economics, shopVariants, shopProducts, variants, photos, products, prices, lists, dollar } = base;
  const { health = [], catalog = [], questions = [], trendRows = [], names = { data: [] } } = extras || {};
  const costByKey = skuCosts ? new Map(skuCosts.map((row) => [String(row.sku || "").trim().toUpperCase(), row])) : null;
  const costs = rawCosts.map((row) => {
    if (!costByKey) return row;
    const unique = costByKey.get(String(row.sku || "").trim().toUpperCase());
    return { ...row, cost: unique ? unique.costo : null, currency: unique ? unique.moneda : row.currency, costSource: unique ? unique.fuente : "" };
  });
  const rawKeys = new Set(rawCosts.map((row) => String(row.sku || "").trim().toUpperCase()));
  if (costByKey) for (const [key, unique] of costByKey) if (!rawKeys.has(key)) costs.push({ sku: unique.sku, cost: unique.costo, currency: unique.moneda, costSource: unique.fuente, detail: null });
  const variantIds = new Set(variants.map((variant) => variant.id));
  const listPrices = variants.length ? listPricesFrom(variants, prices.filter((row) => variantIds.has(row.variant_id)), lists) : {};
  const byId = (rows, key = "id") => Object.fromEntries(rows.map((row) => [row[key], row]));
  const questionCounts = {};
  for (const row of questions) questionCounts[row.item_id] = (questionCounts[row.item_id] || 0) + 1;
  const trends = {};
  for (const row of trendRows) if (!trends[row.category_id]) trends[row.category_id] = Array.isArray(row.keywords) ? row.keywords : [];
  const productById = byId(products);
  const photoByProduct = {};
  const photoReview = {};
  for (const row of photos) {
    if (!photoByProduct[row.product_id]) photoByProduct[row.product_id] = row.url;
    // Las que subió Claude o se sacaron desde Stock (6/12), para que Felipe las revise.
    if (isUnreviewedPhoto(row.approved_by)) photoReview[row.product_id] = true;
  }
  // Los productos con foto propia (photo_path) cuentan como «con foto» aunque acá no se muestre la imagen.
  for (const product of products) if (!photoByProduct[product.id] && String(product.photo_path || "").trim()) photoByProduct[product.id] = "propia";
  const liveVariants = variants.filter((variant) => productById[variant.product_id]?.status !== "excluido");
  const shopProductById = byId(shopProducts);
  const shopify = shopVariants.map((variant) => ({ ...variant, status: shopProductById[variant.product_id]?.status || "", title: shopProductById[variant.product_id]?.title || "", url: shopProductById[variant.product_id]?.online_url || "" }));
  const nickname = Object.fromEntries((names?.data || []).map((row) => [row.seller_id, row.nickname]));
  const rows = buildProductHub({
    variants: liveVariants, listPrices, photos: photoByProduct, photoReview, items,
    economics: byId(economics), health: byId(health), catalog: byId(catalog, "item_id"),
    questions: questionCounts, shopify, trends, nickname, dollar: dollar?.rate || null,
    costs,
  });
  const cb = extras?.cb || null;
  if (cb?.map) for (const row of rows) row.cb = contabiliumInfo(cb.map.get(row.sku));
  // `raw`: lo ya bajado que otras partes de la pantalla reutilizan (control de precios) en vez de pedirlo de nuevo.
  return { rows, dollar, accounts: names?.data || [], complete: Boolean(extras), contabilium: cb, raw: { ml: items, shopify: shopVariants } };
}

// Lo último que se leyó queda en memoria mientras la app está abierta: volver a Productos es instantáneo.
let cache = null;
export const cachedHub = (maxAgeMs = 10 * 60000) => (cache && Date.now() - cache.at < maxAgeMs ? cache.data : null);

export async function loadProductHub(supabase, { http, onBase } = {}) {
  const extrasPromise = fetchHubExtras(supabase);
  const cbPromise = loadContabiliumSku(supabase).catch(() => null);
  const base = await fetchHubBase(supabase, { http });
  if (onBase) onBase(buildHubData(base));
  const [extras, cb] = await Promise.all([extrasPromise, cbPromise]);
  const data = buildHubData(base, { ...extras, cb });
  cache = { at: Date.now(), data };
  return data;
}

// 6/12: stock CONTADO por SKU (app de conteo: último conteo de Villa Domínico y de Mar del Plata). Solo lectura; si la
// base de conteo no responde, Productos sigue sin las columnas de stock.
export async function loadConteoStock() {
  try {
    const result = await Promise.race([conteoDb().from("kv_store").select("key,value").like("key", "log:%"), new Promise((resolve) => setTimeout(() => resolve({ data: null }), 12000))]);
    if (!Array.isArray(result?.data)) return null;
    return conteoStockBySku(pivotStock(stockNow(latestCounts(result.data))));
  } catch {
    return null;
  }
}
