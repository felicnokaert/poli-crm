// Producción (7/12): lecturas y escrituras de produccion_ordenes / produccion_eventos y de la configuración
// (crm_system_status key 'produccion-config'). La base decide quién puede (is_poliplast_produccion). Usa try/await.
// Sin la base (sin sesión o sin la migración): modo prueba en este navegador (localStorage) con trabajos «ejemplo».
import { readPages } from "./read-pages.mjs";
import { CONFIG_KEY, demoData, mergeConfig } from "./produccion.mjs";

export const DEMO_KEY = "poliplast-produccion-demo-v1";
const isMissing = (error) => /produccion_|does not exist|schema cache|relation/i.test(String(error?.message || ""));
const newId = () => (globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : `id-${Date.now()}-${Math.random().toString(16).slice(2)}`);

// ---- Base ----------------------------------------------------------------------------------------------------------
export function onlineStore(supabase) {
  return {
    mode: "online",
    async load() {
      try {
        const ordenes = await readPages(() => supabase.from("produccion_ordenes").select("*").order("created_at", { ascending: true }).order("id"));
        const { data: eventos, error: evError } = await supabase.from("produccion_eventos").select("*").order("created_at", { ascending: false }).limit(3000);
        if (evError) throw evError;
        let config = mergeConfig(null);
        try {
          const { data } = await supabase.from("crm_system_status").select("detail").eq("key", CONFIG_KEY).maybeSingle();
          config = mergeConfig(data?.detail);
        } catch { /* sin config guardada: valores de fábrica */ }
        return { ordenes, eventos: eventos || [], config, missing: false };
      } catch (error) {
        if (isMissing(error)) return { ordenes: [], eventos: [], config: mergeConfig(null), missing: true };
        throw error;
      }
    },
    async insertOrden(row) {
      const { data, error } = await supabase.from("produccion_ordenes").insert(row).select("*").single();
      if (error) throw new Error(error.message);
      return data;
    },
    async updateOrden(id, patch) {
      const { data, error } = await supabase.from("produccion_ordenes").update({ ...patch, updated_at: new Date().toISOString() }).eq("id", id).select("*").single();
      if (error) throw new Error(error.message);
      return data;
    },
    async insertEvento(row) {
      const { data, error } = await supabase.from("produccion_eventos").insert(row).select("*").single();
      if (error) throw new Error(error.message);
      return data;
    },
    async saveConfig(config) {
      const now = new Date().toISOString();
      const { error } = await supabase.from("crm_system_status").upsert({ key: CONFIG_KEY, last_run_at: now, ok: true, detail: config, updated_at: now }, { onConflict: "key" });
      if (error) throw new Error(error.message);
    },
  };
}

// Costos por SKU para la receta (contrato docs/CONTRATO_COSTO_Y_PRECIO.md): v_costo_sku y, si no responde,
// product_costs. Si no hay costo, el precio de lista minorista neto (v_precio_minorista) como referencia marcada.
// Quien no ve costos recibe 0 filas (lo decide la base): la receta queda «sin costo» y se carga a mano.
export async function loadCosts(supabase, skus = []) {
  const list = [...new Set(skus.filter(Boolean))];
  if (!supabase || !list.length) return {};
  const out = {};
  try {
    const { data, error } = await supabase.from("v_costo_sku").select("sku,costo,moneda,fuente,prioridad").in("sku", list);
    if (error) throw error;
    for (const row of (data || []).sort((a, b) => (Number(a.prioridad) || 0) - (Number(b.prioridad) || 0))) out[row.sku] = { cost: row.costo, currency: row.moneda, source: row.fuente };
  } catch {
    try {
      const { data } = await supabase.from("product_costs").select("sku,cost,currency,source").in("sku", list);
      for (const row of data || []) out[String(row.sku).toUpperCase()] = row;
    } catch { /* sin costos: se cargan a mano */ }
  }
  const missing = list.filter((sku) => !out[sku]);
  if (missing.length) {
    try {
      const { data } = await supabase.from("v_precio_minorista").select("sku,precio_neto_usd").in("sku", missing);
      for (const row of data || []) if (Number(row.precio_neto_usd) > 0) out[row.sku] = { cost: row.precio_neto_usd, currency: "USD", source: "precio de lista (no es costo)" };
    } catch { /* sin lista */ }
  }
  return out;
}

// ---- Modo prueba (este navegador) --------------------------------------------------------------------------------
function readDemo(today) {
  try {
    const raw = localStorage.getItem(DEMO_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed?.ordenes)) return { ordenes: parsed.ordenes, eventos: parsed.eventos || [], config: mergeConfig(parsed.config) };
    }
  } catch { /* sin almacenamiento: arranca con el ejemplo */ }
  const config = mergeConfig(null);
  return { ...demoData(today, config), config };
}
function writeDemo(state) {
  try { localStorage.setItem(DEMO_KEY, JSON.stringify(state)); } catch { /* sin almacenamiento: queda en memoria */ }
}

export function demoStore(today) {
  let state = readDemo(today);
  const save = () => writeDemo(state);
  return {
    mode: "demo",
    async load() { return { ...state, missing: false }; },
    async insertOrden(row) {
      const numero = state.ordenes.reduce((max, orden) => Math.max(max, Number(orden.numero) || 0), 0) + 1;
      const saved = { ...row, id: newId(), numero, ejemplo: true };
      state = { ...state, ordenes: [...state.ordenes, saved] };
      save();
      return saved;
    },
    async updateOrden(id, patch) {
      let saved = null;
      state = { ...state, ordenes: state.ordenes.map((orden) => (orden.id === id ? (saved = { ...orden, ...patch, updated_at: new Date().toISOString() }) : orden)) };
      save();
      return saved;
    },
    async insertEvento(row) {
      const saved = { ...row, id: newId(), created_at: new Date().toISOString() };
      state = { ...state, eventos: [saved, ...state.eventos] };
      save();
      return saved;
    },
    async saveConfig(config) {
      state = { ...state, config };
      save();
    },
    reset() {
      try { localStorage.removeItem(DEMO_KEY); } catch { /* nada */ }
      state = readDemo(today);
    },
  };
}
