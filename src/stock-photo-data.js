// 6/12: lecturas y escrituras de las fotos sacadas desde Stock / Conteo y el pedido de «Contar con foto».
// La foto se achica en el navegador (2000 px, JPEG 0,85), va al bucket product-photos (carpeta stock/, nunca pisa) y:
//  - si el SKU es de un producto del catálogo SIN foto, queda como su foto (catalog_product_photos, «subida desde Stock
//    por <nombre>», sin revisar: Felipe la aprueba en Productos);
//  - siempre queda anotada en stock_fotos (varias por SKU, aunque el producto no esté en el catálogo, como los repuestos).
// Nunca pisa ni borra la foto de otro.
import { shrinkImage, toBase64 } from "./image-shrink.mjs";
import { NO_PERMISSION_TEXT, PHOTO_BUCKET, checkReadyPhoto, isMissingTable, isPermissionError, stockPhotoLabel, stockPhotoPath, uploadErrorText } from "./stock-photos.mjs";

/** Fotos de un SKU: la principal del catálogo (si el SKU es de un producto) y las sacadas desde Stock. */
export async function loadSkuPhotos(supabase, sku) {
  const out = { productId: null, principal: null, extras: [], extrasMissing: false };
  if (!supabase?.from || !sku) return out;
  try {
    const { data: variants } = await supabase.from("catalog_variants").select("product_id").eq("sku", sku).limit(1);
    out.productId = variants?.[0]?.product_id || null;
    if (out.productId) {
      const { data } = await supabase.from("catalog_product_photos").select("product_id,url,approved_by").eq("product_id", out.productId).limit(1);
      out.principal = data?.[0] || null;
    }
  } catch { /* sin catálogo: quedan las de Stock */ }
  try {
    const { data, error } = await supabase.from("stock_fotos").select("id,sku,url,subida_por_nombre,revisada,created_at").eq("sku", sku).order("created_at", { ascending: false }).limit(12);
    if (error) { if (isMissingTable(error)) out.extrasMissing = true; }
    else out.extras = data || [];
  } catch { /* sigue sin las de Stock */ }
  return out;
}

/** Sube la foto. Devuelve { ok, url, principal, extra, message } o lanza un Error con un texto claro. */
export async function uploadStockPhoto(supabase, { sku, file, name = "", email = "", productId = null, hasPrincipal = false, now = Date.now(), shrink = shrinkImage } = {}) {
  if (!supabase?.storage) throw new Error("Sin conexión con la base: probá de nuevo con internet.");
  const ready = await shrink(file);
  const problem = checkReadyPhoto(ready);
  if (problem) throw new Error(problem);
  const path = stockPhotoPath(sku, now);
  const { error: upError } = await supabase.storage.from(PHOTO_BUCKET).upload(path, ready, { contentType: ready.type || "image/jpeg", upsert: false });
  if (upError) throw new Error(uploadErrorText(upError));
  const { data: urlData } = supabase.storage.from(PHOTO_BUCKET).getPublicUrl(path);
  const url = urlData?.publicUrl || "";
  const label = stockPhotoLabel(name);
  let principal = false;
  let permission = false;
  if (productId && !hasPrincipal) {
    // insert (no upsert): si otro ya puso la foto principal, la base lo frena y esta queda como foto extra.
    const { error } = await supabase.from("catalog_product_photos").insert([{ product_id: productId, url, source: "stock", item_id: "", sku: String(sku || ""), approved_by: label, approved_at: new Date(now).toISOString() }]);
    if (!error) principal = true;
    else if (isPermissionError(error)) permission = true;
  }
  let extra = false;
  let missing = false;
  // subida_por: si no viene, la base pone el mail de la sesión (default) y la RLS exige que sea ese.
  const row = { sku: String(sku || ""), product_id: productId || null, url, path, subida_por_nombre: String(name || "").slice(0, 60), principal };
  if (email) row.subida_por = String(email).toLowerCase();
  const { error: rowError } = await supabase.from("stock_fotos").insert([row]);
  if (!rowError) extra = true;
  else if (isMissingTable(rowError)) missing = true;
  else if (isPermissionError(rowError)) permission = true;
  if (!principal && !extra) {
    if (permission) throw new Error(NO_PERMISSION_TEXT);
    if (missing) throw new Error(productId ? "El producto ya tiene foto y todavía no se pueden guardar fotos extra (falta aplicar el cambio de la base: pedíselo a Felipe)." : "Este SKU no está en el catálogo y todavía no se pueden guardar sus fotos (falta aplicar el cambio de la base: pedíselo a Felipe).");
    throw new Error("La foto se subió pero no quedó anotada en el producto. Probá de nuevo.");
  }
  const message = principal ? `Listo: es la foto del producto («${label}», Felipe la revisa).` : `Listo: foto sumada al SKU («${label}», Felipe la revisa).`;
  return { ok: true, url, principal, extra, message };
}

/** «Contar con foto»: achica, manda al servidor y devuelve { conteo, usd }. Nunca escribe el stock. */
export async function countWithPhoto(file, { sku = "", nombre = "", desde = "", fetcher = null, shrink = shrinkImage } = {}) {
  const ready = await shrink(file);
  const problem = checkReadyPhoto(ready);
  if (problem) throw new Error(problem);
  // admin-api se carga recién acá (trae la sesión de la app); las pruebas pasan su propio fetcher.
  const send = fetcher || (await import("./admin-api.mjs")).adminFetch;
  const response = await send({ action: "stock-foto", file: await toBase64(ready), mime: ready.type, sku, nombre, ...(desde ? { desde } : {}) });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.error) throw new Error(data.error || `No se pudo contar (HTTP ${response.status}).`);
  return { conteo: data.conteo, usd: data.usd || 0 };
}

/** «Contó mal»: guarda cuántas eran de verdad para que la IA aprenda (va de ejemplo en las próximas lecturas). */
export async function saveCountCorrection({ sku = "", nombre = "", objeto = "", ia = null, correcto, nota = "", desde = "", fetcher = null } = {}) {
  const send = fetcher || (await import("./admin-api.mjs")).adminFetch;
  const response = await send({ action: "stock-foto", op: "correccion", sku, nombre, objeto, ia, correcto, nota, ...(desde ? { desde } : {}) });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.error) throw new Error(data.error || `No se pudo guardar la corrección (HTTP ${response.status}).`);
  return data;
}
