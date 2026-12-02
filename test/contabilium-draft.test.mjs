import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isDraftComprobante, withoutDrafts } from '../src/contabilium-draft.mjs';
import { buildCustomerBase } from '../src/customer-base.mjs';
import { sellerStats } from '../src/seller-stats.mjs';

const draft = { company: 'POLIPLAST', id: 1, tipo: 'FCA', numero: '0011-00000000', fecha: '2026-11-26', cliente: 'Cliente Prueba SA', cliente_id: 7, total: 900000, vendedor: '19719' };
const real = { company: 'POLIPLAST', id: 2, tipo: 'FCA', numero: '0011-00012345', fecha: '2026-11-20', cliente: 'Cliente Prueba SA', cliente_id: 7, total: 100000, vendedor: '19719' };

test('2/12: un borrador de Contabilium (0011-00000000) no es venta', () => {
  assert.equal(isDraftComprobante(draft), true);
  assert.equal(isDraftComprobante(real), false);
  const { byClient } = buildCustomerBase([draft, real], [{ id: 'c1', company: 'Cliente Prueba SA' }], { today: '2026-12-02' });
  const info = byClient.get('c1');
  assert.ok(info);
  assert.equal(info.lastPurchase, '2026-11-20');
  const rows = sellerStats({ comprobantes: [draft, real], items: [], names: { 19719: 'Felipe' } });
  const felipe = rows.find((row) => row.name === 'Felipe' || row.id === '19719');
  assert.equal(felipe.comprobantes ?? felipe.count ?? felipe.invoices, 1);
});

test('withoutDrafts pide «numero not like %-00000000»', () => {
  const calls = [];
  const query = { not: (...args) => { calls.push(args); return query; } };
  assert.equal(withoutDrafts(query), query);
  assert.deepEqual(calls, [['numero', 'like', '%-00000000']]);
});

test('el ranking saca los renglones de borradores por empresa e id', async () => {
  const { draftKeys, withoutDraftItems } = await import('../src/contabilium-draft.mjs');
  const fake = { from: () => ({ select: () => ({ like: () => ({ limit: async () => ({ data: [{ company: 'POLIPLAST', id: 1 }], error: null }) }) }) }) };
  const keys = await draftKeys(fake);
  const items = [{ company: 'POLIPLAST', comprobante_id: '1', cantidad: 5 }, { company: 'POLIPLAST', comprobante_id: '2', cantidad: 3 }, { company: 'COMARG', comprobante_id: '1', cantidad: 1 }];
  assert.deepEqual(withoutDraftItems(items, keys).map((row) => `${row.company}|${row.comprobante_id}`), ['POLIPLAST|2', 'COMARG|1']);
});
