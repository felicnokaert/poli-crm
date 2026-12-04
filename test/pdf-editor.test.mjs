// Editor de PDF (04/12, reemplaza Nitro): lógica con PDFs de prueba armados acá mismo (nada real).
import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { PDFDocument, StandardFonts, degrees } from 'pdf-lib';
import {
  buildPdf, displayPointToPdf, displayRectToPdf, displaySize, fileKind, imageToPdf, movePage, norm, outputName, pagesOf,
  readSource, removePage, rotatePage, safeText,
} from '../src/pdf-editor.mjs';

// PNG de 1×1 (rojo) para hacer de foto, firma o «página dibujada como imagen».
const PNG = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'));

// PNG de ruido (pesado a propósito) para probar «achicar».
function noisePng(w, h) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let i = 0; i < raw.length; i += 1) raw[i] = i % (w * 3 + 1) === 0 ? 0 : (Math.random() * 256) | 0;
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(zlib.crc32(body) >>> 0);
    return Buffer.concat([len, body, crc]);
  };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Uint8Array.from(Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));
}

async function samplePdf(sizes, { rotate = 0, form = false, text = '' } = {}) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (const [w, h] of sizes) {
    const page = doc.addPage([w, h]);
    if (rotate) page.setRotation(degrees(rotate));
    if (text) page.drawText(text, { x: 40, y: h - 60, size: 12, font });
  }
  if (form) {
    const f = doc.getForm();
    f.createTextField('cliente').addToPage(doc.getPage(0), { x: 40, y: 40, width: 200, height: 20 });
    f.createCheckBox('acepta').addToPage(doc.getPage(0), { x: 260, y: 40, width: 14, height: 14 });
  }
  return doc.save();
}

async function pdfText(bytes) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await pdfjs.getDocument({ data: bytes.slice(), useWorkerFetch: false, isEvalSupported: false, disableFontFace: true }).promise;
  const out = [];
  for (let i = 1; i <= doc.numPages; i += 1) {
    const content = await (await doc.getPage(i)).getTextContent();
    out.push(content.items.map((item) => item.str).join(' '));
  }
  await doc.cleanup?.();
  return out;
}

test('reconoce PDF, PNG y JPG por el contenido (no por el nombre)', async () => {
  assert.equal(fileKind(await samplePdf([[100, 100]])), 'pdf');
  assert.equal(fileKind(PNG), 'png');
  assert.equal(fileKind(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0])), 'jpg');
  assert.equal(fileKind(Uint8Array.from([1, 2, 3, 4, 5])), '');
});

test('una foto pasa a ser un PDF de una página', async () => {
  const info = await readSource(await imageToPdf(PNG));
  assert.equal(info.pageCount, 1);
  await assert.rejects(() => imageToPdf(Uint8Array.from([1, 2, 3, 4])));
});

test('mover, girar y borrar páginas no toca la lista original', () => {
  const pages = pagesOf(0, 3);
  const moved = movePage(pages, 0, 2);
  assert.deepEqual(moved.map((p) => p.index), [1, 2, 0]);
  assert.deepEqual(pages.map((p) => p.index), [0, 1, 2]);
  assert.equal(rotatePage(pages, 1, 90)[1].rotate, 90);
  assert.equal(rotatePage(rotatePage(pages, 1, -90), 1, -90)[1].rotate, 180);
  assert.deepEqual(removePage(pages, 1).map((p) => p.index), [0, 2]);
  assert.equal(norm(-90), 270);
  assert.equal(norm(450), 90);
});

test('coordenadas: la esquina de arriba a la izquierda que se ve cae donde corresponde con cada giro', () => {
  // Página sin girar 200×100 (W×H).
  assert.deepEqual(displayPointToPdf(0, 0, 200, 100, 0), { x: 0, y: 100 });
  assert.deepEqual(displayPointToPdf(0, 0, 200, 100, 90), { x: 0, y: 0 });
  assert.deepEqual(displayPointToPdf(0, 0, 200, 100, 180), { x: 200, y: 0 });
  assert.deepEqual(displayPointToPdf(0, 0, 200, 100, 270), { x: 200, y: 100 });
  assert.deepEqual(displaySize(200, 100, 90), { width: 100, height: 200 });
  const rect = displayRectToPdf({ x: 0.5, y: 0.5, w: 0.25, h: 0.25 }, { x: 0, y: 0, width: 200, height: 100 }, 0);
  assert.equal(rect.x, 100); assert.equal(rect.y, 25); assert.equal(rect.width, 50); assert.equal(rect.height, 25);
});

test('unir dos PDF, reordenar, girar y borrar: el resultado tiene las páginas en el orden pedido', async () => {
  const a = await samplePdf([[300, 400], [310, 400]]);
  const b = await samplePdf([[500, 200]]);
  let pages = [...pagesOf(0, 2), ...pagesOf(1, 1)];
  pages = movePage(pages, 2, 0); // la de B primero
  pages = rotatePage(pages, 0, 90);
  pages = removePage(pages, 2); // saca la 2ª de A
  const out = await PDFDocument.load(await buildPdf({ sources: [{ bytes: a }, { bytes: b }], pages }));
  assert.equal(out.getPageCount(), 2);
  assert.equal(out.getPage(0).getWidth(), 500);
  assert.equal(out.getPage(0).getRotation().angle, 90);
  assert.equal(out.getPage(1).getWidth(), 300);
});

test('separar: guarda solo las páginas elegidas', async () => {
  const a = await samplePdf([[100, 100], [200, 200], [300, 300]]);
  const pages = pagesOf(0, 3).filter((_, i) => i !== 1);
  const out = await PDFDocument.load(await buildPdf({ sources: [{ bytes: a }], pages }));
  assert.deepEqual(out.getPages().map((p) => p.getWidth()), [100, 300]);
});

test('texto, firma (imagen) y otro PDF encima de la página; respeta el giro que ya traía', async () => {
  const a = await samplePdf([[595, 842]], { rotate: 90 });
  const cai = await samplePdf([[200, 100]], { text: 'CAI 123' });
  const pages = pagesOf(0, 1);
  pages[0].items = [
    { type: 'text', x: 0.1, y: 0.1, w: 0.3, h: 0.05, text: 'Recibí conforme — Peña', size: 14 },
    { type: 'image', x: 0.5, y: 0.6, w: 0.2, h: 0.1, asset: 'firma' },
    { type: 'pdf', x: 0.1, y: 0.7, w: 0.3, h: 0.15, asset: 'cai' },
  ];
  const bytes = await buildPdf({ sources: [{ bytes: a }], pages, assets: { firma: { bytes: PNG }, cai: { bytes: cai, page: 0 } } });
  const out = await PDFDocument.load(bytes);
  assert.equal(out.getPage(0).getRotation().angle, 90);
  const [text] = await pdfText(bytes);
  assert.match(text, /Recibí conforme/);
  assert.match(text, /Peña/);
  assert.match(text, /CAI 123/);
});

test('lo que la letra no puede escribir (emojis) se cambia por «?» en vez de romper', async () => {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  assert.equal(safeText(font, 'Año ñandú 👍'), 'Año ñandú ?');
});

test('tapar: la página tapada se guarda como imagen y el texto de abajo desaparece', async () => {
  const a = await samplePdf([[300, 300], [300, 300]], { text: 'PRECIO 12345' });
  const pages = pagesOf(0, 2);
  pages[0].items = [{ type: 'cover', x: 0, y: 0, w: 1, h: 0.4 }];
  const calls = [];
  const rasterize = async (_bytes, index) => { calls.push(index); return { bytes: PNG, kind: 'png' }; };
  const bytes = await buildPdf({ sources: [{ bytes: a }], pages, rasterize });
  assert.deepEqual(calls, [0], 'solo la página tapada se dibuja como imagen');
  const text = await pdfText(bytes);
  assert.doesNotMatch(text[0], /12345/);
  assert.match(text[1], /PRECIO 12345/);
  await assert.rejects(() => buildPdf({ sources: [{ bytes: a }], pages }), /tapar/);
  await assert.rejects(() => buildPdf({ sources: [{ bytes: a }], pages: pagesOf(0, 1), compress: true }), /achicar/);
});

test('achicar: si como imagen pesa más (PDF de texto, ya liviano), queda como estaba', async () => {
  const a = await samplePdf([[200, 100]], { text: 'liviano' });
  const big = noisePng(300, 300); // una «foto» pesada (ruido: no se comprime)
  const bytes = await buildPdf({ sources: [{ bytes: a }], pages: pagesOf(0, 1), compress: true, rasterize: async () => ({ bytes: big, kind: 'png' }) });
  assert.ok(bytes.length < big.length);
  const [text] = await pdfText(bytes);
  assert.match(text, /liviano/, 'quedó el PDF con texto, no la imagen');
});

test('achicar: todas las páginas pasan por la imagen, con el tamaño como se ve', async () => {
  // Un «escaneo» pesado (foto de ruido) en una página girada: como imagen chica pesa menos.
  const doc = await PDFDocument.create();
  const scan = doc.addPage([200, 100]);
  scan.setRotation(degrees(90));
  scan.drawImage(await doc.embedPng(noisePng(200, 100)), { x: 0, y: 0, width: 200, height: 100 });
  const a = await doc.save();
  const bytes = await buildPdf({ sources: [{ bytes: a }], pages: pagesOf(0, 1), compress: true, rasterize: async () => ({ bytes: PNG, kind: 'png' }) });
  const out = await PDFDocument.load(bytes);
  assert.equal(out.getPage(0).getWidth(), 100);
  assert.equal(out.getPage(0).getHeight(), 200);
  assert.equal(out.getPage(0).getRotation().angle, 0);
});

test('formularios: se leen los campos, se completan y quedan fijos', async () => {
  const a = await samplePdf([[400, 300]], { form: true });
  const info = await readSource(a);
  assert.deepEqual(info.fields.map((f) => [f.name, f.type]), [['cliente', 'text'], ['acepta', 'check']]);
  const bytes = await buildPdf({ sources: [{ bytes: a }], pages: pagesOf(0, 1), formValues: { 0: { cliente: 'Ferretería Ñandú', acepta: true } } });
  const [text] = await pdfText(bytes);
  assert.match(text, /Ferretería Ñandú/);
  const out = await PDFDocument.load(bytes);
  assert.equal(out.getForm().getFields().length, 0, 'el resultado no tiene campos sueltos');
});

test('nombre del archivo de salida', () => {
  assert.equal(outputName('Remito 123.PDF', 'editado'), 'Remito 123 editado.pdf');
  assert.equal(outputName('a/b:c'), 'a b c.pdf');
  assert.equal(outputName(''), 'documento.pdf');
  assert.equal(outputName('Peña', '(2 páginas)'), 'Pena (2 paginas).pdf');
});
