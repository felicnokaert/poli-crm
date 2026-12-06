import test from 'node:test';
import assert from 'node:assert/strict';
import { loadJsxModule } from './helpers/load-jsx.mjs';

const { stockExtraTabIds } = await loadJsxModule('src/StockHub.jsx');

test('Stock unificado (01/12): Productos y kits solo admin; Expedición solo la hoja; Condiciones se mudó a Gerencia (02/12)', () => {
  // 6/12 (Felipe): «Costos a mano» ya no es pestaña de Stock.
  assert.deepEqual(stockExtraTabIds({ isAdmin: true, canPrices: true, productosKits: true }), ['productos']);
  assert.ok(!stockExtraTabIds({ isAdmin: true, canCostos: true }).includes('costos-a-mano'));
  assert.deepEqual(stockExtraTabIds({ isAdmin: false, canPrices: true }), []);
  assert.deepEqual(stockExtraTabIds({ isAdmin: false, canPrices: false }), [], 'expedición o depósito: solo el stock');
  assert.ok(!stockExtraTabIds({ isAdmin: false, canPrices: true, productosKits: true }).includes('productos'));
  for (const gone of ['ranking', 'costos', 'precios', 'condiciones']) assert.ok(!stockExtraTabIds({ isAdmin: true, canPrices: true, productosKits: true }).includes(gone), `${gone} ya no es pestaña`);
});
