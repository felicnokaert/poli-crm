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

test('las órdenes de práctica no cuentan como mercadería en camino', async () => {
  const { incomingByCode: incoming, PRACTICE_ORDER, PRACTICE_STEPS, practiceEta } = await import('../src/purchase-orders.mjs');
  const orders = [{ id: 'r', status: 'pedida', number: 'OC-1', is_test: false }, { id: 't', status: 'pedida', number: 'OC-2', is_test: true }];
  const items = [{ order_id: 'r', sku: 'BL-20', quantity: 5, received_qty: 0 }, { order_id: 't', sku: 'BL-20', quantity: 50, received_qty: 0 }];
  const all = incoming(orders, items);
  const withTest = incoming([{ ...orders[1], is_test: false }], [items[1]]);
  assert.notDeepEqual(all, withTest);
  assert.equal(JSON.stringify(all).includes('50'), false);
  assert.equal(PRACTICE_ORDER.is_test, true);
  assert.ok(PRACTICE_STEPS.length >= 5);
  assert.equal(practiceEta(Date.parse('2026-12-01T15:00:00Z')), '2026-12-08');
});

test('recibir una orden de práctica no toca costos ni el conteo', async () => {
  const { receive, deleteTestOrder } = await import('../src/purchase-store.js');
  const calls = [];
  const chain = (table) => {
    const q = {
      _t: table,
      update(row) { calls.push(['update', table, row]); return q; },
      upsert(row) { calls.push(['upsert', table, row]); return Promise.resolve({ error: null }); },
      insert(row) { calls.push(['insert', table, row]); return Promise.resolve({ error: null }); },
      delete() { calls.push(['delete', table]); return q; },
      eq() { return q; },
      select() { return q; },
      single() { return Promise.resolve({ data: table === 'purchase_orders' ? { id: 'o1', is_test: true, status: 'recibida' } : { id: 'i1', sku: 'BL-20', quantity: 10, received_qty: 10, unit_cost: 1000 }, error: null }); },
      then(resolve) { return Promise.resolve({ error: null }).then(resolve); },
    };
    return q;
  };
  const supabase = { from: chain, rpc: async () => ({ data: [{ id: 'i1', sku: 'BL-20', quantity: 10, received_qty: 10 }], error: null }) };
  const order = { id: 'o1', is_test: true, depot: 'otro', currency: 'ARS' };
  const item = { id: 'i1', sku: 'BL-20', name: 'Balde', quantity: 10, received_qty: 0, unit_cost: 1000 };
  const result = await receive(supabase, order, [item], [{ item, qty: 10 }], [], 'Diego');
  assert.ok(result.simulated, 'devuelve lo que habría hecho');
  assert.equal(calls.some(([kind, table]) => kind === 'upsert' && table === 'product_costs'), false, 'no toca costos');
  await assert.rejects(() => deleteTestOrder(supabase, { id: 'x', is_test: false }), /práctica/);
});

test('recibir sin permiso de costos: el costo queda pendiente en el historial (no se pierde)', async () => {
  const { receive } = await import('../src/purchase-store.js');
  const calls = [];
  const chain = (table) => {
    const q = {
      update(row) { calls.push(['update', table, row]); return q; },
      upsert(row) { calls.push(['upsert', table, row]); return Promise.resolve({ error: table === 'product_costs' ? { message: 'new row violates row-level security policy' } : null }); },
      insert(row) { calls.push(['insert', table, row]); return Promise.resolve({ error: null }); },
      eq() { return q; },
      select() { return q; },
      single() { return Promise.resolve({ data: table === 'purchase_orders' ? { id: 'o2', status: 'recibida' } : { id: 'i2', sku: 'BL-20', quantity: 10, received_qty: 10, unit_cost: 1000 }, error: null }); },
    };
    return q;
  };
  const order = { id: 'o2', is_test: false, depot: 'otro', currency: 'ARS' };
  const item = { id: 'i2', sku: 'BL-20', name: 'Balde', quantity: 10, received_qty: 0, unit_cost: 1000 };
  const result = await receive({ from: chain, rpc: async () => ({ data: [{ id: 'i2', sku: 'BL-20', quantity: 10, received_qty: 10 }], error: null }) }, order, [item], [{ item, qty: 10 }], [], 'Nahuel');
  assert.equal(result.costsPending, 1);
  const evento = calls.find(([kind, table]) => kind === 'insert' && table !== 'product_costs');
  assert.deepEqual(JSON.stringify(evento).includes('costos_pendientes'), true);
});

test('recibir (05/12): suma sobre lo que hay en la base, no sobre la pantalla; sin la función, relee y reintenta', async () => {
  const { receiveItemQty } = await import('../src/purchase-store.js');
  // Con la función de la base: la suma la hace la base.
  const rpcCalls = [];
  const conFuncion = { rpc: async (name, args) => { rpcCalls.push([name, args]); return { data: [{ id: 'i1', received_qty: 7 }], error: null }; } };
  const row = await receiveItemQty(conFuncion, { id: 'i1', received_qty: 0 }, 3, true);
  assert.equal(row.received_qty, 7);
  assert.deepEqual(rpcCalls, [['purchase_item_receive', { p_item: 'i1', p_qty: 3, p_added: true }]]);
  // Sin la función: la pantalla dice 0 pero otra persona ya recibió 4; y en el medio alguien suma 2 más.
  let base = 4;
  const updates = [];
  const sinFuncion = {
    rpc: async () => ({ data: null, error: { code: 'PGRST202', message: 'Could not find the function' } }),
    from() {
      const q = { _upd: null, _eqs: [],
        select() { return q; }, update(r) { q._upd = r; return q; }, eq(k, v) { q._eqs.push([k, v]); return q; },
        maybeSingle() { const leido = base; return Promise.resolve({ data: { id: 'i1', received_qty: leido, added_to_count: false }, error: null }); },
        then(resolve) {
          const esperado = q._eqs.find(([k]) => k === 'received_qty')?.[1];
          if (updates.length === 0) base += 2; // otra persona guardó en el medio
          updates.push(q._upd);
          if (esperado !== base) return Promise.resolve({ data: [], error: null }).then(resolve);
          base = q._upd.received_qty;
          return Promise.resolve({ data: [{ id: 'i1', received_qty: base }], error: null }).then(resolve);
        },
      };
      return q;
    },
  };
  const ok = await receiveItemQty(sinFuncion, { id: 'i1', received_qty: 0 }, 3);
  assert.equal(ok.received_qty, 9, '4 + 2 de la otra persona + 3 de ahora');
  assert.equal(updates.length, 2, 'el primer intento no pisó y se reintentó');
});
