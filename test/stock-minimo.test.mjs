// 02/12 (Felipe): stock mínimo para TODOS los productos activos; un aviso agrupado; filtro en la Hoja; número en Gerencia.
import test from 'node:test';
import assert from 'node:assert/strict';
import { avisoMinimo, bajoMinimoHoja, filasMinimo, listaBajoMinimo, totalHoja } from '../src/stock-minimo.mjs';
import { stockMinimoNews } from '../src/notification-prefs.mjs';

const config = new Map([
  ['BL-10', { sku: 'BL-10', stock_minimo: 20 }],
  ['PU-46', { sku: 'PU-46', stock_minimo: 100, demora_dias: 15 }],
  ['RE-1', { sku: 'RE-1', stock_minimo: 5 }],
  ['SIN', { sku: 'SIN' }],
  ['__SOLO_TILDADOS__', { stock_minimo: 9 }],
]);

test('Hoja: cuenta lo neto de cada depósito (contado − salidas) y sin conteo es 0', () => {
  assert.equal(totalHoja({ vd: { count: 10 }, vdNeto: 4, mdq: { count: 3 } }), 7);
  assert.equal(totalHoja({}), null);
  assert.equal(bajoMinimoHoja({ sku: 'BL-10', vd: { count: 30 }, vdNeto: 15 }, config), true, 'salió más: queda bajo');
  assert.equal(bajoMinimoHoja({ sku: 'bl-10', vd: { count: 30 } }, config), false);
  assert.equal(bajoMinimoHoja({ sku: 'RE-1' }, config), true, 'con mínimo y sin conteo: falta');
  assert.equal(bajoMinimoHoja({ sku: 'SIN', vd: { count: 0 } }, config), false, 'sin mínimo nunca');
});

test('filtro «Bajo el mínimo»: cualquier producto (no solo tambores), lo que más falta primero', () => {
  const rows = [{ sku: 'BL-10', name: 'Balde', vd: { count: 18 } }, { sku: 'PU-46', name: 'Espuma', vd: { count: 10 } }, { sku: 'RE-1', name: 'Resina', vd: { count: 8 } }];
  assert.deepEqual(listaBajoMinimo(rows, config).map((r) => r.sku), ['PU-46', 'BL-10']);
});

test('campanita: UN aviso agrupado con la lista, que abre la Hoja filtrada', () => {
  const filas = filasMinimo(config, [{ sku: 'BL-10', count: 5, name: 'Balde 10 L' }, { sku: 'BL-10', count: 2 }, { sku: 'PU-46', count: 150 }], new Map([['RE-1', 'Resina']]));
  assert.deepEqual(filas.filter((f) => f.bajo).map((f) => [f.sku, f.total]), [['RE-1', 0], ['BL-10', 7]]);
  assert.ok(!filas.some((f) => f.sku.startsWith('__')));
  const avisos = stockMinimoNews(filas, '2026-12-02');
  assert.equal(avisos.length, 1);
  assert.equal(avisos[0].title, '2 productos bajo el mínimo');
  assert.equal(avisos[0].view, 'stock');
  assert.equal(avisos[0].stockStatus, 'minimo');
  assert.match(avisos[0].detail, /Resina \(0 de 5\) · Balde 10 L \(7 de 20\)/);
  assert.deepEqual(avisoMinimo([], '2026-12-02'), [], 'sin bajos no avisa');
  const otro = avisoMinimo([{ sku: 'X', bajo: true, total: 1, minimo: 2 }], '2026-12-02');
  assert.notEqual(otro[0].id, avisos[0].id, 'si cambia la lista, vuelve a avisar');
});
