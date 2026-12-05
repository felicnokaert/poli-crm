// Compras → «Qué comprar» (7/12): lecturas (solo SELECT) para src/purchase-needs.mjs. Cada fuente que falla deja su
// parte vacía y la pantalla lo dice; nada de esto escribe. Usa try/await (nunca .catch sobre consultas de Supabase).
import { readPages, remember } from "./read-pages.mjs";
import { loadStock, normCode } from "./quote-stock.mjs";
import { conteoDb } from "./logistica/conteo-db.js";
import { ultimosConteos } from "./tambores-datos.js";
import { CONFIG_KEY, computeRecipe, mergeConfig, withEspesor } from "./produccion.mjs";
import { arToday, productionDemand } from "./purchase-needs.mjs";

const DAY = 86400000;
// 25 meses: 12 de historia para la estacionalidad + el año anterior para medir la precisión con estacionalidad.
const HISTORY_DAYS = 760;
const since = (days, today = arToday()) => new Date(Date.parse(`${today}T12:00:00Z`) - days * DAY).toISOString().slice(0, 10);
const withTimeout = (promise, ms, fallback) => Promise.race([promise, new Promise((resolve) => setTimeout(() => resolve(fallback), ms))]);

async function safe(label, load, fallback, problems) {
  try { return await load(); }
  catch (failure) { problems.push(`${label}: ${failure?.message || failure}`); return fallback; }
}

/** Renglones de venta de Contabilium (FC, COT y NC; incluye las ventas de Mercado Libre facturadas). */
export function loadSalesLines(supabase) {
  const from = since(HISTORY_DAYS);
  return remember(`compras-necesidades:lineas:${from}`, () => readPages(
    () => supabase.from("contabilium_items").select("codigo,fecha,cantidad,signo,tipo").gte("fecha", from).not("codigo", "is", null)
      .order("fecha").order("company").order("comprobante_id").order("linea"),
    { parallel: 8 },
  ));
}

async function loadNames(supabase) {
  const rows = await readPages(() => supabase.from("contabilium_ventas_por_codigo").select("codigo,nombre,rubro").gt("unidades_12m", 0).order("codigo"));
  return new Map(rows.map((row) => [normCode(row.codigo), { name: row.nombre || "", rubro: row.rubro || "" }]));
}

async function loadSkuConfig(supabase) {
  const { data, error } = await supabase.from("stock_sku_config").select("sku,demora_dias,unidades_por_caja,stock_minimo").limit(5000);
  if (error) throw error;
  return new Map((data || []).map((row) => [normCode(row.sku), row]));
}

async function loadKits() {
  const result = await withTimeout(conteoDb().from("dosif_catalogo").select("sku,componentes").eq("tipo", "kit").eq("activo", true), 8000, { data: [] });
  return Array.isArray(result?.data) ? result.data : [];
}

/** Trabajos abiertos de Producción → material por SKU (con la receta de cada carrozado). */
async function loadProduction(supabase) {
  const { data: ordenes, error } = await supabase.from("produccion_ordenes").select("*").in("estado", ["espera", "en_curso"]).limit(500);
  if (error) throw error;
  let config = mergeConfig(null);
  try {
    const { data } = await supabase.from("crm_system_status").select("detail").eq("key", CONFIG_KEY).maybeSingle();
    config = mergeConfig(data?.detail);
  } catch { /* valores de fábrica */ }
  const recipeOf = (orden) => {
    if (orden.tipo && orden.tipo !== "carrozado") return null;
    const medidas = orden.medidas || {};
    const frio = orden.frio || "fresco";
    return computeRecipe({ ...medidas, puertaLateral: Boolean(medidas.puertaLateral) }, frio, withEspesor(config, frio, orden.espesor_mm), { overrides: orden.receta || {}, carasPrfv: Number(medidas.carasPrfv) || (orden.tamano === "caja" ? 2 : 1) });
  };
  return productionDemand(ordenes || [], recipeOf);
}

/** Conteo del depósito para los SKU con Contabilium negativo (el conteo manda; en kilos si se contó por tambor). */
async function loadCounts(codes = []) {
  if (!codes.length) return new Map();
  const rows = await withTimeout(ultimosConteos(codes.slice(0, 300)), 10000, []);
  const out = new Map();
  for (const row of rows || []) {
    const code = normCode(row.sku);
    const value = row.kg != null ? row.kg : Number(row.count) || 0;
    out.set(code, (out.get(code) || 0) + value);
  }
  return out;
}

/** Todo lo que necesita «Qué comprar» (las órdenes y la libreta de proveedores llegan de Compras). */
export async function loadPurchaseNeedsData(supabase) {
  const problems = [];
  const [lines, names, stock, skuConfig, kits, production] = await Promise.all([
    safe("Ventas de Contabilium", () => loadSalesLines(supabase), [], problems),
    safe("Nombres de productos", () => loadNames(supabase), new Map(), problems),
    safe("Stock de Contabilium", () => loadStock(supabase), { map: new Map(), at: "" }, problems),
    safe("Clasificar (demora, caja, mínimo)", () => loadSkuConfig(supabase), new Map(), problems),
    safe("Kits de Dosificado", () => loadKits(), [], problems),
    safe("Producción", () => loadProduction(supabase), { bySku: new Map(), withoutSku: [], jobs: 0 }, problems),
  ]);
  const negative = [...stock.map].filter(([, s]) => (s.vd || 0) + (s.mdq || 0) + (s.gen || 0) < 0).map(([code]) => code);
  const counts = await safe("Conteo del depósito", () => loadCounts(negative), new Map(), problems);
  return { lines, names, contabilium: stock.map, stockAt: stock.at, skuConfig, kits, production, counts, problems };
}
