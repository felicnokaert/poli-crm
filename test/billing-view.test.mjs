import test from 'node:test';
import assert from 'node:assert/strict';

test('punto de venta: lista por empresa y separa empresa|pv', async () => {
  const { pointsOfSale, splitPointOfSale } = await import('../src/billing-view.mjs');
  assert.deepEqual(pointsOfSale('POLIOCHO').map((row) => row.value), ['0003', '0008']);
  assert.ok(pointsOfSale('').some((row) => row.value === 'POLIPLAST|0006' && row.label.startsWith('0006')));
  assert.deepEqual(splitPointOfSale('POLIPLAST|0006', ''), { company: 'POLIPLAST', pv: '0006' });
  assert.deepEqual(splitPointOfSale('0003', 'POLIOCHO'), { company: 'POLIOCHO', pv: '0003' });
  assert.deepEqual(splitPointOfSale('', 'COMARG'), { company: 'COMARG', pv: '' });
});
