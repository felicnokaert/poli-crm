import test from 'node:test';
import assert from 'node:assert/strict';
import { costForItem, skusOfItem } from '../src/sku-cost.mjs';
import { economicsView } from '../src/ml-economics-view.mjs';

const costs = new Map([
  ['PS-EMPU46M-1', { cost: 8, currency: 'USD', source: 'contabilium' }],
  ['PS-L47-1', { cost: 3, currency: 'USD', source: 'contabilium' }],
  ['PG-30GR-NE', { cost: 1500, currency: 'ARS', source: 'contabilium' }],
]);

test('busca por SKU, variación y pack armado; dice por qué no lo encuentra', () => {
  assert.deepEqual(skusOfItem({ sku: '', variation_skus: [{ sku: 'pg-30gr-ne' }, { sku: '' }] }), ['PG-30GR-NE']);
  assert.equal(costForItem({ sku: 'PS-EMPU46M-1' }, costs).cost.usd, 8);
  assert.equal(costForItem({ sku: '', variation_skus: [{ sku: 'PG-30GR-NE' }] }, costs).cost.ars, 1500);
  const pack = costForItem({ sku: 'PS-EMPU46M-12+-L47-1' }, costs);
  assert.equal(pack.cost.usd, 8 * 12 + 3);
  assert.equal(costForItem({ sku: '' }, costs).status, 'sin-sku');
  assert.equal(costForItem({ sku: 'ZZ-1' }, costs).status, 'no-en-contabilium');
});

test('Stock y ganancia muestra el motivo en vez de un 0', () => {
  const items = [{ id: 'A', status: 'active' }, { id: 'B', status: 'active' }, { id: 'C', status: 'active' }];
  const view = economicsView({
    items,
    skus: { B: 'ZZ-1', C: 'PG-30GR-NE' },
    costStatus: { A: 'sin-sku', B: 'no-en-contabilium', C: 'ok' },
    productCosts: { 'item:C': { ars: 1500, source: 'contabilium', via: 'PG-30GR-NE' } },
  });
  const by = Object.fromEntries(view.rows.map((row) => [row.item.id, row]));
  assert.equal(by.A.costMissing, 'Sin SKU');
  assert.equal(by.B.costMissing, 'SKU no está en Contabilium');
  assert.equal(by.C.cost, 1500);
  assert.equal(by.C.costMissing, '');
});
