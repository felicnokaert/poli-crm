// Editor de PDF (5/12): detectar fuente, tamaño y color del texto que se toca, y reemplazarlo con el mismo aspecto.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import {
  cleanFontName, colorsForItems, commonStyle, dominantColors, fontLabel, fontStyle, matchStandardFont, opColor,
  readStyledWords, replacementItem, sizeFromTransform, standardKey, textRunsFromOps,
} from '../src/pdf-fonts.mjs';
import { ASCENT, buildPdf, coversForWords } from '../src/pdf-editor.mjs';

async function samplePdf() {
  const doc = await PDFDocument.create();
  const page = doc.addPage([595, 842]);
  page.drawText('Hola señor', { x: 50, y: 700, size: 11, font: await doc.embedFont(StandardFonts.Helvetica) });
  page.drawText('Título rojo', { x: 50, y: 600, size: 14, font: await doc.embedFont(StandardFonts.TimesRomanBold), color: rgb(0.8, 0, 0) });
  return doc.save();
}

async function openPage(bytes) {
  const doc = await pdfjs.getDocument({ data: bytes.slice(), isEvalSupported: false, verbosity: 0 }).promise;
  return doc.getPage(1);
}

test('tamaño de letra desde la matriz de pdfjs (también girada)', () => {
  assert.equal(sizeFromTransform([11, 0, 0, 11, 50, 700]), 11);
  assert.equal(sizeFromTransform([0, 14, -14, 0, 10, 10]), 14);
  assert.equal(sizeFromTransform([10.26, 0, 0, 10.26, 0, 0]), 10.5);
  assert.equal(sizeFromTransform(null, 9), 9);
});

test('nombre y estilo de la fuente', () => {
  assert.equal(cleanFontName('ABCDEF+Arial-BoldMT'), 'Arial-BoldMT');
  assert.deepEqual(fontStyle({ name: 'ABCDEF+Arial-BoldMT' }), { name: 'Arial-BoldMT', family: 'sans', bold: true, italic: false });
  assert.equal(fontStyle({ name: 'TimesNewRomanPS-ItalicMT' }).family, 'serif');
  assert.equal(fontStyle({ name: 'TimesNewRomanPS-ItalicMT' }).italic, true);
  assert.equal(fontStyle({ name: 'CourierNewPSMT' }).family, 'mono');
  assert.equal(fontStyle({ name: 'Calibri', fallbackName: 'sans-serif' }).family, 'sans');
  assert.equal(fontStyle({ name: '', fontFamily: 'serif' }).family, 'serif');
  assert.equal(standardKey('serif', true, true), 'Times-BoldItalic');
  assert.equal(standardKey('sans', false, true), 'Helvetica-Oblique');
});

test('fuente estándar más parecida y aviso de «parecida»', () => {
  const helv = matchStandardFont({ name: 'Helvetica' });
  assert.equal(helv.key, 'Helvetica');
  assert.equal(helv.exact, true);
  const arial = matchStandardFont({ name: 'XYZABC+Arial-BoldMT' });
  assert.equal(arial.key, 'Helvetica-Bold');
  assert.equal(arial.exact, false);
  assert.match(fontLabel(arial, 10.5), /^Fuente parecida: Helvetica negrita · 10,5 pt \(el PDF usa Arial-BoldMT\)$/);
  assert.equal(fontLabel(matchStandardFont({ name: 'Times-Bold' }), 14), 'Times negrita · 14 pt');
});

test('colores: de pdfjs y medidos en los píxeles', () => {
  assert.equal(opColor(['#CC0000']), '#cc0000');
  assert.equal(opColor([0, 0, 255]), '#0000ff');
  // Fondo crema con letra azul (y un borde suavizado que no cuenta).
  const px = [];
  for (let i = 0; i < 80; i += 1) px.push(250, 240, 220, 255);
  for (let i = 0; i < 15; i += 1) px.push(20, 40, 200, 255);
  for (let i = 0; i < 5; i += 1) px.push(200, 200, 230, 255);
  const out = dominantColors(new Uint8ClampedArray(px));
  assert.equal(out.background, '#faf0dc');
  assert.equal(out.ink, '#1428c8');
  assert.deepEqual(dominantColors(new Uint8ClampedArray([255, 255, 255, 255])), { background: '#ffffff', ink: null });
});

test('tramos de texto: color con save/restore y emparejado con el textContent', () => {
  const OPS = { save: 1, restore: 2, setFont: 3, setFillRGBColor: 4, showText: 5 };
  const g = (text) => [...text].map((unicode) => ({ unicode }));
  const runs = textRunsFromOps(
    [1, 4, 3, 5, 2, 3, 5],
    [null, ['#ff0000'], ['f1', 12], [g('Rojo')], null, ['f2', 9], [g('Negro')]],
    OPS,
  );
  assert.deepEqual(runs.map((r) => [r.text, r.color, r.font, r.size]), [['Rojo', '#ff0000', 'f1', 12], ['Negro', '#000000', 'f2', 9]]);
  assert.deepEqual(colorsForItems([{ str: 'Rojo', fontName: 'f1' }, { str: '' }, { str: 'Negro', fontName: 'f2' }], runs), [{ color: '#ff0000' }, null, { color: '#000000' }]);
});

test('PDF real: detecta Helvetica 11 y Times-Bold 14 en rojo, con acentos', async () => {
  const page = await openPage(await samplePdf());
  const words = await readStyledWords(page, { OPS: pdfjs.OPS });
  const hola = words.find((w) => w.text === 'Hola');
  const senor = words.find((w) => w.text === 'señor');
  const titulo = words.find((w) => w.text === 'Título');
  assert.ok(hola && senor && titulo);
  assert.equal(hola.style.font, 'Helvetica');
  assert.equal(hola.style.size, 11);
  assert.equal(hola.style.fontExact, true);
  assert.equal(hola.style.color, '#000000');
  assert.equal(senor.style.font, 'Helvetica');
  assert.equal(titulo.style.font, 'Times-Bold');
  assert.equal(titulo.style.size, 14);
  assert.equal(titulo.style.color, '#cc0000');
  // Línea de base: y = 600 desde abajo → 242 desde arriba en una página de 842.
  assert.ok(Math.abs(titulo.baseline * 842 - 242) < 0.01);
  assert.equal(commonStyle([titulo, words.find((w) => w.text === 'rojo')]).font, 'Times-Bold');
});

test('reemplazar: tapa la palabra y escribe con la misma fuente, tamaño, color y línea de base', async () => {
  const bytes = await samplePdf();
  const words = await readStyledWords(await openPage(bytes), { OPS: pdfjs.OPS });
  const titulo = words.find((w) => w.text === 'Título');
  const [cover] = coversForWords(words, new Set([titulo.id]), { color: 'auto' });
  assert.equal(cover.color, '#ffffff');
  assert.ok(cover.y < titulo.baseline && cover.y + cover.h > titulo.baseline);
  const item = replacementItem(cover, titulo.style, 'Pañuelo', { pageW: 595, pageH: 842, baseline: cover.baseline, ascent: ASCENT });
  assert.equal(item.font, 'Times-Bold');
  assert.equal(item.size, 14);
  assert.equal(item.color, '#cc0000');
  // Solo el texto (el tapado convierte la página en imagen): se guarda y se vuelve a leer con pdfjs.
  const out = await buildPdf({ sources: [{ bytes }], pages: [{ src: 0, index: 0, rotate: 0, items: [item] }] });
  const again = await readStyledWords(await openPage(out), { OPS: pdfjs.OPS });
  const nuevo = again.find((w) => w.text === 'Pañuelo');
  assert.ok(nuevo, 'el texto nuevo con ñ está en el PDF');
  assert.equal(nuevo.style.size, 14);
  assert.equal(nuevo.style.font, 'Times-Bold');
  assert.equal(nuevo.style.color, '#cc0000');
  assert.ok(Math.abs(nuevo.baseline * 842 - 242) < 0.5, `misma línea de base (${nuevo.baseline * 842})`);
});

test('reemplazar sin línea de base conocida usa la posición del tapado', () => {
  const item = replacementItem({ x: 0.1, y: 0.2, w: 0.1, h: 0.02 }, null, 'Hola', { pageW: 600, pageH: 800 });
  assert.equal(item.font, 'Helvetica');
  assert.equal(item.size, 12);
  assert.equal(item.color, '#000000');
  assert.ok(item.y > 0.2);
});
