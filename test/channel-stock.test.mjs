import test from 'node:test';
import assert from 'node:assert/strict';
import { channelStock, channelStockAlerts } from '../src/channel-stock.mjs';

const products = [
  { id: 1, title: 'Balde Poliplus 740', status: 'active' },
  { id: 2, title: 'Resina', status: 'active' },
  { id: 3, title: 'Borrador', status: 'draft' },
  { id: 4, title: 'Sin cruce', status: 'active' },
];
const variants = [
  { product_id: 1, sku: 'kt-740-450', inventory_quantity: 0, inventory_policy: 'CONTINUE' },
  { product_id: 2, sku: 'RE-1', inventory_quantity: 0, inventory_policy: 'DENY' },
  { product_id: 3, sku: 'BO-1', inventory_quantity: 5, inventory_policy: 'DENY' },
  { product_id: 4, sku: 'NADA', inventory_quantity: 5, inventory_policy: 'DENY' },
];
const mlItems = [
  { sku: 'KT-740-450', status: 'paused', available_quantity: 0, sold_quantity: 40 },
  { sku: 'RE-1', status: 'active', available_quantity: 12, sold_quantity: 9 },
  { sku: 'BO-1', status: 'paused', available_quantity: 0, sold_quantity: 1 },
];

test('sobreventa: se vende en Shopify pero ML está pausado', () => {
  const { oversell, restock } = channelStock({ products, variants, mlItems });
  assert.deepEqual(oversell.map((item) => item.id), [1]);
  assert.equal(oversell[0].variants[0].sku, 'KT-740-450');
  assert.deepEqual(restock.map((item) => item.id), [2]);
});

test('no cuenta borradores ni productos sin publicación en ML', () => {
  const { oversell, restock } = channelStock({ products, variants, mlItems });
  assert.ok(![...oversell, ...restock].some((item) => item.id === 3 || item.id === 4));
});

test('alertas: una por tipo con ejemplos', () => {
  const alerts = channelStockAlerts({ products, variants, mlItems });
  assert.deepEqual(alerts.map((alert) => alert.type), ['sobreventa-shopify', 'reposicion-shopify']);
  assert.match(alerts[0].detail, /Balde Poliplus 740/);
});

test('30/11: un producto sin seguimiento de stock no es «en 0» (Shopify lo vende igual) y sí puede ser sobreventa', () => {
  const products = [{ id: 'P1', status: 'ACTIVE', title: 'Sin seguimiento', tracks_inventory: false }, { id: 'P2', status: 'ACTIVE', title: 'Con seguimiento' }];
  const variants = [{ product_id: 'P1', sku: 'A', inventory_quantity: 0 }, { product_id: 'P2', sku: 'B', inventory_quantity: 0 }];
  const withStock = channelStock({ products, variants, mlItems: [{ sku: 'A', status: 'active', available_quantity: 5 }, { sku: 'B', status: 'active', available_quantity: 5 }] });
  assert.deepEqual(withStock.restock.map((row) => row.id), ['P2']);
  const noStock = channelStock({ products, variants, mlItems: [{ sku: 'A', status: 'paused', available_quantity: 0 }] });
  assert.deepEqual(noStock.oversell.map((row) => row.id), ['P1']);
});

test('1/12: una publicación pausada con stock no es sobreventa y una variante sin seguimiento no está «en 0»', () => {
  const products = [{ id: 'P', status: 'ACTIVE', title: 'Balde' }];
  const paused = channelStock({ products, variants: [{ product_id: 'P', sku: 'B-1', inventory_quantity: 999 }], mlItems: [{ sku: 'B-1', status: 'paused', available_quantity: 300 }] });
  assert.equal(paused.oversell.length, 0);
  const untracked = channelStock({ products, variants: [{ product_id: 'P', sku: 'B-1', inventory_quantity: 0, inventory_policy: 'UNTRACKED' }], mlItems: [{ sku: 'B-1', status: 'active', available_quantity: 30 }] });
  assert.equal(untracked.restock.length, 0);
});

test('1/12: el aviso de Shopify deja la fila del pedido para Operación', async () => {
  const { orderRowFromWebhook } = await import('../lib/shopify-orders.mjs');
  const row = orderRowFromWebhook({ id: 7, name: '#1201', created_at: '2026-12-01T03:41:05Z', financial_status: 'paid', fulfillment_status: null, shipping_lines: [{ title: 'Envío a domicilio' }], current_total_price: '30888.00', currency: 'ARS' });
  assert.equal(row.id, 'gid://shopify/Order/7');
  assert.equal(row.financial_status, 'PAID');
  assert.equal(row.fulfillment_status, 'UNFULFILLED');
  assert.equal(row.delivery, 'SHIPPING');
  const { pendingOrders } = await import('../src/shopify-operation.mjs');
  const now = Date.parse('2026-12-01T15:00:00Z');
  assert.equal(pendingOrders([row], now).length, 0);
  assert.equal(pendingOrders([row], now, { all: true }).length, 1);
});
