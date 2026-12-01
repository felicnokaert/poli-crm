import test from 'node:test';
import assert from 'node:assert/strict';
import { boughtTogether, clientHistory, sameClient, searchWord } from '../src/quote-client.mjs';

test('cotizador: palabra para buscar al cliente y mismo cliente sin S.A./SRL', () => {
  assert.equal(searchWord('Baltico S.R.L.'), 'baltico');
  assert.equal(searchWord('Consumidor final'), '');
  assert.ok(sameClient('Báltico SRL', 'BALTICO S.R.L.'));
  assert.ok(!sameClient('Báltico Norte', 'BALTICO S.R.L.'));
});

test('cotizador: historial del cliente desde Contabilium (facturas, cotizaciones y productos)', () => {
  const now = Date.parse('2026-11-28T12:00:00Z');
  const comps = [
    { id: '1', company: 'POLIPLAST', tipo: 'FCA', fecha: '2026-11-10', cliente: 'BALTICO SRL', saldo: 1000 },
    { id: '2', company: 'POLIPLAST', tipo: 'FCA', fecha: '2025-06-01', cliente: 'BALTICO SRL', saldo: 0 },
    { id: '3', company: 'POLIPLAST', tipo: 'COT', fecha: '2026-11-20', cliente: 'BALTICO SRL', saldo: 0 },
  ];
  const items = [
    { comprobante_id: '1', codigo: 'kt-618 20', nombre: 'Kit 618', cantidad: 2, neto_usd: 500, fecha: '2026-11-10' },
    { comprobante_id: '2', codigo: 'KT-61820', nombre: 'Kit 618', cantidad: 1, neto_usd: 250, fecha: '2025-06-01' },
    { comprobante_id: '3', codigo: 'X', nombre: 'cotizado', cantidad: 9, neto_usd: 9, fecha: '2026-11-20' },
  ];
  const h = clientHistory(comps, items, now);
  // 30/11 (Felipe): la COT es una venta sin factura: cuenta como compra.
  assert.equal(h.lastPurchase, '2026-11-20');
  assert.equal(h.purchases12, 2);
  assert.equal(h.usd12, 509);
  assert.equal(h.saldo, 1000);
  assert.equal(h.lastQuote, '');
  assert.deepEqual(h.products.map((p) => [p.code, p.qty, p.times]), [['KT-61820', 3, 2], ['X', 9, 1]]);
  assert.equal(clientHistory([], []).found, false);
});

test('cotizador: se suele comprar junto (al menos 2 facturas, sin lo que ya está)', () => {
  const rows = [
    { comprobante_id: 'a', codigo: 'A' }, { comprobante_id: 'a', codigo: 'B' }, { comprobante_id: 'a', codigo: 'C' },
    { comprobante_id: 'b', codigo: 'A' }, { comprobante_id: 'b', codigo: 'B' },
    { comprobante_id: 'c', codigo: 'Z' }, { comprobante_id: 'c', codigo: 'B' },
  ];
  assert.deepEqual(boughtTogether(rows, ['a']).map((r) => [r.code, r.times]), [['B', 2]]);
  assert.deepEqual(boughtTogether(rows, []), []);
});

test('últimas 10 facturas del cliente con productos y precio por unidad (01/12)', async () => {
  const { lastInvoices } = await import('../src/quote-client.mjs');
  const invoices = Array.from({ length: 12 }, (_, i) => ({ id: i + 1, tipo: 'FCA', numero: `0001-${i + 1}`, fecha: `2026-11-${String(28 - i).padStart(2, '0')}`, company: 'POLIPLAST' }));
  const items = [
    { comprobante_id: 1, codigo: 'pu-46', nombre: 'Espuma PU-46', cantidad: 4, neto_usd: 40 },
    { comprobante_id: 1, codigo: '', nombre: 'Flete', cantidad: 1, neto_usd: 10 },
    { comprobante_id: 2, codigo: 'BL-10', nombre: 'Balde 10 L', cantidad: 10, neto_usd: 25 },
  ];
  const out = lastInvoices(invoices, items);
  assert.equal(out.length, 10);
  assert.equal(out[0].numero, '0001-1');
  assert.deepEqual(out[0].lines.map((l) => [l.code, l.qty, l.unitUsd]), [['PU-46', 4, 10]]);
  assert.equal(out[1].usd, 25);
  assert.deepEqual(out[2].lines, []);
});
