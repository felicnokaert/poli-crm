import test from 'node:test';
import assert from 'node:assert/strict';
import { loadJsxModule } from './helpers/load-jsx.mjs';

const { stockExtraTabIds } = await loadJsxModule('src/StockHub.jsx');

test('Stock: Costos y kits solo administradores; Ranking admin o quien ve Productos; Expedición no ve ninguna', () => {
  assert.deepEqual(stockExtraTabIds({ isAdmin: true, canPrices: true }), ['ranking', 'costos', 'precios']);
  assert.deepEqual(stockExtraTabIds({ isAdmin: false, canRanking: true }), ['ranking'], 'un comercial ve el ranking pero no los costos');
  assert.deepEqual(stockExtraTabIds({ isAdmin: false, canRanking: false, canPrices: false }), [], 'expedición o depósito: solo el stock');
  assert.ok(!stockExtraTabIds({ isAdmin: false, canRanking: true, canPrices: true }).includes('costos'));
  assert.deepEqual(stockExtraTabIds({ isAdmin: true, productosKits: true }), ['productos', 'ranking', 'costos'], 'Productos y kits: solo administradores');
  assert.ok(!stockExtraTabIds({ isAdmin: false, canRanking: true, productosKits: true }).includes('productos'));
});
