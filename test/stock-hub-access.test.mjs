import test from 'node:test';
import assert from 'node:assert/strict';
import { loadJsxModule } from './helpers/load-jsx.mjs';

const { stockExtraTabIds } = await loadJsxModule('src/StockHub.jsx');

test('Stock unificado (01/12): Condiciones con permiso de precios, Productos y kits solo admin; Expedición solo la hoja', () => {
  assert.deepEqual(stockExtraTabIds({ isAdmin: true, canPrices: true, productosKits: true }), ['condiciones', 'productos']);
  assert.deepEqual(stockExtraTabIds({ isAdmin: false, canPrices: true }), ['condiciones']);
  assert.deepEqual(stockExtraTabIds({ isAdmin: false, canPrices: false }), [], 'expedición o depósito: solo el stock');
  assert.ok(!stockExtraTabIds({ isAdmin: false, canPrices: true, productosKits: true }).includes('productos'));
  for (const gone of ['ranking', 'costos', 'precios']) assert.ok(!stockExtraTabIds({ isAdmin: true, canPrices: true, productosKits: true }).includes(gone), `${gone} ya no es pestaña`);
});
