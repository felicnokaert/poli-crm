import test from 'node:test';
import assert from 'node:assert/strict';
import { updateOrder } from '../src/mostrador-store.js';
import { invoiceText } from '../src/mostrador.mjs';

function fakeSupabase(rows) {
  return {
    from() {
      const filters = [];
      let patch = null;
      const api = {
        update(p) { patch = p; return api; },
        eq(col, val) { filters.push([col, val]); return api; },
        select() { return api; },
        async maybeSingle() {
          const row = rows.find((r) => filters.every(([c, v]) => r[c] === v));
          if (!row) return { data: null, error: null };
          Object.assign(row, patch);
          return { data: { ...row }, error: null };
        },
      };
      return api;
    },
  };
}

test('Mostrador: no pisa la respuesta del depósito si el pedido cambió de estado', async () => {
  const rows = [{ id: 'p1', estado: 'respondido', historial: [] }];
  const viejo = { id: 'p1', estado: 'pendiente', historial: [] };
  const r = await updateOrder(fakeSupabase(rows), viejo, { estado: 'cancelado' }, 'Canceló', 'Eze');
  assert.equal(r.stale, true);
  assert.equal(rows[0].estado, 'respondido');
  const ok = await updateOrder(fakeSupabase(rows), rows[0], { estado: 'confirmado' }, 'Aceptó', 'Eze');
  assert.equal(ok.order.estado, 'confirmado');
});

test('Mostrador: «Efectivo» dice «a cobrar» hasta que se registra el cobro', () => {
  const base = { numero: 1, lineas: [], cobro: { condicion: 'efectivo', efectivo: true } };
  assert.match(invoiceText(base), /Efectivo \(a cobrar en caja\)/);
  assert.match(invoiceText({ ...base, cobro: { ...base.cobro, monto: 100 } }), /Efectivo \(cobrado en caja\)/);
  assert.match(invoiceText({ ...base, cobro: null }), /Condición de pago: Cuenta corriente/);
});
