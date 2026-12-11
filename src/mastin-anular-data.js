// 11/12: escrituras de la anulación de remitos de MAS TIN (lógica pura en src/mastin-anular.mjs, sello en
// src/mastin-docs-pdf.mjs). Con la sesión de la persona: la tabla mastin_remitos y el bucket mastin-remitos ya dejan a
// la oficina cambiar filas y subir archivos. Nada se borra: el PDF original queda en el bucket.
import { adminFetch } from "./admin-api.mjs";
import { MASTIN_BUCKET, rutaArchivo } from "./mastin-remitos.mjs";
import { cambiosAnulacion, faltaMigracion, marcaAnulado, textoAnulado } from "./mastin-anular.mjs";

const EXT_MIME = { pdf: "application/pdf", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp" };
const mimeDe = (blob, path = "") => {
  const t = String(blob?.type || "").toLowerCase();
  if (Object.values(EXT_MIME).includes(t)) return t;
  return EXT_MIME[String(path).split(".").pop()?.toLowerCase()] || "application/pdf";
};

/** Un WEBP no entra en pdf-lib: se pasa a PNG con un canvas. */
async function webpAPng(blob) {
  const bmp = await createImageBitmap(blob);
  const canvas = document.createElement("canvas");
  canvas.width = bmp.width; canvas.height = bmp.height;
  canvas.getContext("2d").drawImage(bmp, 0, 0);
  const png = await new Promise((ok, mal) => canvas.toBlob((b) => (b ? ok(b) : mal(new Error("No se pudo leer la foto."))), "image/png"));
  return new Uint8Array(await png.arrayBuffer());
}

/** Bytes del PDF sellado ANULADO a partir de un archivo (Blob/File). Si no se puede sellar, una hoja «ANULADO». */
export async function sellarArchivo(blob, { path = "", numero = "", cliente = "", leyenda = "" } = {}) {
  const { estamparAnulado, hojaAnulado } = await import("./mastin-docs-pdf.mjs");
  try {
    let mime = mimeDe(blob, path);
    let bytes;
    if (mime === "image/webp") { bytes = await webpAPng(blob); mime = "image/png"; } else bytes = new Uint8Array(await blob.arrayBuffer());
    return { bytes: await estamparAnulado(bytes, { mime, leyenda }), hoja: false };
  } catch {
    return { bytes: await hojaAnulado({ numero, cliente, leyenda }), hoja: true };
  }
}

async function subirPdf(supabase, numero, bytes) {
  const path = `anulados/remito-${String(numero || "sn").replace(/[^0-9-]/g, "") || "sn"}-${Date.now()}.pdf`;
  const { error } = await supabase.storage.from(MASTIN_BUCKET).upload(path, new Blob([bytes], { type: "application/pdf" }), { contentType: "application/pdf", upsert: false });
  if (error) throw new Error(`No se pudo guardar el PDF anulado: ${error.message}`);
  return path;
}

/**
 * Anula un remito de la lista. Sella el PDF guardado (si hay), lo sube como archivo nuevo y marca la fila. Devuelve
 * { row, modo: 'completo'|'respaldo', bytes, hoja } (bytes = PDF sellado, para mandarlo por mail si hace falta).
 */
export async function anularRemito(supabase, row, { motivo, por = "" }) {
  const at = new Date().toISOString();
  const leyenda = `${textoAnulado({ motivo, por, at })}`;
  let bytes = null;
  let hoja = false;
  let pdfPath = null;
  if (row.pdf_path) {
    const { data: blob, error } = await supabase.storage.from(MASTIN_BUCKET).download(row.pdf_path);
    const sellado = error || !blob
      ? { bytes: await (await import("./mastin-docs-pdf.mjs")).hojaAnulado({ numero: row.numero, cliente: row.cliente, leyenda }), hoja: true }
      : await sellarArchivo(blob, { path: row.pdf_path, numero: row.numero, cliente: row.cliente, leyenda });
    bytes = sellado.bytes; hoja = sellado.hoja;
    pdfPath = await subirPdf(supabase, row.numero, bytes);
  }
  const { completo, respaldo } = cambiosAnulacion(row, { motivo, por, at, pdfPath });
  let res = await supabase.from("mastin_remitos").update(completo).eq("id", row.id).select().maybeSingle();
  let modo = "completo";
  if (res.error && faltaMigracion(res.error)) {
    res = await supabase.from("mastin_remitos").update(respaldo).eq("id", row.id).select().maybeSingle();
    modo = "respaldo";
  }
  if (res.error) throw new Error(res.error.message || "No se pudo anular.");
  return { row: res.data || { ...row, ...(modo === "completo" ? completo : respaldo) }, modo, bytes, hoja };
}

/**
 * «Anular un remito hecho a mano» (número en papel, como el 1450): fila nueva ya anulada, con la foto/PDF sellado si la
 * subieron (el original también queda). fila y motivo vienen de validarAnuladoAMano. Devuelve { modo }.
 */
export async function registrarAnuladoAMano(supabase, { fila, motivo, file = null, por = "" }) {
  const at = new Date().toISOString();
  const leyenda = textoAnulado({ motivo, por, at });
  let pdf_path = null;
  let original = null;
  if (file) {
    original = rutaArchivo(file.name || "remito");
    const { error } = await supabase.storage.from(MASTIN_BUCKET).upload(original, file, { contentType: file.type, upsert: false });
    if (error) throw new Error(`No se pudo subir el archivo: ${error.message}`);
    const { bytes } = await sellarArchivo(file, { path: file.name, numero: fila.numero, cliente: fila.cliente, leyenda });
    pdf_path = await subirPdf(supabase, fila.numero, bytes);
  }
  const completo = { ...fila, pdf_path, estado: "anulado", anulado_at: at, anulado_por: por, anulado_motivo: motivo, pdf_original_path: original, updated_at: at };
  let res = await supabase.from("mastin_remitos").insert(completo);
  let modo = "completo";
  if (res.error && faltaMigracion(res.error)) {
    const respaldo = { ...fila, pdf_path, sistemas: `${marcaAnulado({ motivo, por, at, original: original || "" })}${fila.sistemas ? `\n${fila.sistemas}` : ""}`, updated_at: at };
    res = await supabase.from("mastin_remitos").insert(respaldo);
    modo = "respaldo";
  }
  if (res.error) throw new Error(res.error.message || "No se pudo registrar.");
  return { modo };
}

/** El talonario anota el número como usado (el último usado solo sube, nunca baja). */
export async function anotarNumeroUsado(numero) {
  const response = await adminFetch({ action: "mastin", op: "docs-guardar", tipo: "remito", numero });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "No se pudo anotar el número.");
  return data.docs;
}
