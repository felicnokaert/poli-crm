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

test('totales de facturación: neto por moneda, NC en negativo y agrupación por período', async () => {
  const { billingTotals, groupForPeriod, periodLabel, signed } = await import('../src/billing-view.mjs');
  const t = billingTotals([
    { periodo: '2026-11-01', moneda: 'USD', facturado: 1000, creditos: -200, cantidad: 5 },
    { periodo: '2026-10-01', moneda: 'USD', facturado: 500, creditos: 0, cantidad: 2 },
    { periodo: '2026-11-01', moneda: 'ARS', facturado: 3000, creditos: -1000, cantidad: 3 },
  ]);
  assert.equal(t.USD.neto, 1300);
  assert.equal(t.USD.creditos, -200);
  assert.equal(t.USD.cantidad, 7);
  assert.deepEqual(t.USD.series.map((p) => p.periodo), ['2026-10-01', '2026-11-01']);
  assert.equal(t.ARS.neto, 2000);
  assert.equal(groupForPeriod('30'), 'day');
  assert.equal(groupForPeriod('60'), 'week');
  assert.equal(groupForPeriod('365'), 'month');
  assert.equal(groupForPeriod(''), 'year');
  assert.equal(periodLabel('2026-11-01', 'month'), 'nov 26');
  assert.equal(signed({ tipo: 'NCA', total: -50 }), -50);
  assert.equal(signed({ tipo: 'FCA', total: 80 }), 80);
});
