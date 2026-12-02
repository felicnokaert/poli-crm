import test from 'node:test';
import assert from 'node:assert/strict';
import { costForItem, skusOfItem } from '../src/sku-cost.mjs';
import { economicsView } from '../src/ml-economics-view.mjs';

const costs = new Map([
  ['PS-EMPU46M-1', { cost: 8, currency: 'USD', source: 'contabilium' }],
  ['PS-L47-1', { cost: 3, currency: 'USD', source: 'contabilium' }],
  ['PG-30GR-NE', { cost: 1500, currency: 'ARS', source: 'contabilium' }],
  ['RE-608-1', { cost: 20, currency: 'USD', source: 'contabilium' }],
  ['KT-618-1', { cost: 9, currency: 'USD', source: 'contabilium' }],
  ['BLNE-20-1', { cost: 2, currency: 'USD', source: 'contabilium' }],
]);

test('busca por SKU, variación y pack armado; dice por qué no lo encuentra', () => {
  assert.deepEqual(skusOfItem({ sku: '', variation_skus: [{ sku: 'pg-30gr-ne' }, { sku: '' }] }), ['PG-30GR-NE']);
  assert.equal(costForItem({ sku: 'PS-EMPU46M-1' }, costs).cost.usd, 8);
  assert.equal(costForItem({ sku: '', variation_skus: [{ sku: 'PG-30GR-NE' }] }, costs).cost.ars, 1500);
  const pack = costForItem({ sku: 'PS-EMPU46M-12+-L47-1' }, costs);
  assert.equal(pack.cost.usd, 8 * 12 + 3);
  assert.equal(pack.cost.estimated, true);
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

test('un número final que es tamaño o kilos no se toma como pack', () => {
  assert.equal(costForItem({ sku: 'RE-608-750', title: 'Resina Epoxi 750gr' }, costs).status, 'no-en-contabilium');
  assert.equal(costForItem({ sku: 'KT-618-45', title: 'Kit Poliplus 618 45 kg' }, costs).status, 'no-en-contabilium');
  assert.equal(costForItem({ sku: 'KT-618-2', title: 'Kit X 2 Kg Poliuretano' }, costs).status, 'no-en-contabilium');
  assert.equal(costForItem({ sku: 'BLNE-20-5', title: 'Balde 20 L negro' }, costs).status, 'no-en-contabilium');
  const pack = costForItem({ sku: 'BLNE-20-5', title: 'Balde 20 L Negro Con Tapa X5' }, costs);
  assert.equal(pack.cost.usd, 10);
  assert.equal(pack.cost.estimated, true);
});

test('ganancia real (02/12): el costo a mano de la publicación gana; si no, el del sistema; sin envío = sin medir', () => {
  const items = [{ id: 'A', status: 'active', price: 12100 }, { id: 'B', status: 'active', price: 12100 }, { id: 'C', status: 'active', price: 12100 }];
  const economics = [
    { id: 'A', units_30d: 1, revenue_30d: 12100, fees_30d: 1210, shipping_per_unit: 0, unit_cost: 9999 },
    { id: 'B', units_30d: 1, revenue_30d: 12100, fees_30d: 1210, shipping_per_unit: 0, unit_cost: 3000 },
    { id: 'C', units_30d: 1, revenue_30d: 12100, fees_30d: 1210, shipping_per_unit: null },
  ];
  const view = economicsView({
    items, economics,
    skus: { A: 'X-1', C: 'Z-1' },
    productCosts: { 'item:A': { ars: 5000, source: 'contabilium' }, 'item:C': { ars: 5000, source: 'contabilium' } },
    costStatus: { A: 'ok', B: 'sin-sku', C: 'ok' },
  });
  const by = Object.fromEntries(view.rows.map((row) => [row.item.id, row]));
  assert.equal(by.A.cost, 9999);
  assert.equal(by.A.costSource, 'manual');
  assert.equal(by.A.systemCost, 5000);
  assert.equal(by.B.cost, 3000);
  assert.equal(by.B.costSource, 'manual');
  assert.equal(by.C.margin, null);
  assert.match(by.C.marginMissing, /sin medir/);
});
