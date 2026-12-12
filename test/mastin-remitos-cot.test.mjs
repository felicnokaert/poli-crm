// 12/12 (Felipe): las COT 0003 de productos llevan remito (se mueve stock); no van a la LP.
import test from 'node:test';
import assert from 'node:assert/strict';
import { COT_REMITO_PAPEL_HASTA, cotSinProductos, hechoEnPapel, marcasDeRemitos, numeroComprobante, pendientesDeRemito, remitoDesdeFacturas, textoSistemas } from '../src/mastin-docs.mjs';

const cot = (n, items) => ({ id: `c${n}`, tipo: 'COT', numero: `COT 0003-${String(n).padStart(8, '0')}`, fecha: '2026-12-11', cliente: 'CARRIZO', neto: 1000, tc: 1450, items });
const productos = [{ codigo: 'SP-618', cantidad: 220, neto: 900 }, { codigo: 'ISOPM', cantidad: 250, neto: 100 }, { codigo: 'IMPINTERNO', cantidad: 1, neto: 50 }];

test('la COT se nombra aparte de la factura del mismo número', () => {
  assert.equal(numeroComprobante({ tipo: 'COT', numero: '0003-00000945' }), 'COT 0003-00000945');
  assert.equal(numeroComprobante({ tipo: 'FCA', numero: '0003-00001880' }), '0003-00001880');
});

test('COT de ajuste, flete o cheque rechazado no lleva remito', () => {
  assert.equal(cotSinProductos({ tipo: 'COT', items: [{ codigo: 'AJUSTE', cantidad: 1 }] }), true);
  assert.equal(cotSinProductos({ tipo: 'COT', items: [{ codigo: 'FLETE', cantidad: 1 }, { codigo: 'CHEQUERECHAZADO', cantidad: 1 }] }), true);
  assert.equal(cotSinProductos({ tipo: 'COT', items: productos }), false);
});

test('las COT hasta la 948 ya se remitieron en papel; la 949 aparece', () => {
  assert.equal(COT_REMITO_PAPEL_HASTA, '0003-00000948');
  assert.equal(hechoEnPapel({}, 'remito', 'COT 0003-00000948'), true);
  assert.equal(hechoEnPapel({}, 'remito', 'COT 0003-00000949'), false);
  // El corte de facturas no tapa a las COT (otra numeración).
  assert.equal(hechoEnPapel({ remito: { papelHasta: '0003-00001877' } }, 'remito', 'COT 0003-00000949'), false);
  assert.equal(hechoEnPapel({ remito: { papel: ['COT 0003-00000949'] } }, 'remito', 'COT 0003-00000949'), true);
  const pend = pendientesDeRemito([], [cot(948, productos), cot(949, productos)], []);
  assert.deepEqual(pend.map((p) => p.factura.numero), ['COT 0003-00000949']);
});

test('remito desde una COT: solo cantidades de productos, sin impuesto interno; después deja de estar pendiente', () => {
  const c = cot(949, productos);
  const { doc } = remitoDesdeFacturas([c], {}, { numero: '0002-00001478', transporte: 'Retira el cliente' });
  assert.deepEqual(doc.renglones.map((r) => r.codigo), ['SP-618', 'ISOPMTAM']);
  assert.equal(doc.factura, 'COT 0003-00000949');
  const sistemas = textoSistemas(doc);
  assert.match(sistemas, /^COT 0003-00000949$/m);
  assert.ok(marcasDeRemitos([{ numero: doc.numero, sistemas }]).facturas.has('COT 0003-00000949'));
  assert.equal(pendientesDeRemito([], [c], [{ numero: doc.numero, sistemas }]).length, 0);
  // La factura FC con el mismo número no queda marcada.
  assert.equal(marcasDeRemitos([{ numero: doc.numero, sistemas }]).facturas.has('0003-00000949'), false);
});
