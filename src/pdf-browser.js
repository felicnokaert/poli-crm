// Editor de PDF: lo que necesita el navegador (dibujar páginas con pdfjs, guardar recientes y firmas en ESTE equipo).
// Nada sale del navegador: ni los PDF, ni las firmas, ni los recientes.
import * as pdfjsLib from "pdfjs-dist";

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

export function downloadBytes(bytes, name) {
  const url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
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
