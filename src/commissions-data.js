import { withFastColumns } from "./seller-stats-data.js";
// Lectura y escritura de Comisiones (Gerencia → Comisiones). Lógica: src/commissions.mjs. Tablas:
// supabase/migrations/20261203_comisiones.sql. Si las tablas todavía no existen, todo lo de leer devuelve
// { missing: true } y la pantalla calcula igual (simulación, sin guardar).
import { readPages } from "./read-pages.mjs";
import { DRAFT_NUMBER } from "./contabilium-draft.mjs";
import { monthBounds } from "./commissions.mjs";

const isMissing = (error) => /does not exist|relation .* not found|schema cache|PGRST20[0-5]|42P01/i.test(String(error?.message || error?.code || ""));

/** ¿Quién es para Comisiones? 'gerencia' | 'rrhh' | null. Sin la función (migración sin aplicar): por mail. */
export async function loadAccess(supabase, email = "") {
  const fallback = ["felipe@grupopoliplast.com.ar", "juan@grupopoliplast.com.ar", "david@grupopoliplast.com.ar"].includes(String(email).toLowerCase()) ? "gerencia" : null;
  if (!supabase) return { access: fallback, missing: true };
  try {
    const { data, error } = await supabase.rpc("comisiones_acceso");
    if (error) return { access: fallback, missing: true };
    return { access: data || null, missing: false };
  } catch { return { access: fallback, missing: true }; }
}

/** Nombres y mails de los IDVendedor de Contabilium (crm_system_status 'contabilium-vendedores'). */
export async function loadSellerNames(supabase) {
  try {
    const { data } = await supabase.from("crm_system_status").select("detail").eq("key", "contabilium-vendedores").maybeSingle();
    return { names: data?.detail?.names || {}, emails: data?.detail?.emails || {} };
  } catch { return { names: {}, emails: {} }; }
}

export async function loadSchemes(supabase) {
  try {
    const { data, error } = await supabase.from("comision_esquemas").select("*");
    if (error) return { rows: [], missing: isMissing(error), error: isMissing(error) ? "" : error.message };
    return { rows: data || [], missing: false };
  } catch (failure) { return { rows: [], missing: true, error: failure?.message || "" }; }
}

export async function saveScheme(supabase, scheme, who = "") {
  const row = { ...scheme, updated_at: new Date().toISOString(), updated_by: who };
  delete row.saved;
  const { error } = await supabase.from("comision_esquemas").upsert(row, { onConflict: "persona" });
  if (error) throw error;
}

/**
 * Comprobantes con vendedor desde `from` hasta el fin de `period` (sin borradores) y sus renglones.
 * Solo columnas: nada del raw salvo el origen (para Shopify).
 */
export async function loadSales(supabase, { from, period }) {
  const to = monthBounds(period).to;
  // 03/12 (velocidad): comprobantes y renglones a la vez (antes, uno atrás del otro).
  const [comprobantes, items] = await Promise.all([
    // Con la migración 20261203_gerencia_rapida la columna `origen` ya viene calculada (sin abrir el JSON de cada uno).
    withFastColumns((fast) => readPages(() => supabase.from("contabilium_comprobantes")
      .select(`company,id,tipo,numero,fecha,cliente,total,saldo,synced_at,vendedor,${fast ? "origen" : "origen:raw->>Origen"}`)
      .gte("fecha", from).lte("fecha", to).not("numero", "like", DRAFT_NUMBER).not("vendedor", "is", null).order("id").order("company"))),
    readPages(() => supabase.from("contabilium_items")
      .select("company,comprobante_id,codigo,nombre,signo,neto_usd,rubro,canal")
      .gte("fecha", from).lte("fecha", to).or("canal.is.null,canal.neq.ml").order("comprobante_id").order("company").order("linea")),
  ]);
  return { comprobantes, items };
}

/** Liquidaciones (todas las personas) y las líneas pagadas de las vigentes (para no pagar dos veces). */
export async function loadLiquidations(supabase) {
  try {
    const { data, error } = await supabase.from("comision_liquidaciones").select("*").order("periodo", { ascending: false });
    if (error) return { liquidaciones: [], lineas: [], missing: isMissing(error) };
    const valid = (data || []).filter((row) => row.estado !== "anulada").map((row) => row.id);
    const lineas = valid.length ? await readPages(() => supabase.from("comision_lineas").select("liquidacion_id,company,comprobante_id,estado").eq("estado", "paga").in("liquidacion_id", valid).order("id")) : [];
    return { liquidaciones: data || [], lineas, missing: false };
  } catch { return { liquidaciones: [], lineas: [], missing: true }; }
}

export async function loadLiquidationLines(supabase, liquidacionId) {
  return readPages(() => supabase.from("comision_lineas").select("*").eq("liquidacion_id", liquidacionId).order("fecha").order("id"));
}

/** Aprueba (congela) la liquidación de una persona: encabezado + detalle. La base pone quién y cuándo. */
export async function approveLiquidation(supabase, { persona, nombre, period, totals, resumen, lines }) {
  const { data, error } = await supabase.from("comision_liquidaciones").insert({
    periodo: period, persona, nombre, monto_usd: totals.aPagar, pendiente_usd: totals.comisionPendiente, productividad_usd: totals.productividad, resumen,
  }).select("id").single();
  if (error) throw error;
  for (let start = 0; start < lines.length; start += 500) {
    const { error: lineError } = await supabase.from("comision_lineas").insert(lines.slice(start, start + 500).map((line) => ({ ...line, liquidacion_id: data.id })));
    if (lineError) {
      // Sin el detalle la liquidación no sirve: se anula para poder aprobarla de nuevo.
      await supabase.from("comision_liquidaciones").update({ estado: "anulada", nota: "detalle incompleto" }).eq("id", data.id);
      throw lineError;
    }
  }
  return data.id;
}

export async function setLiquidationState(supabase, id, estado, nota = undefined) {
  const patch = { estado };
  if (nota !== undefined) patch.nota = nota;
  const { error } = await supabase.from("comision_liquidaciones").update(patch).eq("id", id);
  if (error) throw error;
}
