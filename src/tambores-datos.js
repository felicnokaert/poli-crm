// 02/12: lo que leen la tarjeta «Tambores» / «Máquinas y repuestos» (Inicio y Gerencia) y los avisos de stock mínimo.
// Clasificación (stock_sku_config, base del CRM) + familia PURMAC del catálogo + lo último contado (base de conteo).
import { latestCounts } from "./stock-model.mjs";
import { filasGrupo, gruposTM } from "./tambores.mjs";
import { filasMinimo } from "./stock-minimo.mjs";

const CONTEO_URL = "https://coldwrbfxpdfutbekysr.supabase.co";
const CONTEO_ANON = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImNvbGR3cmJmeHBkZnV0YmVreXNyIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODgzNjE0MzAsImV4cCI6MjEwMzkzNzQzMH0.7CloDCuNcsm4E3TcEO712RNZdTUvL_BmCrmXWHRRrrc";
const norm = (s) => String(s || "").trim().toUpperCase();
const conteoGet = async (path) => {
  const r = await fetch(`${CONTEO_URL}/rest/v1/${path}`, { headers: { apikey: CONTEO_ANON, Authorization: `Bearer ${CONTEO_ANON}` } });
  if (!r.ok) throw new Error(`conteo ${r.status}`);
  return r.json();
};

// No se baja todo el historial: los nombres de los registros («log:depósito:contador:fecha»), del más nuevo al más viejo,
// y se leen de a 20 hasta encontrar todos los SKU pedidos (como mucho `tope` registros).
export async function ultimosConteos(skus, tope = 160) {
  if (!skus.length) return [];
  const keys = (await conteoGet("kv_store?select=key&key=like.log:*")).map((r) => r.key)
    .sort((a, b) => String(b).split(":").pop().localeCompare(String(a).split(":").pop()));
  const faltan = new Set(skus.map(norm));
  const logs = [];
  for (let i = 0; i < Math.min(keys.length, tope) && faltan.size; i += 20) {
    const lote = keys.slice(i, i + 20).map((k) => `"${String(k).replace(/"/g, "")}"`).join(",");
    const filas = await conteoGet(`kv_store?select=key,value&key=in.(${encodeURIComponent(lote)})`);
    logs.push(...filas);
    for (const f of filas) for (const row of Array.isArray(f.value) ? f.value : []) if (row?.sku && row.cant != null && row.cant !== "") faltan.delete(norm(row.sku));
  }
  return latestCounts(logs);
}

async function leerConfig(supabase) {
  // 6/12: con la columna es_repuesto (migración 20261206_stock_repuesto_preparador) también trae los repuestos tildados;
  // sin ella la consulta falla y se repite como antes (nada se rompe).
  const base = "tambor_maquina.eq.true,es_tambor.eq.true,es_maquina.eq.true,es_maquina.eq.false,stock_minimo.not.is.null,familia.ilike.*purmac*";
  const conRepuesto = await supabase.from("stock_sku_config").select("*").or(`${base},es_repuesto.eq.true,es_repuesto.eq.false`);
  if (!conRepuesto.error) return conRepuesto.data || [];
  const nuevas = await supabase.from("stock_sku_config").select("*").or(base);
  if (!nuevas.error) return nuevas.data || [];
  // sin la migración nueva: el tilde de antes
  const viejas = await supabase.from("stock_sku_config").select("sku,um,presentacion,tambor_maquina,familia").eq("tambor_maquina", true);
  if (viejas.error) throw viejas.error;
  return viejas.data || [];
}

/** { tambores, maquinas, porDefecto } con lo último contado. soloConMinimo: solo lo que tiene stock mínimo (avisos). */
export async function cargarTamboresMaquinas(supabase, { soloConMinimo = false } = {}) {
  const filas = await leerConfig(supabase);
  const config = new Map(filas.map((f) => [norm(f.sku), f]));
  const familias = new Map();
  const nombres = new Map();
  if (!soloConMinimo) {
    const { data } = await supabase.from("catalog_variants").select("sku,name,catalog_products!inner(family)").ilike("catalog_products.family", "%purmac%").limit(800);
    for (const v of data || []) { familias.set(norm(v.sku), v.catalog_products?.family || "PURMAC"); nombres.set(norm(v.sku), v.name || ""); }
  }
  for (const [sku, f] of config) if (f.familia) familias.set(sku, f.familia);
  let { tambores, maquinas, porDefecto } = gruposTM(config, familias);
  if (soloConMinimo) {
    const conMin = (sku) => config.get(sku)?.stock_minimo != null;
    tambores = new Set([...tambores].filter(conMin)); maquinas = new Set([...maquinas].filter(conMin));
  }
  const skus = [...new Set([...tambores, ...maquinas])];
  const faltanNombres = skus.filter((s) => !nombres.has(s));
  const [counts] = await Promise.all([
    ultimosConteos(skus),
    faltanNombres.length ? supabase.from("catalog_variants").select("sku,name").in("sku", faltanNombres.slice(0, 300)).then(({ data }) => { for (const v of data || []) nombres.set(norm(v.sku), v.name || ""); }, () => null) : null,
  ]);
  return { tambores: filasGrupo(tambores, config, counts, nombres), maquinas: filasGrupo(maquinas, config, counts, nombres), porDefecto };
}

// 02/12 (Felipe): stock mínimo de TODOS los productos (campanita y Gerencia). Solo lo que tiene mínimo cargado,
// con lo último contado en cada depósito (stock-minimo.mjs).
export async function cargarBajoMinimo(supabase) {
  const { data, error } = await supabase.from("stock_sku_config").select("sku,stock_minimo,demora_dias").not("stock_minimo", "is", null);
  if (error) throw error;
  const config = new Map((data || []).map((f) => [norm(f.sku), f]));
  const skus = [...config.keys()].filter((s) => !s.startsWith("__"));
  if (!skus.length) return [];
  const nombres = new Map();
  const [counts] = await Promise.all([
    ultimosConteos(skus),
    supabase.from("catalog_variants").select("sku,name").in("sku", skus.slice(0, 500)).then(({ data: v }) => { for (const x of v || []) nombres.set(norm(x.sku), x.name || ""); }, () => null),
  ]);
  return filasMinimo(config, counts, nombres);
}
