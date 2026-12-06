// Compras → «Subir comprobante de compra»: lecturas y escrituras. La tabla purchase_documents y el bucket «compras»
// vienen de la migración 20261207_compras_comprobantes.sql; sin ella todo sigue andando (sin el archivo adjunto a la
// orden ni el registro del comprobante) y la pantalla lo avisa. Sobre consultas de Supabase: try/await, nunca .catch().
import { comprobantePath } from "./gastos.mjs";
import { documentRow, numberKey } from "./purchase-voucher.mjs";

export const DOCS = "purchase_documents";
export const BUCKET = "compras";
const missing = (error) => error?.code === "42P01" || error?.code === "PGRST205" || /does not exist|schema cache|could not find the table|bucket not found/i.test(String(error?.message || ""));

/** Huella sha256 del archivo ORIGINAL (antes de achicar la foto): el mismo archivo subido dos veces da lo mismo. */
export async function sha256File(file) {
  try {
    if (!file?.arrayBuffer || !globalThis.crypto?.subtle) return "";
    const digest = await globalThis.crypto.subtle.digest("SHA-256", await file.arrayBuffer());
    return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  } catch { return ""; }
}

/** Lo necesario para el freno anti duplicado: comprobantes ya subidos y gastos con ese número (si se pueden leer). */
export async function duplicateSources(supabase, { sha = "", number = "" } = {}) {
  const key = numberKey(number);
  const out = { docs: [], gastos: [], docsReady: true };
  try {
    const filters = [sha ? `sha256.eq.${sha}` : "", key ? `number_key.eq.${key}` : ""].filter(Boolean);
    if (filters.length) {
      const { data, error } = await supabase.from(DOCS).select("sha256,supplier,cuit,number,number_key,created_at,created_by").or(filters.join(",")).limit(50);
      if (error) out.docsReady = !missing(error); else out.docs = data || [];
    }
  } catch { out.docsReady = false; }
  if (key) {
    try {
      // Solo quien carga gastos puede leerlos (la base decide). Se buscan los del último año con número.
      const since = new Date(Date.now() - 400 * 86400000).toISOString().slice(0, 10);
      const { data, error } = await supabase.from("gastos").select("id,fecha,proveedor,cuit,numero,anulado").gte("fecha", since).not("numero", "is", null).limit(2000);
      if (!error) out.gastos = data || [];
    } catch { /* sin permiso de Gastos: no se compara contra ellos */ }
  }
  return out;
}

/** Sube el comprobante al bucket privado «compras». Devuelve la ruta, o "" si el bucket todavía no existe. */
export async function uploadPurchaseFile(supabase, file, fecha) {
  const path = comprobantePath(fecha, file);
  try {
    const { error } = await supabase.storage.from(BUCKET).upload(path, file, { contentType: file.type || "application/octet-stream", upsert: false });
    if (error) { if (missing(error)) return ""; throw new Error(error.message); }
    return path;
  } catch (failure) {
    if (missing(failure)) return "";
    throw failure;
  }
}

/** Registra el comprobante. Devuelve la fila, o null si la tabla todavía no existe. */
export async function saveDocument(supabase, fields) {
  try {
    const { data, error } = await supabase.from(DOCS).insert(documentRow(fields)).select("*").single();
    if (error) { if (missing(error)) return null; throw new Error(error.message); }
    return data;
  } catch (failure) {
    if (missing(failure)) return null;
    throw failure;
  }
}

/** Comprobantes adjuntos a una orden. */
export async function listOrderDocuments(supabase, orderId) {
  if (!orderId) return [];
  try {
    const { data, error } = await supabase.from(DOCS).select("id,doc_type,number,supplier,doc_date,bucket,storage_path,file_name,created_at,created_by").eq("order_id", orderId).order("created_at", { ascending: false }).limit(20);
    return error ? [] : data || [];
  } catch { return []; }
}

/** Link firmado de 10 minutos para ver el archivo. */
export async function documentUrl(supabase, doc) {
  const { data, error } = await supabase.storage.from(doc.bucket || BUCKET).createSignedUrl(doc.storage_path, 600);
  if (error) throw new Error(/not found|object/i.test(error.message) ? "No tenés permiso para ver este archivo (lo ven quien lo subió y quien ve costos)." : error.message);
  return data?.signedUrl || "";
}
