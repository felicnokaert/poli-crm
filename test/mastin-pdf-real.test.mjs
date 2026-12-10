// 10/12: el remito y la LP salen iguales a los documentos reales (remito 0002-00001412 y LP 0002-00001203).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument } from 'pdf-lib';
import { lpDesdeFacturas, remitoDesdeFacturas, talonarioDe } from '../src/mastin-docs.mjs';
import { remitoPdf, lpPdf, codigoBarrasCai, digitoVerificador, barrasItf, mesImpresion, codigoPapel, descripcionPapel } from '../src/mastin-docs-pdf.mjs';

async function textoDe(bytes) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await pdfjs.getDocument({ data: new Uint8Array(bytes), disableFontFace: true, useSystemFonts: false }).promise;
  const paginas = [];
  for (let i = 1; i <= doc.numPages; i++) paginas.push((await (await doc.getPage(i)).getTextContent()).items.map((x) => x.str).join(' '));
  return paginas;
}

test('código de barras AFIP igual al impreso en los talonarios', () => {
  assert.equal(codigoBarrasCai({ tipo: '60', cai: '52295219506755', vence: '2027-07-16' }), '3071836186500026052295219506755202707160');
  assert.equal(codigoBarrasCai({ tipo: '91', cai: '52275219380753', vence: '2027-07-08' }), '3071836186500029152275219380753202707085');
  assert.equal(digitoVerificador('307183618650002915227521938075320270708'), '5');
  assert.equal(codigoBarrasCai({ tipo: '91', cai: '', vence: '' }), '');
  const barras = barrasItf('1234');
  assert.equal(barras.filter((b) => b.barra).length, 2 + 2 * 5 + 2); // inicio, 2 pares, fin
});

test('textos del papel: mes de impresión, códigos y descripciones', () => {
  assert.equal(mesImpresion('07/2026'), 'JULIO 2026');
  assert.equal(codigoPapel('ISOPMTAM'), 'ISO PM TAM');
  assert.equal(descripcionPapel('ISOPMTAM', 'Isocianato ISO PM'), 'ISO PM');
  assert.equal(descripcionPapel('SP-618', 'Poliol 618 SP'), '618 SP');
  assert.equal(descripcionPapel('770IR', 'Poliol 770 IR (inyección rápida)'), '770 IR');
});

test('LP como la 0002-00001203: original y duplicado, mismos números y pie con CAI', async () => {
  const f = [{ numero: '0003-00001860', fecha: '2026-11-27', cliente: 'DON RUBEN S. R. L.', cuit: '30717901777', items: [{ codigo: 'SP-618', nombre: 'POLIOL', cantidad: 220, neto: 1144 }, { codigo: 'ISOPMTAM', nombre: 'ISO PM', cantidad: 500, neto: 2350 }] }];
  const { doc } = lpDesdeFacturas(f, { numero: '0002-00001203', fecha: '2026-11-30', tcs: { '0003-00001860': 1605 } });
  const bytes = await lpPdf(doc, { talonario: talonarioDe({}, 'lp') });
  assert.equal((await PDFDocument.load(bytes)).getPageCount(), 2);
  const [uno, dos] = await textoDe(bytes);
  for (const t of ['CUENTA DE VENTA Y LIQUIDO PRODUCTO', 'Nº 0002-00001203', '30/11/26', 'MAS-TIN S.A.', '30-54921610-9', '30/11/2026', 'DON RUBEN S. R. L.', '27-nov', 'ISO PM TAM', 'USD 1.144,00', 'USD 308,00', 'USD 3,80', 'USD 836,00', '1.605,00', '5.607.870,00', '1.537.590,00', '4.070.280,00', '6.785.522,70', 'USD 4.227,74', '1.860.483,90', '4.925.038,80', 'JULIO 2026', '52295219506755', '16/07/2027', '0002 DEL 00001101 AL 00001350', 'ORIGINAL']) {
    assert.ok(uno.includes(t), `falta «${t}» en la LP`);
  }
  assert.ok(uno.includes('3 0 7 1 8 3 6 1 8 6 5 0 0 0 2 6 0') || uno.replace(/\s/g, '').includes('3071836186500026052295219506755202707160'));
  assert.ok(dos.includes('DUPLICADO'));
});

test('remito como el 0002-00001412: original y duplicado, VPS como la planilla', async () => {
  const fr = [{ numero: '0003-00001850', fecha: '2026-11-18', cliente: 'ALDASORO MARCELO', tc: 1, neto: 5454225, items: [{ codigo: 'ISOPMTAM', nombre: 'ISO PM', cantidad: 250, neto: 2727112.5 }, { codigo: 'SP-618', nombre: 'POLIOL', cantidad: 440, neto: 2727112.5 }] }];
  const cliente = { ciudad: 'LEONES', provincia: 'Cordoba', cuit: '20206489600', raw: { Domicilio: 'PQ.IND.LEONES.MZ4.LOTE 10', CondicionIva: 'RI' } };
  const { doc } = remitoDesdeFacturas(fr, cliente, { numero: '0002-00001412', fecha: '2026-11-18', transporte: 'PRIVITERA' });
  const bytes = await remitoPdf(doc, { talonario: talonarioDe({}, 'remito') });
  const [uno, dos] = await textoDe(bytes);
  for (const t of ['Documento No Valido Como Factura', 'REMITO', '0002-00001412', '18/11/26', 'ALDASORO MARCELO', 'PQ.IND.LEONES.MZ4.LOTE 10', 'LEONES', 'Cordoba', '20206489600', 'RI', 'ISO PM TAM', 'ISO PM', '618 SP', '690', '$5,454,225.00', 'PRIVITERA', 'FACTURA POR CUENTA Y ORDEN DE MAS-TIN CUIT 30-54921610-9.-', 'CAI: 52275219380753', 'del 0002 - 00001101 al 00001600', '08/07/2027', 'JULIO 2026', 'ORIGINAL']) {
    assert.ok(uno.includes(t), `falta «${t}» en el remito`);
  }
  assert.ok(dos.includes('DUPLICADO'));
  const solo = await remitoPdf(doc, { talonario: talonarioDe({}, 'remito'), copia: 'ORIGINAL' });
  assert.equal((await PDFDocument.load(solo)).getPageCount(), 1);
});
