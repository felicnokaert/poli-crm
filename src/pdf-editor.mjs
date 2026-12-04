// Editor de PDF (04/12, Felipe: «reemplazar Nitro PDF»). Lógica SIN pantalla, todo en el navegador: los archivos no
// se suben a ningún lado. Usa pdf-lib (la misma de la firma del remito de Entregas). La pantalla es src/PdfEditor.jsx.
//
// Modelo:
//  - sources: los archivos abiertos [{ name, bytes }] (las fotos se pasan a PDF de una página con imageToPdf).
//  - pages: la lista de páginas del documento final, en orden: { key, src, index, rotate, items }.
//    `rotate` es lo que se giró en el editor (se suma al giro que ya traía la página).
//  - items: lo que se agrega sobre la página, en FRACCIONES de la página como se ve (ya girada), con origen arriba a
//    la izquierda: { type: 'text'|'image'|'cover'|'pdf', x, y, w, h, text, size, asset }.
//    'cover' = tapar (rectángulo blanco). Una página con algo tapado se guarda como IMAGEN, así lo tapado no se puede
//    recuperar copiando el texto de abajo (idea de la tarjeta: «para que el precio quede borrado de verdad»).
import { PDFDocument, StandardFonts, degrees, rgb } from 'pdf-lib';

export const MAX_FILE_MB = 60;
export const TEXT_LINE = 1.2; // alto de renglón (× tamaño de letra)
const ASCENT = 0.82;

export const norm = (angle = 0) => ((Math.round(Number(angle) / 90) * 90) % 360 + 360) % 360;

export const isPdf = (bytes) => bytes && bytes.length > 4 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46; // %PDF
export const isPng = (bytes) => bytes && bytes.length > 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
export const isJpg = (bytes) => bytes && bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
export function fileKind(bytes) {
  if (isPdf(bytes)) return 'pdf';
  if (isPng(bytes)) return 'png';
  if (isJpg(bytes)) return 'jpg';
  return '';
}

async function loadPdf(bytes) {
  return PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
}

// Una foto (PNG o JPG) pasa a ser un PDF de una página. Se achica a lo ancho de una A4 (595 pt) si es más grande.
export async function imageToPdf(bytes) {
  const kind = fileKind(bytes);
  if (kind !== 'png' && kind !== 'jpg') throw new Error('La imagen tiene que ser PNG o JPG.');
  const doc = await PDFDocument.create();
  const image = kind === 'png' ? await doc.embedPng(bytes) : await doc.embedJpg(bytes);
  const scale = Math.min(1, 595 / image.width, 842 / image.height);
  const width = Math.max(1, image.width * scale);
  const height = Math.max(1, image.height * scale);
  const page = doc.addPage([width, height]);
  page.drawImage(image, { x: 0, y: 0, width, height });
  return doc.save();
}

function fieldInfo(field) {
  const type = field.constructor?.name || '';
  const name = field.getName();
  try {
    if (type === 'PDFTextField') return { name, type: 'text', value: field.getText() || '' };
    if (type === 'PDFCheckBox') return { name, type: 'check', value: field.isChecked() };
    if (type === 'PDFDropdown') return { name, type: 'choice', value: field.getSelected()?.[0] || '', options: field.getOptions() };
    if (type === 'PDFOptionList') return { name, type: 'choice', value: field.getSelected()?.[0] || '', options: field.getOptions() };
    if (type === 'PDFRadioGroup') return { name, type: 'choice', value: field.getSelected() || '', options: field.getOptions() };
  } catch { /* campo raro: se ignora */ }
  return null;
}

// Qué trae un archivo: páginas (tamaño y giro) y campos de formulario que se pueden completar.
export async function readSource(bytes) {
  const doc = await loadPdf(bytes);
  const pages = doc.getPages().map((page) => {
    const box = page.getCropBox();
    return { width: box.width, height: box.height, rotation: norm(page.getRotation().angle) };
  });
  let fields = [];
  try { fields = doc.getForm().getFields().map(fieldInfo).filter(Boolean); } catch { fields = []; }
  return { pageCount: pages.length, pages, fields };
}

// Lista de páginas inicial de un archivo (todas, en orden, sin girar).
let keySeq = 0;
export const pageKey = () => `p${Date.now().toString(36)}${(keySeq += 1).toString(36)}`;
export function pagesOf(src, count) {
  return Array.from({ length: count }, (_, index) => ({ key: pageKey(), src, index, rotate: 0, items: [] }));
}

// Mover, girar y borrar (devuelven una lista nueva; no tocan la original).
export function movePage(pages, from, to) {
  if (from === to || from < 0 || from >= pages.length) return pages;
  const next = [...pages];
  const [page] = next.splice(from, 1);
  next.splice(Math.max(0, Math.min(to, next.length)), 0, page);
  return next;
}
export function rotatePage(pages, at, delta = 90) {
  return pages.map((page, i) => (i === at ? { ...page, rotate: norm(page.rotate + delta) } : page));
}
export function removePage(pages, at) {
  return pages.filter((_, i) => i !== at);
}

// Tamaño de la página COMO SE VE (girada) a partir del tamaño sin girar.
export function displaySize(width, height, rotation) {
  return norm(rotation) % 180 === 0 ? { width, height } : { width: height, height: width };
}

// Un punto de la página como se ve (u desde la izquierda, v desde arriba, en puntos) → coordenadas del PDF sin girar
// (x desde la izquierda, y desde abajo). W y H son el tamaño SIN girar.
export function displayPointToPdf(u, v, W, H, rotation) {
  switch (norm(rotation)) {
    case 90: return { x: v, y: u };
    case 180: return { x: W - u, y: v };
    case 270: return { x: W - v, y: H - u };
    default: return { x: u, y: H - v };
  }
}

// Un rectángulo en fracciones de la página como se ve → lo que necesita pdf-lib para dibujarlo derecho:
// esquina de abajo a la izquierda (como se ve), ancho, alto y giro (el mismo de la página, así queda derecho al verla).
export function displayRectToPdf(rect, box, rotation) {
  const { width: DW, height: DH } = displaySize(box.width, box.height, rotation);
  const u = rect.x * DW;
  const v = (rect.y + rect.h) * DH;
  const point = displayPointToPdf(u, v, box.width, box.height, rotation);
  return { x: point.x + (box.x || 0), y: point.y + (box.y || 0), width: rect.w * DW, height: rect.h * DH, rotate: degrees(norm(rotation)) };
}

// Saca lo que la letra de pdf-lib (Helvetica, WinAnsi) no puede escribir: acentos y ñ sí; emojis no.
export function safeText(font, text = '') {
  const allowed = new Set(font.getCharacterSet());
  return Array.from(String(text).replace(/\r/g, '')).map((char) => (char === '\n' || allowed.has(char.codePointAt(0)) ? char : '?')).join('');
}

// Alto de un texto (en fracción de la página) para el recuadro del editor.
export function textBoxSize(text, size, pageW, pageH, measure = (line) => line.length * size * 0.5) {
  const lines = String(text || ' ').split('\n');
  const width = Math.max(...lines.map((line) => measure(line || ' ')));
  return { w: Math.min(1, (width + size * 0.2) / pageW), h: Math.min(1, (lines.length * size * TEXT_LINE) / pageH) };
}

// Completa los campos del formulario y los deja fijos (si no, se rompen al juntar páginas de varios archivos).
export function fillForm(doc, values = {}) {
  let form;
  try { form = doc.getForm(); } catch { return 0; }
  const fields = form.getFields();
  if (!fields.length) return 0;
  let filled = 0;
  for (const field of fields) {
    const name = field.getName();
    if (!(name in values)) continue;
    const value = values[name];
    const type = field.constructor?.name || '';
    try {
      if (type === 'PDFTextField') field.setText(String(value ?? ''));
      else if (type === 'PDFCheckBox') (value ? field.check() : field.uncheck());
      else if (type === 'PDFDropdown' || type === 'PDFOptionList' || type === 'PDFRadioGroup') { if (value) field.select(String(value)); }
      else continue;
      filled += 1;
    } catch { /* valor que el campo no acepta: queda como estaba */ }
  }
  try { form.flatten(); } catch { /* algunos formularios no se pueden fijar: quedan como vienen */ }
  return filled;
}

export const needsRaster = (page) => (page.items || []).some((item) => item.type === 'cover');

async function embedAsset(doc, asset, cache) {
  if (cache.has(asset)) return cache.get(asset);
  let embedded = null;
  const kind = asset.kind || fileKind(asset.bytes);
  if (kind === 'png') embedded = { kind: 'image', obj: await doc.embedPng(asset.bytes) };
  else if (kind === 'jpg') embedded = { kind: 'image', obj: await doc.embedJpg(asset.bytes) };
  else if (kind === 'pdf') {
    const [page] = await doc.embedPdf(asset.bytes, [asset.page || 0]);
    embedded = { kind: 'pdf', obj: page };
  }
  cache.set(asset, embedded);
  return embedded;
}

// Arma el PDF final.
//  rasterize(bytes, pageIndex) → { bytes, kind: 'jpg'|'png' } con la página COMO SE VE dibujada como imagen (lo hace
//  el navegador con pdfjs). Se usa para las páginas con algo tapado y, con `compress`, para todas.
export async function buildPdf({ sources = [], pages = [], assets = {}, formValues = {}, rasterize = null, compress = false, title = '' } = {}) {
  if (!pages.length) throw new Error('No hay páginas para guardar.');
  const out = await PDFDocument.create();
  const font = await out.embedFont(StandardFonts.Helvetica);
  const loaded = new Map();
  const assetCache = new Map();
  for (const page of pages) {
    if (!loaded.has(page.src)) {
      const source = sources[page.src];
      if (!source) throw new Error('Falta un archivo de origen.');
      const doc = await loadPdf(source.bytes);
      fillForm(doc, formValues[page.src] || {});
      loaded.set(page.src, doc);
    }
  }
  for (const page of pages) {
    const doc = loaded.get(page.src);
    const [copy] = await out.copyPages(doc, [page.index]);
    const added = out.addPage(copy);
    const rotation = norm(added.getRotation().angle + (page.rotate || 0));
    added.setRotation(degrees(rotation));
    const box = added.getCropBox();
    const { width: DW, height: DH } = displaySize(box.width, box.height, rotation);
    for (const item of page.items || []) {
      if (item.type === 'text') {
        const size = Math.max(4, Number(item.size) || 12);
        const lines = safeText(font, item.text).split('\n');
        lines.forEach((line, i) => {
          if (!line) return;
          const u = item.x * DW;
          const v = item.y * DH + size * ASCENT + i * size * TEXT_LINE;
          const point = displayPointToPdf(u, v, box.width, box.height, rotation);
          added.drawText(line, { x: point.x + box.x, y: point.y + box.y, size, font, color: rgb(0, 0, 0), rotate: degrees(rotation) });
        });
      } else if (item.type === 'cover') {
        const rect = displayRectToPdf(item, box, rotation);
        added.drawRectangle({ ...rect, color: rgb(1, 1, 1), borderWidth: 0 });
      } else if (item.type === 'image' || item.type === 'pdf') {
        const asset = assets[item.asset];
        if (!asset) continue;
        const embedded = await embedAsset(out, asset, assetCache);
        if (!embedded) continue;
        const rect = displayRectToPdf(item, box, rotation);
        if (embedded.kind === 'image') added.drawImage(embedded.obj, rect);
        else added.drawPage(embedded.obj, { x: rect.x, y: rect.y, width: rect.width, height: rect.height, rotate: rect.rotate });
      }
    }
  }
  if (title) out.setTitle(title);
  out.setProducer('Poliplast App · Editor de PDF');
  const vector = await out.save({ useObjectStreams: true });
  const covered = pages.map((page, i) => (needsRaster(page) ? i : -1)).filter((i) => i >= 0);
  if (!covered.length && !compress) return vector;
  if (typeof rasterize !== 'function') throw new Error('No se puede tapar ni achicar sin dibujar la página como imagen.');
  const normal = covered.length ? await rasterPages(vector, covered, rasterize, title) : vector;
  if (!compress) return normal;
  // Achicar: todas las páginas como imagen, pero si así pesa MÁS (un PDF de texto ya es liviano) queda el normal.
  const small = await rasterPages(vector, pages.map((_, i) => i), rasterize, title);
  return small.length < normal.length ? small : normal;
}

// Reemplaza las páginas indicadas por una imagen de cómo se ven (tapado de verdad / archivo más liviano).
export async function rasterPages(bytes, indexes, rasterize, title = '') {
  const src = await loadPdf(bytes);
  const out = await PDFDocument.create();
  const wanted = new Set(indexes);
  const count = src.getPageCount();
  for (let i = 0; i < count; i += 1) {
    const page = src.getPage(i);
    if (!wanted.has(i)) {
      const [copy] = await out.copyPages(src, [i]);
      out.addPage(copy);
      continue;
    }
    const box = page.getCropBox();
    const { width, height } = displaySize(box.width, box.height, page.getRotation().angle);
    const image = await rasterize(bytes, i);
    const kind = image?.kind || fileKind(image?.bytes);
    const embedded = kind === 'png' ? await out.embedPng(image.bytes) : await out.embedJpg(image.bytes);
    const target = out.addPage([width, height]);
    target.drawImage(embedded, { x: 0, y: 0, width, height });
  }
  if (title) out.setTitle(title);
  out.setProducer('Poliplast App · Editor de PDF');
  return out.save({ useObjectStreams: true });
}

// Nombre del archivo a descargar.
// Sin acentos: algunos Chrome descargan como «download» si el nombre los tiene (visto en las pruebas).
export function outputName(name = '', suffix = '') {
  const ascii = (text) => String(text).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\x20-\x7e]/g, '');
  suffix = ascii(suffix);
  const base = ascii(name || 'documento').replace(/\.pdf$/i, '').replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'documento';
  return `${base}${suffix ? ` ${suffix}` : ''}.pdf`;
}

export const formatSize = (bytes = 0) => (bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);
