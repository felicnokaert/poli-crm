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
export const ASCENT = 0.82; // dónde cae la línea de base: arriba del recuadro + tamaño × ASCENT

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
    // Vectorial: la página del otro PDF se copia tal cual (un código de barras queda nítido a cualquier tamaño).
    // `clip` = recorte al contenido, en puntos del PDF de origen { left, bottom, right, top }.
    const src = await loadPdf(asset.bytes);
    const page = src.getPage(asset.page || 0);
    const [obj] = asset.clip ? await doc.embedPages([page], [asset.clip]) : await doc.embedPages([page]);
    embedded = { kind: 'pdf', obj };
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
  // Una fuente estándar por clave (item.font: 'Helvetica', 'Times-Bold'…; ver pdf-fonts.mjs). Helvetica si no dice.
  const fonts = new Map();
  const fontFor = async (key) => {
    const name = Object.values(StandardFonts).includes(key) ? key : StandardFonts.Helvetica;
    if (!fonts.has(name)) fonts.set(name, await out.embedFont(name));
    return fonts.get(name);
  };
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
        const font = await fontFor(item.font);
        const [cr, cg, cb] = hexToRgb(item.color || '#000000');
        const lines = safeText(font, item.text).split('\n');
        lines.forEach((line, i) => {
          if (!line) return;
          const u = item.x * DW;
          const v = item.y * DH + size * ASCENT + i * size * TEXT_LINE;
          const point = displayPointToPdf(u, v, box.width, box.height, rotation);
          added.drawText(line, { x: point.x + box.x, y: point.y + box.y, size, font, color: rgb(cr, cg, cb), rotate: degrees(rotation) });
        });
      } else if (item.type === 'cover') {
        const rect = displayRectToPdf(item, box, rotation);
        const [r, g, b] = hexToRgb(item.color);
        added.drawRectangle({ ...rect, color: rgb(r, g, b), borderWidth: 0 });
      } else if (item.type === 'image' || item.type === 'pdf') {
        const asset = assets[item.asset];
        if (!asset) continue;
        const embedded = await embedAsset(out, asset, assetCache);
        if (!embedded) continue;
        const spec = itemDrawSpec(item, box, rotation);
        if (embedded.kind === 'image') added.drawImage(embedded.obj, spec);
        else added.drawPage(embedded.obj, spec);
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
export function outputName(name = '', suffix = '', ext = 'pdf') {
  const ascii = (text) => String(text).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\x20-\x7e]/g, '');
  suffix = ascii(suffix);
  const base = ascii(name || 'documento').replace(/\.(pdf|png|jpe?g|zip)$/i, '').replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'documento';
  return `${base}${suffix ? ` ${suffix}` : ''}.${ext}`;
}

export const formatSize = (bytes = 0) => (bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);

// ——— 04/12 (2.ª tanda): tamaño libre, giro de lo agregado, borrar texto del PDF y guardar como imagen ———

export const PT_PER_MM = 72 / 25.4;

// Color de tapado: «#rrggbb» → [r, g, b] de 0 a 1. Blanco si no se entiende.
export function hexToRgb(hex = '#ffffff') {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '').trim());
  if (!m) return [1, 1, 1];
  const n = parseInt(m[1], 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

// Agrandar o achicar un recuadro tirando de una esquina ('nw', 'ne', 'sw', 'se'). La esquina de enfrente queda fija.
// dx, dy en fracciones de la página; pageW/pageH en puntos (para que «mantener proporción» sea la proporción real).
export function resizeRect(rect, corner, dx, dy, { keepRatio = true, pageW = 1, pageH = 1, min = 0.02 } = {}) {
  const west = corner.includes('w');
  const north = corner.includes('n');
  const ax = west ? rect.x + rect.w : rect.x; // esquina fija
  const ay = north ? rect.y + rect.h : rect.y;
  let w = rect.w + (west ? -dx : dx);
  let h = rect.h + (north ? -dy : dy);
  const maxW = west ? ax : 1 - ax;
  const maxH = north ? ay : 1 - ay;
  if (keepRatio && rect.w > 0 && rect.h > 0) {
    // Manda el lado que más se movió (en puntos); después se limita sin perder la proporción.
    const sw = w / rect.w;
    const sh = h / rect.h;
    let s = Math.abs(dx * pageW) >= Math.abs(dy * pageH) ? sw : sh;
    s = Math.max(s, min / rect.w, min / rect.h);
    s = Math.min(s, maxW / rect.w, maxH / rect.h);
    w = rect.w * s;
    h = rect.h * s;
  } else {
    w = Math.min(Math.max(w, min), maxW);
    h = Math.min(Math.max(h, min), maxH);
  }
  return { x: west ? ax - w : ax, y: north ? ay - h : ay, w, h };
}

// Tamaño en milímetros de lo agregado (pageW/pageH = tamaño de la página como se ve, en puntos).
export function sizeMm(item, pageW, pageH) {
  return { w: (item.w * pageW) / PT_PER_MM, h: (item.h * pageH) / PT_PER_MM };
}

// Poner el tamaño en mm. Con keepRatio, el otro lado acompaña. Queda dentro de la página (se corre si hace falta).
export function setSizeMm(item, { w, h } = {}, pageW, pageH, keepRatio = true) {
  const cur = sizeMm(item, pageW, pageH);
  let wMm = Number(w) > 0 ? Number(w) : cur.w;
  let hMm = Number(h) > 0 ? Number(h) : cur.h;
  if (keepRatio && cur.w > 0 && cur.h > 0) {
    if (Number(w) > 0 && !(Number(h) > 0)) hMm = wMm * (cur.h / cur.w);
    else if (Number(h) > 0 && !(Number(w) > 0)) wMm = hMm * (cur.w / cur.h);
  }
  const maxW = pageW / PT_PER_MM;
  const maxH = pageH / PT_PER_MM;
  if (keepRatio && (wMm > maxW || hMm > maxH)) {
    const s = Math.min(maxW / wMm, maxH / hMm);
    wMm *= s; hMm *= s;
  }
  const nw = Math.min(1, (Math.min(wMm, maxW) * PT_PER_MM) / pageW);
  const nh = Math.min(1, (Math.min(hMm, maxH) * PT_PER_MM) / pageH);
  return { ...item, w: nw, h: nh, x: Math.min(Math.max(0, item.x), 1 - nw), y: Math.min(Math.max(0, item.y), 1 - nh) };
}

// Girar 90° (como las agujas del reloj) una imagen o PDF agregado: gira sobre su centro y queda dentro de la página.
export function rotateItem(item, pageW, pageH) {
  const wPt = item.w * pageW;
  const hPt = item.h * pageH;
  let w = hPt / pageW;
  let h = wPt / pageH;
  if (w > 1 || h > 1) { const s = Math.min(1 / w, 1 / h); w *= s; h *= s; }
  const cx = item.x + item.w / 2;
  const cy = item.y + item.h / 2;
  const x = Math.min(Math.max(0, cx - w / 2), 1 - w);
  const y = Math.min(Math.max(0, cy - h / 2), 1 - h);
  return { ...item, x, y, w, h, rotate: norm((item.rotate || 0) + 90) };
}

// Lo que necesita pdf-lib para dibujar una imagen o página agregada, con su propio giro (item.rotate, como las agujas
// del reloj al verla) encima del giro de la página. El recuadro (x, y, w, h) es lo que ocupa COMO SE VE.
export function itemDrawSpec(item, box, pageRotation) {
  const R = norm(pageRotation);
  const r = norm(item.rotate || 0);
  const { width: DW, height: DH } = displaySize(box.width, box.height, R);
  const bw = item.w * DW;
  const bh = item.h * DH;
  const left = item.x * DW;
  const top = item.y * DH;
  // Dónde cae la esquina de abajo a la izquierda del contenido (al verlo derecho) según su giro.
  const corner = { 0: [left, top + bh], 90: [left, top], 180: [left + bw, top], 270: [left + bw, top + bh] }[r];
  const point = displayPointToPdf(corner[0], corner[1], box.width, box.height, R);
  const side = r % 180 === 0;
  return { x: point.x + (box.x || 0), y: point.y + (box.y || 0), width: side ? bw : bh, height: side ? bh : bw, rotate: degrees(norm(R - r)) };
}

// Parte un texto en palabras con la posición de cada una (fracciones 0–1 del ancho del texto).
// measure(texto) da el ancho relativo (por defecto, cantidad de letras).
export function splitWords(str = '', measure = (text) => text.length) {
  const text = String(str);
  const total = measure(text) || 1;
  const out = [];
  const re = /\S+/g;
  let m;
  while ((m = re.exec(text))) {
    const start = measure(text.slice(0, m.index)) / total;
    const end = measure(text.slice(0, m.index + m[0].length)) / total;
    out.push({ text: m[0], start: Math.max(0, start), end: Math.min(1, end) });
  }
  return out;
}

// Palabras de una página a partir del texto que da pdfjs (getTextContent). toView(x, y) pasa un punto del PDF a
// puntos de la página como se ve (viewport.convertToViewportPoint con escala 1); viewW/viewH = tamaño como se ve.
// Devuelve [{ id, line, text, x, y, w, h }] en fracciones de la página.
export function textWords(items = [], { toView, viewW, viewH, measure = null } = {}) {
  const words = [];
  items.forEach((item, line) => {
    if (!item || typeof item.str !== 'string' || !item.str.trim() || !(item.width > 0)) return;
    const [a, b, c, d, e, f] = item.transform || [];
    const len = Math.hypot(a, b) || 1;
    const fontH = Math.hypot(c, d) || item.height || 10;
    const ux = a / len; const uy = b / len; // hacia donde avanza el texto
    const vx = -uy; const vy = ux; // hacia arriba del renglón
    const parts = splitWords(item.str, measure ? (text) => measure(text, item) : undefined);
    parts.forEach((part, i) => {
      const s0 = part.start * item.width;
      const s1 = part.end * item.width;
      const corners = [[s0, -0.24], [s1, -0.24], [s0, 0.92], [s1, 0.92]].map(([s, k]) => toView(e + ux * s + vx * fontH * k, f + uy * s + vy * fontH * k));
      const xs = corners.map((p) => p[0]);
      const ys = corners.map((p) => p[1]);
      const x0 = Math.max(0, Math.min(...xs)); const x1 = Math.min(viewW, Math.max(...xs));
      const y0 = Math.max(0, Math.min(...ys)); const y1 = Math.min(viewH, Math.max(...ys));
      if (x1 <= x0 || y1 <= y0) return;
      // Línea de base (como se ve): para escribir el reemplazo en el mismo renglón.
      const base = toView(e + ux * s0, f + uy * s0);
      words.push({ id: `${line}:${i}`, line, text: part.text, x: x0 / viewW, y: y0 / viewH, w: (x1 - x0) / viewW, h: (y1 - y0) / viewH, fontSize: fontH, baseline: base[1] / viewH, fontName: item.fontName || '', transform: item.transform || null });
    });
  });
  return words;
}

// Palabras que toca un recuadro (fracciones).
export function wordsInRect(words, rect) {
  return words.filter((w) => w.x < rect.x + rect.w && w.x + w.w > rect.x && w.y < rect.y + rect.h && w.y + w.h > rect.y);
}

// Todas las palabras de los renglones de las elegidas.
export function expandToLines(words, ids) {
  const lines = new Set(words.filter((w) => ids.has(w.id)).map((w) => w.line));
  return new Set(words.filter((w) => lines.has(w.line)).map((w) => w.id));
}

// Las palabras elegidas pasan a ser rectángulos para tapar: las seguidas del mismo renglón se juntan en uno.
export function coversForWords(words, ids, { color = '#ffffff', pad = 0.002 } = {}) {
  const chosen = words.filter((w) => ids.has(w.id)).sort((p, q) => p.line - q.line || p.x - q.x);
  const groups = [];
  for (const w of chosen) {
    const last = groups[groups.length - 1];
    const idx = Number(String(w.id).split(':')[1]);
    if (last && last.line === w.line && last.idx + 1 === idx) {
      const x1 = Math.max(last.x + last.w, w.x + w.w); const y1 = Math.max(last.y + last.h, w.y + w.h);
      last.x = Math.min(last.x, w.x); last.y = Math.min(last.y, w.y); last.w = x1 - last.x; last.h = y1 - last.y;
      last.idx = idx; last.text += ` ${w.text}`; last.fontSize = Math.max(last.fontSize, w.fontSize || 0);
    } else groups.push({ line: w.line, idx, x: w.x, y: w.y, w: w.w, h: w.h, text: w.text, fontSize: w.fontSize || 0, baseline: w.baseline ?? null, style: w.style || null });
  }
  return groups.map((g) => {
    const x = Math.max(0, g.x - pad); const y = Math.max(0, g.y - pad);
    // Con `color: 'auto'` se tapa con el fondo medido alrededor de la palabra (style.background), si se conoce.
    const fill = color === 'auto' ? (g.style?.background || '#ffffff') : color;
    return { type: 'cover', color: fill, fromText: true, x, y, w: Math.min(1 - x, g.w + pad * 2), h: Math.min(1 - y, g.h + pad * 2), text: g.text, fontSize: g.fontSize, baseline: g.baseline, style: g.style };
  });
}

// ZIP sin comprimir (las imágenes ya vienen comprimidas): sin librerías.
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();
export function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) c = CRC_TABLE[(c ^ bytes[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
export function zipFiles(files = [], date = new Date()) {
  const enc = new TextEncoder();
  const dosTime = ((date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1)) & 0xffff;
  const dosDate = (((date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate()) & 0xffff;
  const locals = []; const centrals = [];
  let offset = 0;
  for (const file of files) {
    const name = enc.encode(file.name);
    const data = file.bytes;
    const crc = crc32(data);
    const local = new Uint8Array(30 + name.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true); lv.setUint16(4, 20, true); lv.setUint16(6, 0x0800, true); lv.setUint16(8, 0, true);
    lv.setUint16(10, dosTime, true); lv.setUint16(12, dosDate, true); lv.setUint32(14, crc, true);
    lv.setUint32(18, data.length, true); lv.setUint32(22, data.length, true); lv.setUint16(26, name.length, true); lv.setUint16(28, 0, true);
    local.set(name, 30);
    const central = new Uint8Array(46 + name.length);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true); cv.setUint16(4, 20, true); cv.setUint16(6, 20, true); cv.setUint16(8, 0x0800, true); cv.setUint16(10, 0, true);
    cv.setUint16(12, dosTime, true); cv.setUint16(14, dosDate, true); cv.setUint32(16, crc, true);
    cv.setUint32(20, data.length, true); cv.setUint32(24, data.length, true); cv.setUint16(28, name.length, true);
    cv.setUint32(42, offset, true);
    central.set(name, 46);
    locals.push(local, data); centrals.push(central);
    offset += local.length + data.length;
  }
  const centralSize = centrals.reduce((sum, c) => sum + c.length, 0);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true); ev.setUint16(8, files.length, true); ev.setUint16(10, files.length, true);
  ev.setUint32(12, centralSize, true); ev.setUint32(16, offset, true);
  const out = new Uint8Array(offset + centralSize + 22);
  let at = 0;
  for (const part of [...locals, ...centrals, end]) { out.set(part, at); at += part.length; }
  return out;
}

// Nombre de cada imagen al guardar como PNG/JPG: «documento - pag 01.png».
export function pageImageName(name, index, total, ext) {
  const digits = String(total).length;
  return outputName(name, total > 1 ? `- pag ${String(index + 1).padStart(Math.max(2, digits), '0')}` : '', ext);
}

// ── 5/12 · Pantalla tipo Nitro PDF Pro: deshacer/rehacer, zoom y operaciones sobre varias páginas ──
// Historial simple: `past` guarda las listas de páginas anteriores (lo último al final) y `future` lo deshecho.
export const HISTORY_LIMIT = 60;
export const emptyHistory = () => ({ past: [], future: [] });
export function historyPush(history, snapshot, limit = HISTORY_LIMIT) {
  const past = [...(history?.past || []), snapshot];
  return { past: past.length > limit ? past.slice(past.length - limit) : past, future: [] };
}
export function historyUndo(history, current) {
  const past = history?.past || [];
  if (!past.length) return null;
  return { history: { past: past.slice(0, -1), future: [current, ...(history.future || [])] }, value: past[past.length - 1] };
}
export function historyRedo(history, current) {
  const future = history?.future || [];
  if (!future.length) return null;
  return { history: { past: [...(history.past || []), current], future: future.slice(1) }, value: future[0] };
}

// Zoom: 1 = tamaño real (1 punto del PDF = 96/72 píxeles CSS, como Nitro al 100 %).
export const PX_PER_PT = 96 / 72;
export const ZOOM_STEPS = [0.25, 0.33, 0.5, 0.67, 0.75, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4];
export const ZOOM_MIN = ZOOM_STEPS[0];
export const ZOOM_MAX = ZOOM_STEPS[ZOOM_STEPS.length - 1];
export function zoomStep(zoom, dir) {
  const z = Number(zoom) || 1;
  if (dir > 0) return ZOOM_STEPS.find((step) => step > z * 1.02) ?? ZOOM_MAX;
  return [...ZOOM_STEPS].reverse().find((step) => step < z / 1.02) ?? ZOOM_MIN;
}
// Zoom para que la página más ancha entre justo en el ancho disponible (con su margen).
export function fitWidthZoom(availablePx, widestPt, margin = 48) {
  if (!(availablePx > 0) || !(widestPt > 0)) return 1;
  return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, (availablePx - margin) / (widestPt * PX_PER_PT)));
}

// Varias páginas a la vez (las elegidas en las miniaturas). `keys` es un Set de page.key.
export function insertPages(pages, at, added) {
  const pos = Math.max(0, Math.min(Number.isFinite(at) ? at : pages.length, pages.length));
  return [...pages.slice(0, pos), ...added, ...pages.slice(pos)];
}
// Girar: las páginas que ya tienen algo agregado no se giran (se movería lo agregado); se informan aparte.
export function rotatePages(pages, keys, delta = 90) {
  const skipped = [];
  const next = pages.map((page) => {
    if (!keys.has(page.key)) return page;
    if ((page.items || []).length) { skipped.push(page.key); return page; }
    return { ...page, rotate: norm((page.rotate || 0) + delta) };
  });
  return { pages: skipped.length === keys.size ? pages : next, skipped };
}
export function removePages(pages, keys) {
  return pages.filter((page) => !keys.has(page.key));
}
// Mover las elegidas un lugar antes (-1) o después (+1), en bloque, sin pasar los bordes.
export function movePagesBy(pages, keys, delta) {
  const next = [...pages];
  const order = delta < 0 ? next.map((_, i) => i) : next.map((_, i) => next.length - 1 - i);
  for (const i of order) {
    if (!keys.has(next[i].key)) continue;
    const j = i + (delta < 0 ? -1 : 1);
    if (j < 0 || j >= next.length || keys.has(next[j].key)) continue;
    [next[i], next[j]] = [next[j], next[i]];
  }
  return next.every((page, i) => page === pages[i]) ? pages : next;
}
// Elegir en las miniaturas como en Nitro/Windows: clic = solo esa; Ctrl = sumar/sacar; Mayús = el tramo.
export function pickPages(pages, current, key, { ctrl = false, shift = false, anchor = '' } = {}) {
  if (shift && anchor) {
    const a = pages.findIndex((page) => page.key === anchor);
    const b = pages.findIndex((page) => page.key === key);
    if (a >= 0 && b >= 0) {
      const [from, to] = a < b ? [a, b] : [b, a];
      return new Set(pages.slice(from, to + 1).map((page) => page.key));
    }
  }
  if (ctrl) {
    const next = new Set(current);
    if (next.has(key)) next.delete(key); else next.add(key);
    return next;
  }
  return new Set([key]);
}
