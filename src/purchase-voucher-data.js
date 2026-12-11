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
    const { data, error } = await supabase.from(DOCS).select("id,doc_type,number,supplier,doc_date,bucket,storage_path,file_name,created_at,created_by,outcome").eq("order_id", orderId).order("created_at", { ascending: false }).limit(20);
    return error ? [] : data || [];
  } catch { return []; }
}

/** Link firmado de 10 minutos para ver el archivo. */
export async function documentUrl(supabase, doc, { download = false } = {}) {
  const { data, error } = await supabase.storage.from(doc.bucket || BUCKET).createSignedUrl(doc.storage_path, 600, download ? { download: doc.file_name || true } : undefined);
  if (error) throw new Error(/not found|object/i.test(error.message) ? "No tenés permiso para ver este archivo (lo ven quien lo subió y quien ve costos)." : error.message);
  return data?.signedUrl || "";
}

// 11/12 (Felipe: «que cada orden y cada compra GUARDE sus archivos: la OC, la factura, el remito»).
export const ATTACH_KINDS = [["orden_compra", "Orden de compra"], ["factura", "Factura del proveedor"], ["remito", "Remito"], ["presupuesto", "Presupuesto"], ["pago", "Comprobante de pago"], ["otro", "Otro"]];
export const attachLabel = (kind) => ATTACH_KINDS.find(([id]) => id === kind)?.[1] || "Archivo";

/**
 * Adjunta un archivo a una orden de compra (o a la misma orden de una compra). Sube al bucket privado «compras» y lo
 * registra en purchase_documents con su tipo. Devuelve { row, warning }: sin la tabla o el bucket avisa y no rompe.
 */
export async function attachToOrder(supabase, { file, kind = "otro", orderId = null, supplier = "", number = "", today = "" }) {
  if (!file) throw new Error("Elegí un archivo.");
  if (file.size > 10 * 1024 * 1024) throw new Error("El archivo pesa más de 10 MB.");
  const path = await uploadPurchaseFile(supabase, file, today || new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10));
  if (!path) return { row: null, warning: "Todavía no está el lugar para guardar archivos de Compras (bucket «compras»)." };
  const row = await saveDocument(supabase, { reading: { kind, supplier, number }, bucket: BUCKET, path, orderId, outcome: "adjunto", fileName: file.name });
  return row ? { row, warning: "" } : { row: null, warning: "El archivo se subió pero no quedó en la lista: falta aplicar la migración 20261207_compras_comprobantes.sql." };
}
