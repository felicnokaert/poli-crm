// Ventas → Embudo (7/12): lo que se lee de la base. Regla del repo: try/await con Supabase, nunca .catch() sobre la consulta.
// - Presupuestos (sales_quotes + renglones): la base decide cuáles se ven (cada comercial los suyos; administradores y
//   Gerencia todos; Jefe de ventas todos con la migración 20261207_oportunidades).
// - Equipo (poliplast_equipo_nombres): para poner nombre y mail al dueño de cada presupuesto.
// - Ventas de Contabilium SOLO de los clientes presupuestados (por CUIT de la ficha y, sin CUIT, por nombre exacto).
// - Marcas a mano (tabla oportunidades) y probabilidades (oportunidades_config): si la tabla no existe, missing = true y
//   el embudo funciona solo (automático, sin cambios a mano).
import { withoutDrafts } from "./contabilium-draft.mjs";

const SALE_COLUMNS = "company,id,tipo,numero,fecha,cliente_id,cliente,neto,total,moneda,tc";
const missingTable = (error) => error && (error.code === "42P01" || error.code === "PGRST205" || /does not exist|schema cache|Could not find the table/i.test(String(error.message || "")));

async function readAll(build, max = 10000) {
  const rows = [];
  for (let from = 0; from < max; from += 1000) {
    const { data, error } = await build().range(from, from + 999);
    if (error) throw error;
    rows.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  return rows;
}

export async function loadPipelineQuotes(supabase, sinceIso) {
  try {
    const quotes = await readAll(() => supabase.from("sales_quotes").select("id,quote_number,owner_id,client_name,client_cuit,status,issued_at,created_at,updated_at,valid_days,exchange_rate,discount_percent,surcharge_percent").gte("created_at", sinceIso).order("created_at").order("id"));
    const items = [];
    const ids = quotes.map((quote) => quote.id);
    for (let start = 0; start < ids.length; start += 150) {
      const { data, error } = await supabase.from("sales_quote_items").select("quote_id,quantity,unit_amount,currency,vat_rate,active").in("quote_id", ids.slice(start, start + 150)).eq("active", true).limit(5000);
      if (!error) items.push(...(data || []));
    }
    // Gerencia lee los presupuestos pero (sin la migración) no los renglones: se avisa que el monto puede faltar.
    const withoutItems = quotes.length > 0 && !items.length;
    return { quotes, items, withoutItems, error: "" };
  } catch (failure) {
    return { quotes: [], items: [], withoutItems: false, error: failure?.message || String(failure) };
  }
}

export async function loadTeam(supabase) {
  try {
    const { data, error } = await supabase.rpc("poliplast_equipo_nombres");
    if (!error && Array.isArray(data)) return data;
  } catch { /* sin la función */ }
  return [];
}

/** Ventas (FC*, COT) desde una fecha de los clientes de los presupuestos, con el CUIT pegado a cada comprobante. */
export async function loadPipelineSales(supabase, { cuits = [], names = [], since = "" } = {}) {
  const out = [];
  try {
    const fichas = [];
    const list = [...new Set(cuits.filter((cuit) => String(cuit).length === 11))];
    for (let start = 0; start < list.length; start += 100) {
      const { data, error } = await supabase.from("contabilium_clientes").select("company,id,cuit").in("cuit", list.slice(start, start + 100)).limit(2000);
      if (!error) fichas.push(...(data || []));
    }
    const cuitOf = new Map(fichas.map((ficha) => [`${ficha.company}|${ficha.id}`, String(ficha.cuit || "")]));
    const byCompany = new Map();
    for (const ficha of fichas) byCompany.set(ficha.company, [...(byCompany.get(ficha.company) || []), String(ficha.id)]);
    for (const [company, ids] of byCompany) {
      for (let start = 0; start < ids.length; start += 100) {
        const { data, error } = await withoutDrafts(supabase.from("contabilium_comprobantes").select(SALE_COLUMNS).eq("company", company).in("cliente_id", ids.slice(start, start + 100)).gte("fecha", since)).limit(5000);
        if (error) continue;
        for (const row of data || []) out.push({ ...row, cuit: cuitOf.get(`${row.company}|${row.cliente_id}`) || "" });
      }
    }
    // Sin CUIT: por nombre exacto (sin distinguir mayúsculas), hasta 40 nombres.
    for (const name of [...new Set(names.filter(Boolean))].slice(0, 40)) {
      const { data, error } = await withoutDrafts(supabase.from("contabilium_comprobantes").select(SALE_COLUMNS).ilike("cliente", name.replace(/[%_]/g, "")).gte("fecha", since)).limit(200);
      if (!error) for (const row of data || []) out.push({ ...row, cuit: "" });
    }
    const seen = new Set();
    return { rows: out.filter((row) => { const key = `${row.company}|${row.id}`; if (seen.has(key)) return false; seen.add(key); return true; }), error: "" };
  } catch (failure) {
    return { rows: out, error: failure?.message || String(failure) };
  }
}

/** Marcas a mano y probabilidades. missing = la migración 20261207_oportunidades todavía no se aplicó. */
export async function loadManual(supabase) {
  try {
    const { data, error } = await supabase.from("oportunidades").select("id,owner_id,stage,loss_reason,note,expected_close,updated_at").limit(5000);
    if (error) return { manual: {}, probabilities: {}, missing: missingTable(error), error: missingTable(error) ? "" : error.message };
    let probabilities = {};
    const config = await supabase.from("oportunidades_config").select("probabilities").eq("id", 1).maybeSingle();
    if (!config.error && config.data?.probabilities) probabilities = config.data.probabilities;
    return { manual: Object.fromEntries((data || []).map((row) => [row.id, row])), probabilities, missing: false, error: "" };
  } catch (failure) {
    return { manual: {}, probabilities: {}, missing: true, error: failure?.message || String(failure) };
  }
}

export async function saveManual(supabase, row) {
  const { error } = await supabase.from("oportunidades").upsert(row);
  if (error) throw error;
}

export async function saveProbabilities(supabase, probabilities, userId) {
  const { error } = await supabase.from("oportunidades_config").upsert({ id: 1, probabilities, updated_by: userId || null, updated_at: new Date().toISOString() });
  if (error) throw error;
}
