// 10/12: casos sacados de la comparación con los remitos y LP reales de noviembre (planillas «Remitos 1101-1600» y
// «LP 1101-1350»): refacturación con NC, entrega en dos remitos y lo ya hecho a mano.
import test from 'node:test';
import assert from 'node:assert/strict';
import { facturasAnuladas, sinAnuladas, hechoEnPapel, facturasSinLp, pendientesDeRemito, remitoDesdeFacturas, textoSistemas, marcasDeRemitos } from '../src/mastin-docs.mjs';
import { mezclarDocs } from '../lib/mastin-remitos.mjs';

const fc = (id, numero, neto, items = [], extra = {}) => ({ id, numero, neto, tc: 1640, cliente: 'CLIENTE', fecha: '2026-12-01', items, ...extra });
const items1858 = [{ codigo: 'SP-618', cantidad: 2200, neto: 8360 }, { codigo: 'ISOPMTAM', cantidad: 2500, neto: 8500 }];

test('NC que anula la factura entera (NC 206 → FC 1864): la factura sale de las listas', () => {
  const facturas = [fc(189536299, '0003-00001864', 2319), fc(2, '0003-00001866', 2319), fc(3, '0003-00001870', 1000)];
  const ncs = [{ id: 9, neto: -2319, asoc: '189536299' }, { id: 10, neto: -50, asoc: '3' }, { id: 11, neto: -10, asoc: '0' }];
  assert.deepEqual([...facturasAnuladas(facturas, ncs)], ['189536299']);
  assert.deepEqual(sinAnuladas(facturas, ncs).map((f) => f.numero), ['0003-00001866', '0003-00001870']); // la NC chica (ajuste) no anula
});

test('ya hecho en papel: por factura y por corte', () => {
  const docs = { remito: { papel: ['0003-00001900'], papelHasta: '0003-00001877' } };
  assert.equal(hechoEnPapel(docs, 'remito', '0003-00001877'), true);
  assert.equal(hechoEnPapel(docs, 'remito', '0003-00001878'), false);
  assert.equal(hechoEnPapel(docs, 'remito', '0003-00001900'), true);
  assert.equal(hechoEnPapel(docs, 'lp', '0003-00001800'), false);
  const facturas = [fc(1, '0003-00001870', 10), fc(2, '0003-00001880', 10)];
  assert.deepEqual(pendientesDeRemito([], facturas, [], { docs }).map((x) => x.factura.numero), ['0003-00001880']);
  assert.deepEqual(facturasSinLp(facturas, [], { lp: { papel: ['0003-00001880'] } }).map((f) => f.numero), ['0003-00001870']);
});

test('mezclarDocs: marca y desmarca «a mano»; el corte solo lo pone un administrador', () => {
  let { detail } = mezclarDocs({}, { tipo: 'lp', papel: { numero: '0003-00001865', hecho: true } }, 'nicolas@');
  assert.deepEqual(detail.lp.papel, ['0003-00001865']);
  ({ detail } = mezclarDocs(detail, { tipo: 'lp', papel: { numero: '0003-00001865', hecho: false } }, 'nicolas@'));
  assert.deepEqual(detail.lp.papel, []);
  assert.match(mezclarDocs({}, { tipo: 'remito', papel: { numero: '1865' } }, 'x@').error, /0003-/);
  assert.match(mezclarDocs({}, { tipo: 'remito', papelHasta: '0003-00001877' }, 'x@').error, /administrador/);
  assert.equal(mezclarDocs({}, { tipo: 'remito', papelHasta: '0003-00001877' }, 'felipe@', { admin: true }).detail.remito.papelHasta, '0003-00001877');
});

test('entrega parcial (remitos 1446 + 1447 de la FC 1858): la mitad de los kilos, VPS proporcional, y la factura sigue con lo que falta', () => {
  const f = fc(1858, '0003-00001858', 16860, items1858);
  const total = 16860 * 1640;
  const uno = remitoDesdeFacturas([f], {}, { numero: '0002-00001446', transporte: 'X', kilos: { 'SP-618': 1100, ISOPMTAM: 1250 } });
  assert.equal(uno.doc.parcial, true);
  assert.deepEqual(uno.doc.renglones.map((r) => [r.codigo, r.cantidad]), [['SP-618', 1100], ['ISOPMTAM', 1250]]);
  assert.equal(uno.doc.vps, Math.round(total / 2 * 100) / 100);
  const sistemas = textoSistemas(uno.doc);
  assert.match(sistemas, /Entrega parcial/);
  const remitos = [{ numero: '0002-00001446', sistemas }];
  assert.equal(marcasDeRemitos(remitos).facturas.size, 0);
  const [pend] = pendientesDeRemito([], [f], remitos);
  assert.deepEqual(pend.restante, { 'SP-618': 1100, ISOPMTAM: 1250 });
  // el segundo remito lleva lo que queda (no deja pasar de más) y cierra la factura
  const dos = remitoDesdeFacturas([f], {}, { numero: '0002-00001447', transporte: 'X', kilos: { 'SP-618': 5000, ISOPMTAM: 1250 }, restante: pend.restante });
  assert.deepEqual(dos.doc.renglones.map((r) => r.cantidad), [1100, 1250]);
  assert.equal(pendientesDeRemito([], [f], [...remitos, { numero: '0002-00001447', sistemas: textoSistemas(dos.doc) }]).length, 0);
});

test('remito completo sigue igual que la planilla (VPS = neto × dólar de la factura)', () => {
  const r = remitoDesdeFacturas([fc(1, '0003-00001858', 16860, items1858)], {}, { numero: '0002-00001446', transporte: 'X' });
  assert.equal(r.doc.parcial, undefined);
  assert.equal(r.doc.vps, 16860 * 1640);
  assert.doesNotMatch(textoSistemas(r.doc), /parcial/);
});
