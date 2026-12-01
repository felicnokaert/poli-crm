import test from 'node:test';
import assert from 'node:assert/strict';
import { sellerStats } from '../src/seller-stats.mjs';
import { namesFromBody } from '../lib/contabilium-sellers.mjs';

test('ventas por vendedor: USD, unidades, clientes, notas de crédito y sin renglones', () => {
  const comprobantes = [
    { company: 'POLIPLAST', id: 1, tipo: 'FCA', fecha: '2026-11-10', cliente_id: 7, total: 1210, vendedor: '34829' },
    { company: 'POLIPLAST', id: 2, tipo: 'NCA', fecha: '2026-11-11', cliente_id: 7, total: 121, vendedor: '34829' },
    { company: 'POLIPLAST', id: 3, tipo: 'COT', fecha: '2026-11-12', cliente_id: 8, total: 500, vendedor: '25011' },
    { company: 'POLIPLAST', id: 4, tipo: 'FCB', fecha: '2026-10-01', cliente_id: 9, total: 999, vendedor: '25011' },
    { company: 'POLIPLAST', id: 5, tipo: 'RC', fecha: '2026-11-12', cliente_id: 9, total: 999, vendedor: '0' },
  ];
  const items = [
    { company: 'POLIPLAST', comprobante_id: 1, signo: 1, cantidad: 10, neto: 1000, neto_usd: 1, moneda: 'ARS' },
    { company: 'POLIPLAST', comprobante_id: 2, signo: -1, cantidad: 1, neto: 100, neto_usd: 0.1, moneda: 'ARS' },
  ];
  const rows = sellerStats({ comprobantes, items, names: { 34829: 'Brenda' }, from: '2026-11-01', to: '2026-11-30' });
  const brenda = rows.find((row) => row.id === '34829');
  assert.equal(brenda.name, 'Brenda');
  assert.equal(brenda.units, 9);
  assert.equal(brenda.ars, 900);
  assert.equal(brenda.clients, 1);
  assert.equal(brenda.comprobantes, 2);
  const other = rows.find((row) => row.id === '25011');
  assert.equal(other.name, 'Vendedor 25011');
  assert.equal(other.comprobantes, 1);
  assert.equal(other.withoutLines, 1);
  assert.equal(other.ars, 500);
  assert.ok(!rows.some((row) => row.id === 'sin-vendedor'));
});

test('nombres desde la respuesta de la API', () => {
  assert.deepEqual(namesFromBody({ Items: [{ Id: 34829, Nombre: 'Brenda', Apellido: 'Rodriguez' }, { Id: 1 }] }), { 34829: 'Brenda Rodriguez' });
});
