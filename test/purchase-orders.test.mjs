import test from 'node:test';
import assert from 'node:assert/strict';
import { countEntries, countLogKey, incomingByCode, orderFlags, orderProgress, statusAfterReception } from '../src/purchase-orders.mjs';

const now = Date.parse('2026-11-28T15:00:00Z');

test('órdenes: atrasada, pagada sin recibir y recibida sin pagar', () => {
  assert.deepEqual(orderFlags({ status: 'en_camino', eta: '2026-11-25', paid: true }, now).map((f) => f.id), ['atrasada', 'pagada-sin-recibir']);
  assert.deepEqual(orderFlags({ status: 'borrador', eta: '2026-11-01' }, now), []);
  assert.deepEqual(orderFlags({ status: 'recibida', paid: false }, now).map((f) => f.id), ['sin-pagar']);
  assert.match(orderFlags({ status: 'pedida', eta: '2026-11-27' }, now)[0].text, /1 día/);
});

test('órdenes: avance y estado tras recibir', () => {
  const items = [{ quantity: 10, received_qty: 4 }, { quantity: 5, received_qty: 9 }];
  assert.deepEqual(orderProgress(items), { ordered: 15, received: 9, pct: 60 });
  assert.equal(statusAfterReception(items), 'recibida_parcial');
  assert.equal(statusAfterReception([{ quantity: 2, received_qty: 2 }]), 'recibida');
  assert.equal(statusAfterReception([{ quantity: 2, received_qty: 0 }]), null);
});

test('órdenes: en camino por código (sin borradores ni recibidas)', () => {
  const orders = [{ id: 'a', number: 'OC-1', status: 'en_camino', eta: '2026-12-02' }, { id: 'b', number: 'OC-2', status: 'borrador' }, { id: 'c', number: 'OC-3', status: 'pedida', eta: '2026-12-01' }];
  const items = [{ order_id: 'a', sku: 'iso pm tam', quantity: 10, received_qty: 2 }, { order_id: 'b', sku: 'ISOPMTAM', quantity: 99 }, { order_id: 'c', sku: 'ISOPMTAM', quantity: 4 }];
  const map = incomingByCode(orders, items);
  assert.deepEqual(map.get('ISOPMTAM'), { qty: 12, orders: ['OC-1', 'OC-3'], eta: '2026-12-01' });
});

test('órdenes: lo recibido se suma al último conteo del depósito', () => {
  const latest = [{ sku: 'SP-618', depId: 'dep-mtkk777i', count: 3, unit: 'Tambor', cap: 220, name: '618 SP', category: 'Químicos' }, { sku: 'SP-618', depId: 'mardel', count: 50 }];
  const rows = countEntries([{ sku: 'SP-618', qty: 2 }, { sku: 'NUEVO-1', name: 'Nuevo', qty: 5, unit: 'Unidad' }, { sku: 'X', qty: 0 }], latest, { depot: 'vd', who: 'Diego', now });
  assert.equal(rows.length, 2);
  assert.deepEqual([rows[0].cant, rows[0].unidad, rows[0].modo, rows[0].depId, rows[0].fecha, rows[0].hora], [5, 'Tambor', 'sumar', 'dep-mtkk777i', '28/11/2026', '12:00']);
  assert.equal(rows[1].cant, 5);
  assert.equal(countLogKey('vd', 'Diego', now), 'log:dep-mtkk777i:Recepción de compra (Diego):2026-11-28');
  assert.deepEqual(countEntries([{ sku: 'A', qty: 1 }], [], { depot: 'otro' }), []);
});
