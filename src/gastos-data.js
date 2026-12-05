// Gastos (02/12): lecturas y escrituras de las tablas gastos / gasto_categorias y del bucket privado «gastos».
// La base decide quién puede (is_poliplast_gastos: administradores, Gerencia y Administrativo). Usa try/await.
import { readPages } from "./read-pages.mjs";
import { CATEGORIAS_BASE, comprobantePath } from "./gastos.mjs";

export const BUCKET = "gastos";
const missing = (error) => /gastos|gasto_categorias|does not exist|schema cache|relation/i.test(String(error?.message || ""));

/** Gastos desde una fecha (AAAA-MM-DD). Devuelve { rows, missing } (missing = la tabla todavía no existe). */
export async function listGastos(supabase, from) {
  try {
    const rows = await readPages(() => supabase.from("gastos").select("*").gte("fecha", from).order("fecha", { ascending: false }).order("id"));
    return { rows, missing: false };
  } catch (error) {
    if (missing(error)) return { rows: [], missing: true };
    throw error;
  }
}

export async function listCategorias(supabase) {
  try {
    const { data, error } = await supabase.from("gasto_categorias").select("id,nombre,orden,activa").order("orden");
    if (error || !data?.length) return CATEGORIAS_BASE;
    return data;
  } catch { return CATEGORIAS_BASE; }
}

export async function saveCategoria(supabase, categoria) {
  const { error } = await supabase.from("gasto_categorias").upsert(categoria, { onConflict: "id" });
  if (error) throw new Error(error.message);
}

// 07/12: si la base todavía no tiene la columna impuestos (migración 20261207), se guarda el gasto sin ella.
const missingImpuestos = (error) => /impuestos/i.test(String(error?.message || "")) && /column|schema cache/i.test(String(error?.message || ""));

export async function insertGasto(supabase, row) {
  let { data, error } = await supabase.from("gastos").insert(row).select("*").single();
  if (error && row.impuestos && missingImpuestos(error)) {
    const { impuestos: _skipped, ...rest } = row;
    ({ data, error } = await supabase.from("gastos").insert(rest).select("*").single());
    if (!error) return { ...data, impuestosSinGuardar: true };
  }
  if (error) throw new Error(error.message);
  return data;
}

export async function updateGasto(supabase, id, patch) {
  const { data, error } = await supabase.from("gastos").update({ ...patch, updated_at: new Date().toISOString() }).eq("id", id).select("*").single();
  if (error) throw new Error(error.message);
  return data;
}

/** Sube el ticket o la factura al bucket privado. Devuelve la ruta. */
export async function uploadComprobante(supabase, file, fecha) {
  const path = comprobantePath(fecha, file);
  const { error } = await supabase.storage.from(BUCKET).upload(path, file, { contentType: file.type || "application/octet-stream", upsert: false });
  if (error) throw new Error(error.message);
  return path;
}

/** Link firmado de 10 minutos para ver el comprobante. */
export async function comprobanteUrl(supabase, path) {
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(path, 600);
  if (error) throw new Error(error.message);
  return data?.signedUrl || "";
}

/** Cajas de Recibos (esquema recibos), si se pueden leer. Si no, lista vacía y el campo queda de texto libre. */
export async function listCajas(supabase) {
  if (typeof supabase?.schema !== "function") return [];
  try {
    const { data, error } = await supabase.schema("recibos").from("cajas").select("id,nombre,activa").eq("activa", true).order("orden");
    if (error) return [];
    return (data || []).map((row) => row.nombre).filter(Boolean);
  } catch { return []; }
}
