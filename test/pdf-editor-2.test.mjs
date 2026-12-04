// Editor de PDF, 2.ª tanda (04/12): tamaño libre, giro de lo agregado, PDF insertado vectorial y recortado,
// borrar texto del PDF y guardar como imagen (ZIP). PDFs de prueba armados acá mismo (nada real).
import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { PDFDocument, StandardFonts, degrees } from 'pdf-lib';
import {
  PT_PER_MM, buildPdf, coversForWords, crc32, expandToLines, hexToRgb, itemDrawSpec, outputName, pageImageName, pagesOf,
  resizeRect, rotateItem, setSizeMm, sizeMm, splitWords, textWords, wordsInRect, zipFiles,
} from '../src/pdf-editor.mjs';

const near = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps;
const PNG = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'));

async function samplePdf(sizes, { rotate = 0, lines = [] } = {}) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (const [w, h] of sizes) {
    const page = doc.addPage([w, h]);
    if (rotate) page.setRotation(degrees(rotate));
    lines.forEach(([text, x, y, size = 12]) => page.drawText(text, { x, y, size, font }));
  }
  return doc.save();
}

async function pdfjs() { return import('pdfjs-dist/legacy/build/pdf.mjs'); }
async function openPdf(bytes) {
  return (await pdfjs()).getDocument({ data: bytes.slice(), useWorkerFetch: false, isEvalSupported: false, disableFontFace: true }).promise;
}
async function pdfText(bytes) {
  const doc = await openPdf(bytes);
  const out = [];
  for (let i = 1; i <= doc.numPages; i += 1) out.push((await (await doc.getPage(i)).getTextContent()).items.map((it) => it.str).join(' '));
  return out;
}

// Inversa de displayPointToPdf: punto del PDF sin girar → página como se ve.
function toDisplay(x, y, W, H, R) {
  switch (R) {
    case 90: return [y, x];
    case 180: return [W - x, y];
    case 270: return [H - y, W - x];
    default: return [x, H - y];
  }
}

test('esquinas: mantener proporción por defecto, libre si se pide, y la esquina de enfrente no se mueve', () => {
  const rect = { x: 0.2, y: 0.2, w: 0.2, h: 0.1 };
  const big = resizeRect(rect, 'se', 0.1, 0, { pageW: 100, pageH: 100 });
  assert.ok(near(big.w, 0.3) && near(big.h, 0.15) && near(big.x, 0.2) && near(big.y, 0.2));
  const nw = resizeRect(rect, 'nw', -0.1, 0, { pageW: 100, pageH: 100 });
  assert.ok(near(nw.x + nw.w, 0.4) && near(nw.y + nw.h, 0.3), 'la esquina de abajo a la derecha queda fija');
  assert.ok(near(nw.w / nw.h, 2));
  const free = resizeRect(rect, 'ne', 0.1, -0.05, { keepRatio: false });
  assert.ok(near(free.w, 0.3) && near(free.h, 0.15) && near(free.y, 0.15) && near(free.x, 0.2));
  const capped = resizeRect(rect, 'se', 5, 0, { pageW: 100, pageH: 100 });
  assert.ok(capped.x + capped.w <= 1 + 1e-9 && capped.y + capped.h <= 1 + 1e-9, 'no se sale de la página');
  assert.ok(near(capped.w / capped.h, 2), 'y sigue con la misma proporción');
  const tiny = resizeRect(rect, 'se', -1, -1, { keepRatio: false, min: 0.02 });
  assert.ok(tiny.w >= 0.02 && tiny.h >= 0.02);
});

test('tamaño en milímetros: leer, poner con y sin proporción', () => {
  const A4 = [595.28, 841.89];
  const item = { x: 0.1, y: 0.1, w: 100 * PT_PER_MM / A4[0], h: 50 * PT_PER_MM / A4[1] };
  const mm = sizeMm(item, ...A4);
  assert.ok(near(mm.w, 100, 1e-6) && near(mm.h, 50, 1e-6));
  const wider = sizeMm(setSizeMm(item, { w: 150 }, ...A4, true), ...A4);
  assert.ok(near(wider.w, 150, 1e-6) && near(wider.h, 75, 1e-6));
  const free = sizeMm(setSizeMm(item, { w: 150 }, ...A4, false), ...A4);
  assert.ok(near(free.w, 150, 1e-6) && near(free.h, 50, 1e-6));
  const huge = setSizeMm(item, { w: 5000 }, ...A4, true);
  assert.ok(huge.x + huge.w <= 1 + 1e-9 && huge.y + huge.h <= 1 + 1e-9);
});

test('girar lo agregado 90°: cambia ancho por alto (en puntos), gira sobre su centro y cuenta el giro', () => {
  const item = { x: 0.4, y: 0.4, w: 0.2, h: 0.1, rotate: 0 };
  const r = rotateItem(item, 200, 100); // 40×10 pt → 10×40 pt
  assert.ok(near(r.w * 200, 10) && near(r.h * 100, 40));
  assert.equal(r.rotate, 90);
  assert.equal(rotateItem(rotateItem(rotateItem(r, 200, 100), 200, 100), 200, 100).rotate, 0);
  assert.ok(r.y >= 0 && r.y + r.h <= 1);
});

test('dibujo con giro: el contenido ocupa exactamente su recuadro y «arriba» queda donde corresponde', () => {
  const box = { x: 0, y: 0, width: 300, height: 500 };
  for (const R of [0, 90, 180, 270]) {
    for (const r of [0, 90, 180, 270]) {
      const DW = R % 180 ? 500 : 300; const DH = R % 180 ? 300 : 500;
      const item = { x: 0.2, y: 0.3, w: 0.4, h: 0.2, rotate: r };
      const spec = itemDrawSpec(item, box, R);
      const t = (spec.rotate.angle * Math.PI) / 180;
      const at = (u, v) => toDisplay(spec.x + u * Math.cos(t) - v * Math.sin(t), spec.y + u * Math.sin(t) + v * Math.cos(t), 300, 500, R);
      const corners = [at(0, 0), at(spec.width, 0), at(0, spec.height), at(spec.width, spec.height)];
      const xs = corners.map((p) => p[0]); const ys = corners.map((p) => p[1]);
      assert.ok(near(Math.min(...xs), 0.2 * DW, 1e-6) && near(Math.max(...xs), 0.6 * DW, 1e-6), `ancho R${R} r${r}`);
      assert.ok(near(Math.min(...ys), 0.3 * DH, 1e-6) && near(Math.max(...ys), 0.5 * DH, 1e-6), `alto R${R} r${r}`);
      // La esquina de arriba a la izquierda del contenido, girada como las agujas del reloj r grados.
      const [tlx, tly] = at(0, spec.height);
      const want = { 0: [0.2 * DW, 0.3 * DH], 90: [0.6 * DW, 0.3 * DH], 180: [0.6 * DW, 0.5 * DH], 270: [0.2 * DW, 0.5 * DH] }[r];
      assert.ok(near(tlx, want[0], 1e-6) && near(tly, want[1], 1e-6), `arriba R${R} r${r}`);
    }
  }
});

test('PDF insertado (el CAI): queda VECTORIAL (texto, no imagen), recortado al contenido y girado', async () => {
  const base = await samplePdf([[595, 842]]);
  const cai = await samplePdf([[595, 842]], { lines: [['CAI 71234567890123', 60, 760, 14]] });
  const pages = pagesOf(0, 1);
  pages[0].items = [{ type: 'pdf', x: 0.1, y: 0.1, w: 0.5, h: 0.05, rotate: 90, asset: 'cai' }];
  const clip = { left: 50, bottom: 750, right: 260, top: 780 };
  const bytes = await buildPdf({ sources: [{ bytes: base }], pages, assets: { cai: { bytes: cai, page: 0, kind: 'pdf', clip } } });
  const [text] = await pdfText(bytes);
  assert.match(text, /CAI 71234567890123/);
  const raw = Buffer.from(bytes).toString('latin1');
  assert.doesNotMatch(raw, /\/Subtype\s*\/Image/, 'no se pasó a imagen');
  assert.match(raw, /\/BBox\s*\[\s*50 750 260 780\s*\]/, 'recortado al contenido');
});

test('colores de tapado', () => {
  assert.deepEqual(hexToRgb('#ffffff'), [1, 1, 1]);
  assert.deepEqual(hexToRgb('#000000'), [0, 0, 0]);
  assert.deepEqual(hexToRgb('cualquier cosa'), [1, 1, 1]);
});

test('palabras: se parten con su posición', () => {
  const words = splitWords('Hola  mundo lindo');
  assert.deepEqual(words.map((w) => w.text), ['Hola', 'mundo', 'lindo']);
  assert.ok(near(words[0].start, 0) && near(words[2].end, 1));
  assert.ok(words[1].start > words[0].end);
  assert.deepEqual(splitWords('   '), []);
});

for (const R of [0, 90]) {
  test(`seleccionar texto del PDF (giro ${R}°): ubica la palabra, se tapa y desaparece al guardar`, async () => {
    const pdf = await samplePdf([[400, 300]], { rotate: R, lines: [['Total PRECIO 12345', 40, 200, 20], ['Otro renglon', 40, 100, 12]] });
    const doc = await openPdf(pdf);
    const page = await doc.getPage(1);
    const viewport = page.getViewport({ scale: 1, rotation: page.rotate });
    const content = await page.getTextContent();
    const words = textWords(content.items, { toView: (x, y) => viewport.convertToViewportPoint(x, y), viewW: viewport.width, viewH: viewport.height });
    assert.deepEqual(words.map((w) => w.text), ['Total', 'PRECIO', '12345', 'Otro', 'renglon']);
    const price = words.find((w) => w.text === '12345');
    // Dónde se dibujó: x de 40 + ancho de «Total PRECIO » a 20 pt, renglón en y=200 (desde abajo).
    const font = await (await PDFDocument.create()).embedFont(StandardFonts.Helvetica);
    const start = 40 + font.widthOfTextAtSize('Total PRECIO ', 20);
    const end = 40 + font.widthOfTextAtSize('Total PRECIO 12345', 20);
    const [ux0, vy0] = toDisplay(start, 200, 400, 300, R);
    const [ux1] = toDisplay(end, 200, 400, 300, R);
    const along = R ? [price.y * viewport.height, (price.y + price.h) * viewport.height] : [price.x * viewport.width, (price.x + price.w) * viewport.width];
    const base = R ? ux0 : vy0;
    const lo = R ? Math.min(vy0, toDisplay(end, 200, 400, 300, R)[1]) : Math.min(ux0, ux1);
    const hi = R ? Math.max(vy0, toDisplay(end, 200, 400, 300, R)[1]) : Math.max(ux0, ux1);
    assert.ok(Math.abs(along[0] - lo) < 6 && Math.abs(along[1] - hi) < 6, `la palabra cae donde se dibujó (${along} vs ${lo}-${hi})`);
    assert.ok(base > 0);
    // Recuadro que toca solo «PRECIO» y «12345»; ampliar a todo el renglón.
    const hit = wordsInRect(words, { x: price.x - 0.001, y: price.y, w: price.w * 0.5, h: price.h });
    assert.deepEqual(hit.map((w) => w.text), ['12345']);
    const ids = new Set(words.filter((w) => w.text === 'PRECIO' || w.text === '12345').map((w) => w.id));
    assert.deepEqual([...expandToLines(words, new Set([price.id]))].map((id) => words.find((w) => w.id === id).text), ['Total', 'PRECIO', '12345']);
    const covers = coversForWords(words, ids, { color: '#ffffff' });
    assert.equal(covers.length, 1, 'las seguidas del mismo renglón se juntan');
    assert.equal(covers[0].text, 'PRECIO 12345');
    const pages = pagesOf(0, 1);
    pages[0].items = covers;
    const calls = [];
    const out = await buildPdf({ sources: [{ bytes: pdf }], pages, rasterize: async (_b, i) => { calls.push(i); return { bytes: PNG, kind: 'png' }; } });
    assert.deepEqual(calls, [0], 'la página con texto borrado se guarda como imagen');
    const [text] = await pdfText(out);
    assert.doesNotMatch(text, /12345/);
  });
}

test('ZIP sin librerías: se puede leer y el CRC coincide', () => {
  const files = [{ name: 'pag 01.png', bytes: PNG }, { name: 'pag 02.png', bytes: Uint8Array.from([1, 2, 3]) }];
  assert.equal(crc32(PNG), zlib.crc32(PNG) >>> 0);
  const zip = zipFiles(files, new Date(2026, 11, 4, 10, 30));
  const view = new DataView(zip.buffer);
  const endAt = zip.length - 22;
  assert.equal(view.getUint32(endAt, true), 0x06054b50);
  assert.equal(view.getUint16(endAt + 10, true), 2);
  let at = view.getUint32(endAt + 16, true);
  for (const file of files) {
    assert.equal(view.getUint32(at, true), 0x02014b50);
    const nameLen = view.getUint16(at + 28, true);
    const local = view.getUint32(at + 42, true);
    assert.equal(new TextDecoder().decode(zip.subarray(at + 46, at + 46 + nameLen)), file.name);
    const size = view.getUint32(local + 18, true);
    const lname = view.getUint16(local + 26, true);
    const data = zip.subarray(local + 30 + lname, local + 30 + lname + size);
    assert.deepEqual([...data], [...file.bytes]);
    assert.equal(view.getUint32(at + 16, true), zlib.crc32(data) >>> 0);
    at += 46 + nameLen;
  }
});

test('nombres al guardar como PDF, PNG, JPG o ZIP', () => {
  assert.equal(outputName('Remito.pdf', '', 'png'), 'Remito.png');
  assert.equal(outputName('Remito', '', 'zip'), 'Remito.zip');
  assert.equal(pageImageName('Remito', 0, 3, 'jpg'), 'Remito - pag 01.jpg');
  assert.equal(pageImageName('Remito', 0, 1, 'png'), 'Remito.png');
});
