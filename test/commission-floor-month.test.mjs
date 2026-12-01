import test from 'node:test';
import assert from 'node:assert/strict';
import { commissionFloorMonths, floorForMonth, saleCommissionWithFloor, setFloorForMonth } from '../src/sales-model.mjs';

const units = { Poliplast: { rate: 0.03, invoicePoints: ['0006'] } };
const sale = (date, net) => ({ date, unit: 'Poliplast', pointOfSale: '0006', currency: 'ARS', netAmount: net, total: net });

test('cambiar el piso de un mes no cambia los anteriores', () => {
  let floor = { enabled: true, amount: 1000, currency: 'ARS' };
  floor = setFloorForMonth(floor, '2026-12', { amount: 5000, rates: { Poliplast: 0.05 } }, { units, firstMonth: '2026-10', currentMonth: '2026-12' });
  assert.equal(floorForMonth(floor, '2026-10').amount, 1000);
  assert.equal(floorForMonth(floor, '2026-11').amount, 1000);
  assert.equal(floorForMonth(floor, '2026-12').amount, 5000);
  assert.equal(floorForMonth(floor, '2027-01').amount, 5000);
  assert.equal(floor.amount, 5000);
  const sales = [sale('2026-11-10', 2000), sale('2026-12-10', 2000)];
  const months = commissionFloorMonths(sales, floor);
  assert.equal(months['2026-11'].reached, true);
  assert.equal(months['2026-12'].reached, false);
});

test('la comisión del mes guardada manda', () => {
  let floor = {};
  floor = setFloorForMonth(floor, '2026-11', { rates: { Poliplast: 0.05 } }, { units, firstMonth: '2026-10', currentMonth: '2026-12' });
  const oct = saleCommissionWithFloor(sale('2026-10-05', 1000), units, floor, {});
  const nov = saleCommissionWithFloor(sale('2026-11-05', 1000), units, floor, {});
  assert.equal(Math.round(oct), 30);
  assert.equal(Math.round(nov), 50);
});
