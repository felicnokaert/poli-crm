// Editor de PDF: lo que necesita el navegador (dibujar páginas con pdfjs, guardar recientes y firmas en ESTE equipo).
// Nada sale del navegador: ni los PDF, ni las firmas, ni los recientes.
import * as pdfjsLib from "pdfjs-dist";
import { dominantColors, readStyledWords } from "./pdf-fonts.mjs";

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).href;

// pdfjs se queda con el buffer que le pasan: siempre una copia.
export async function openForRender(bytes) {
  return pdfjsLib.getDocument({ data: bytes.slice(), isEvalSupported: false }).promise;
}

// Dibuja una página (index desde 0) con el giro total pedido, a un ancho máximo en píxeles (CSS).
export async function renderPage(doc, index, { rotation = null, maxWidth = 200, scaleCap = 3 } = {}) {
  const page = await doc.getPage(index + 1);
  const rot = rotation == null ? page.rotate : rotation;
  const base = page.getViewport({ scale: 1, rotation: rot });
  const ratio = typeof window !== "undefined" ? Math.min(2, window.devicePixelRatio || 1) : 1;
  const scale = Math.min(scaleCap, maxWidth / base.width) * ratio;
  const viewport = page.getViewport({ scale, rotation: rot });
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.floor(viewport.width));
  canvas.height = Math.max(1, Math.floor(viewport.height));
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvas, canvasContext: ctx, viewport }).promise;
  return { canvas, width: base.width, height: base.height };
}

function canvasBytes(canvas, type, quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(async (blob) => {
      if (!blob) { reject(new Error("No se pudo dibujar la página.")); return; }
      resolve(new Uint8Array(await blob.arrayBuffer()));
    }, type, quality);
  });
}

// Para buildPdf: la página como se ve, en JPG. `quality` alta para tapar; más baja para achicar.
export function rasterizer({ dpi = 150, quality = 0.85 } = {}) {
  const cache = new Map();
  return async (bytes, index) => {
    if (!cache.has(bytes)) cache.set(bytes, await openForRender(bytes));
    const doc = cache.get(bytes);
    const page = await doc.getPage(index + 1);
    const viewport = page.getViewport({ scale: dpi / 72 });
    const canvas = document.createElement("canvas");
    canvas.width = Math.floor(viewport.width);
    canvas.height = Math.floor(viewport.height);
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvas, canvasContext: ctx, viewport }).promise;
    return { bytes: await canvasBytes(canvas, "image/jpeg", quality), kind: "jpg" };
  };
}

export async function fileBytes(file) {
  return new Uint8Array(await file.arrayBuffer());
}

export function downloadBytes(bytes, name, type = "application/pdf") {
  const url = URL.createObjectURL(new Blob([bytes], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

export function dataUrlBytes(dataUrl = "") {
  const base64 = String(dataUrl).split(",")[1] || "";
  const binary = atob(base64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
  return out;
}

// Firmas guardadas en ESTE equipo (localStorage). Hasta 6.
const SIGN_KEY = "poliplast-pdf-firmas";
export function readSignatures() {
  try {
    const list = JSON.parse(localStorage.getItem(SIGN_KEY) || "[]");
    return Array.isArray(list) ? list.filter((item) => item && typeof item.dataUrl === "string" && item.dataUrl.startsWith("data:image/")) : [];
  } catch { return []; }
}
export function saveSignatures(list) {
  try { localStorage.setItem(SIGN_KEY, JSON.stringify(list.slice(0, 6))); return true; } catch { return false; }
}

// Documentos recientes en ESTE equipo (IndexedDB): lo último que se descargó, para volver a abrirlo o borrarlo.
const DB = "poliplast-pdf";
const STORE = "recientes";
const MAX_RECENTS = 8;
function openDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") { reject(new Error("sin almacenamiento")); return; }
    const request = indexedDB.open(DB, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: "id" });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
function run(mode, fn) {
  return openDb().then((db) => new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const result = fn(tx.objectStore(STORE));
    tx.oncomplete = () => { db.close(); resolve(result?.result ?? result); };
    tx.onerror = () => { db.close(); reject(tx.error); };
  }));
}
export async function listRecents() {
  try {
    const rows = await run("readonly", (store) => store.getAll());
    return (rows || []).sort((a, b) => String(b.at).localeCompare(String(a.at)));
  } catch { return []; }
}
export async function addRecent({ name, bytes }) {
  try {
    const row = { id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, name, at: new Date().toISOString(), size: bytes.length, bytes };
    await run("readwrite", (store) => store.put(row));
    const rows = await listRecents();
    for (const old of rows.slice(MAX_RECENTS)) await removeRecent(old.id);
    return true;
  } catch { return false; }
}
export async function removeRecent(id) {
  try { await run("readwrite", (store) => store.delete(id)); return true; } catch { return false; }
}

// Palabras de una página (para «Seleccionar texto»), en fracciones de la página como se ve. Vacío si es una foto.
// 5/12: cada palabra trae `style` (fuente estándar más parecida, tamaño, color y fondo; ver pdf-fonts.mjs). El fondo se
// mide en la página dibujada (para tapar con el mismo color aunque el papel no sea blanco).
let wordCtx = null;
export async function pageWords(doc, index, rotation) {
  const page = await doc.getPage(index + 1);
  if (!wordCtx && typeof document !== "undefined") wordCtx = document.createElement("canvas").getContext("2d");
  const measure = wordCtx ? (text, item, styles) => {
    const family = styles?.[item.fontName]?.fontFamily || "sans-serif";
    wordCtx.font = `100px ${family}`;
    return wordCtx.measureText(text).width;
  } : null;
  let sample = null;
  try {
    const SCALE = 1.5;
    const viewport = page.getViewport({ scale: SCALE, rotation });
    const canvas = typeof document !== "undefined" ? document.createElement("canvas") : null;
    const ctx = canvas?.getContext("2d", { willReadFrequently: true });
    if (ctx) {
      canvas.width = Math.max(1, Math.floor(viewport.width));
      canvas.height = Math.max(1, Math.floor(viewport.height));
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvas, canvasContext: ctx, viewport }).promise;
      sample = (word) => {
        // Un poco más grande que la palabra: así entra el fondo de alrededor.
        const pad = 2;
        const x = Math.max(0, Math.floor(word.x * canvas.width) - pad);
        const y = Math.max(0, Math.floor(word.y * canvas.height) - pad);
        const w = Math.min(canvas.width - x, Math.ceil(word.w * canvas.width) + pad * 2);
        const h = Math.min(canvas.height - y, Math.ceil(word.h * canvas.height) + pad * 2);
        if (w < 1 || h < 1) return null;
        try { return dominantColors(ctx.getImageData(x, y, w, h).data); } catch { return null; }
      };
    }
  } catch { sample = null; }
  return readStyledWords(page, { rotation, OPS: pdfjsLib.OPS, measure, sample });
}

// Una página de otro PDF para insertarla (el CAI): busca dónde hay tinta para recortar el blanco de alrededor.
// Devuelve el recorte en puntos del PDF (para pdf-lib), la vista previa recortada y el giro que ya traía la página.
export async function pdfPageForInsert(doc, index, { trim = true } = {}) {
  const page = await doc.getPage(index + 1);
  const base = page.getViewport({ scale: 1, rotation: 0 });
  const scale = Math.min(3, 1400 / Math.max(base.width, base.height));
  const viewport = page.getViewport({ scale, rotation: 0 });
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.floor(viewport.width));
  canvas.height = Math.max(1, Math.floor(viewport.height));
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvas, canvasContext: ctx, viewport }).promise;
  let x0 = 0; let y0 = 0; let x1 = canvas.width; let y1 = canvas.height;
  if (trim) {
    const { data, width, height } = ctx.getImageData(0, 0, canvas.width, canvas.height);
    let minX = width; let minY = height; let maxX = -1; let maxY = -1;
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const i = (y * width + x) * 4;
        if (data[i] < 240 || data[i + 1] < 240 || data[i + 2] < 240) {
          if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y;
        }
      }
    }
    if (maxX >= minX && maxY >= minY) {
      const pad = Math.round(4 * scale); // 4 pt de aire
      x0 = Math.max(0, minX - pad); y0 = Math.max(0, minY - pad);
      x1 = Math.min(width, maxX + 1 + pad); y1 = Math.min(height, maxY + 1 + pad);
    }
  }
  const out = document.createElement("canvas");
  out.width = x1 - x0;
  out.height = y1 - y0;
  out.getContext("2d").drawImage(canvas, x0, y0, out.width, out.height, 0, 0, out.width, out.height);
  // Siempre con recorte (aunque sea la página entera): así se usa la misma caja que se ve (CropBox), no la MediaBox.
  const [vx0, , , vy1] = page.view; // [izq, abajo, der, arriba] del PDF
  const clip = { left: vx0 + x0 / scale, right: vx0 + x1 / scale, top: vy1 - y0 / scale, bottom: vy1 - y1 / scale };
  return { url: out.toDataURL("image/png"), ratio: out.height / out.width, clip, rotation: page.rotate || 0, pageCount: doc.numPages };
}

// Guardar como PNG o JPG: cada página del PDF ya armado, dibujada como imagen.
export async function pdfToImages(bytes, { format = "png", dpi = 150, quality = 0.9 } = {}) {
  const doc = await openForRender(bytes);
  const type = format === "jpg" ? "image/jpeg" : "image/png";
  const out = [];
  try {
    for (let i = 0; i < doc.numPages; i += 1) {
      const page = await doc.getPage(i + 1);
      const viewport = page.getViewport({ scale: dpi / 72 });
      const canvas = document.createElement("canvas");
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvas, canvasContext: ctx, viewport }).promise;
      out.push(await canvasBytes(canvas, type, quality));
      canvas.width = 0; canvas.height = 0;
    }
  } finally { doc.destroy?.(); }
  return out;
}
