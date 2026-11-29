import test from 'node:test';
import assert from 'node:assert/strict';
import { costIndex, costOf, kgPerUnit, kitCost, purchaseCostRow } from '../src/product-costs.mjs';
import { costFromConcept } from '../lib/contabilium.mjs';

test('costos: kilos por unidad desde el SKU o el nombre', () => {
  assert.equal(kgPerUnit('PG-F355-100G'), 0.1);
  assert.equal(kgPerUnit('KT-618-20', 'KIT 618 20 KG'), 20);
  assert.equal(kgPerUnit('ISO PM TAM', 'ISO PM'), null);
});

test('costos: kit de Dosificado = suma de componentes por kilo', () => {
  const costs = costIndex([
    { sku: 'ISO PM TAM', cost: 3, currency: 'USD', source: 'contabilium', name: 'ISO PM' },
    { sku: 'SP-618', cost: 4000, currency: 'ARS', source: 'compra', name: '618 SP' },
    { sku: 'PG-F355-100G', cost: 10, currency: 'USD', source: 'contabilium', name: 'PIGMENTO 100G' },
  ]);
  const kit = { sku: 'KT-PM778-1', componentes: [{ kg: 5, sku: 'ISO PM TAM' }, { kg: 5, sku: 'SP-618' }] };
  const result = kitCost(kit, costs, { rate: 1000 });
  assert.equal(result.cost, 5 * 3 + 5 * 4);
  assert.equal(result.estimated, true);
  assert.equal(kitCost({ componentes: [{ kg: 0.01, sku: 'PG-F355-100G' }] }, costs).cost, 1);
  assert.deepEqual(kitCost({ componentes: [{ kg: 1, sku: 'NADA' }] }, costs).missing, ['NADA']);
  const kits = new Map([['KTPM7781', kit]]);
  assert.equal(costOf('KT-PM778-1', { costs, kits: new Map([['KT-PM778-1', kit]]), rate: 1000 }).source, 'kit');
  assert.equal(costOf('SP-618', { costs, kits, rate: 1000 }).usd, 4);
});

test('costos: fila de compra y fila de Contabilium', () => {
  assert.equal(purchaseCostRow({ sku: 'sp-618', unit_cost: 0 }, {}), null);
  const row = purchaseCostRow({ sku: 'sp 618', unit_cost: 480, unit: 'tambor', name: '618' }, { currency: 'USD', number: 'OC-1', supplier: 'Covestro' }, 'Diego');
  assert.deepEqual([row.sku, row.cost, row.source, row.detail.orden], ['SP618', 480, 'compra', 'OC-1']);
  assert.equal(costFromConcept({ Codigo: 'pm248136', CostoInterno: 0.2, IDMoneda: 12756, Nombre: 'O-RING' }, 'POLIPLAST').currency, 'USD');
  assert.equal(costFromConcept({ Codigo: 'X', CostoInterno: 0 }), null);
});
