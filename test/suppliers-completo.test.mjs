import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSupplierBook, supplierVerdict } from '../src/suppliers.mjs';

test('mide si el proveedor manda el pedido completo', () => {
  const orders = [
    { id: 'a', supplier: 'Prov SA', status: 'recibida', ordered_at: '2026-10-01', eta: '2026-10-10', currency: 'ARS' },
    { id: 'b', supplier: 'Prov SA', status: 'recibida_parcial', ordered_at: '2026-10-05', eta: '2026-10-15', currency: 'ARS' },
    { id: 'c', supplier: 'Prov SA', status: 'recibida_parcial', ordered_at: '2026-12-01', eta: '2026-12-30', currency: 'ARS' },
  ];
  const items = [
    { order_id: 'a', sku: 'X', quantity: 10, received_qty: 10 },
    { order_id: 'b', sku: 'X', quantity: 10, received_qty: 4 },
    { order_id: 'c', sku: 'X', quantity: 10, received_qty: 2 },
  ];
  const [supplier] = buildSupplierBook({ orders, items, today: '2026-12-11' });
  assert.equal(supplier.completePct, 50);
  assert.ok(supplierVerdict(supplier).reasons.some((r) => r.includes('completo solo el 50 %')));
});
