// 6/12 (Felipe, pensado para REPUESTOS Graco/Purmac): fotos sacadas desde Stock / Conteo y «Contar con foto».
// Lógica pura (sin pantalla ni base): quién puede subir, cómo se marca la foto para que Felipe la revise, el nombre del
// archivo en el bucket y los avisos claros cuando la base no deja.

export const PHOTO_BUCKET = "product-photos";
export const PHOTO_ROLES = new Set(["admin", "gerencia", "deposito", "expedicion"]);
export const STOCK_PHOTO_PREFIX = "subida desde Stock por";
export const UPLOAD_MIMES = new Set(["image/jpeg", "image/png", "image/webp"]);
export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // límite del bucket product-photos

/** Pueden subir fotos: administradores, Gerencia, depósito (Diego) y expedición. */
export function canUploadStockPhoto({ isAdmin = false, role = "", isExpedition = false } = {}) {
  return Boolean(isAdmin || isExpedition || PHOTO_ROLES.has(String(role || "").toLowerCase()));
}

/** Marca de la foto (approved_by) para que Felipe la revise: «subida desde Stock por Diego». */
export function stockPhotoLabel(name = "") {
  const who = String(name || "").trim().replace(/\s+/g, " ").slice(0, 60) || "alguien del equipo";
  return `${STOCK_PHOTO_PREFIX} ${who}`;
}

/** Fotos que todavía hay que revisar: las que subió Claude y las que se sacaron desde Stock. */
export function isUnreviewedPhoto(approvedBy = "") {
  const text = String(approvedBy || "").trim().toLowerCase();
  return text.startsWith("claude") || text.startsWith(STOCK_PHOTO_PREFIX.toLowerCase());
}

const slug = (value) => String(value || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "sin-sku";

/** Camino dentro del bucket: carpeta stock/, nunca pisa otro archivo (hora + azar). */
export function stockPhotoPath(sku, now = Date.now(), random = Math.random) {
  const tag = Math.floor(random() * 1e6).toString(36).padStart(4, "0");
  return `stock/${slug(sku)}-${Number(now)}-${tag}.jpg`;
}

/** ¿El error es de permisos (RLS de la tabla o del bucket)? */
export function isPermissionError(error) {
  if (!error) return false;
  const code = String(error.code || error.statusCode || error.status || "");
  const text = String(error.message || error.error || error).toLowerCase();
  return code === "42501" || code === "403" || code === "401" || /row-level security|permission denied|not authorized|unauthorized|forbidden/.test(text);
}

/** ¿Falta la tabla nueva (migración sin aplicar)? */
export function isMissingTable(error) {
  if (!error) return false;
  const code = String(error.code || "");
  const text = String(error.message || error).toLowerCase();
  return code === "42P01" || code === "PGRST205" || /could not find the table|does not exist/.test(text);
}

export const NO_PERMISSION_TEXT = "Tu usuario todavía no tiene permiso para subir fotos de productos. Falta habilitarlo en la base (pedíselo a Felipe).";
export const NO_ROLE_TEXT = "Subir fotos es para administradores, Gerencia, depósito y expedición.";

/** Mensaje claro para la persona a partir del error que devolvió la base o el bucket. */
export function uploadErrorText(error) {
  if (isPermissionError(error)) return NO_PERMISSION_TEXT;
  const text = String(error?.message || error || "");
  if (/payload too large|exceeded|too large|413/i.test(text)) return "La foto pesa más de 5 MB: sacala de nuevo.";
  if (/mime|content type|invalid.*type/i.test(text)) return "Ese formato no se puede subir: elegí una foto JPG, PNG o WEBP.";
  return `No se pudo subir la foto: ${text || "error desconocido"}.`;
}

/** Revisa la foto YA achicada antes de subirla. Devuelve un texto de error o "". */
export function checkReadyPhoto(file) {
  if (!file) return "Elegí una foto.";
  if (!UPLOAD_MIMES.has(String(file.type || "").toLowerCase())) return "No se pudo achicar esa foto (¿formato HEIC?). Probá sacarla de nuevo o elegí una JPG.";
  if (Number(file.size) > MAX_UPLOAD_BYTES) return "La foto pesa más de 5 MB aunque se achicó: sacala de nuevo.";
  return "";
}

/** Texto del conteo: «Entre 46 y 50, más probable 48». */
export function countRangeText(conteo) {
  if (!conteo || conteo.cantidad == null) return "";
  const { cantidad, minimo, maximo } = conteo;
  if (minimo == null || maximo == null || (minimo === cantidad && maximo === cantidad)) return `Cuenta ${cantidad}`;
  return `Entre ${minimo} y ${maximo}, más probable ${cantidad}`;
}

/** Fotos de un SKU para la miniatura: la principal del catálogo primero, después las sacadas desde Stock (sin repetir). */
export function photosForSku({ principal = null, extras = [] } = {}) {
  const out = [];
  const seen = new Set();
  const push = (url, meta) => { if (url && !seen.has(url)) { seen.add(url); out.push({ url, ...meta }); } };
  if (principal?.url) push(principal.url, { principal: true, porRevisar: isUnreviewedPhoto(principal.approved_by), by: principal.approved_by || "" });
  for (const row of extras || []) push(row.url, { principal: false, porRevisar: !row.revisada, by: row.subida_por_nombre ? stockPhotoLabel(row.subida_por_nombre) : "", at: row.created_at || "" });
  return out;
}
