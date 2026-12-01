import test from 'node:test';
import assert from 'node:assert/strict';
import { commissionFloorMonths, floorForMonth, freezeClosedMonths, saleCommissionWithFloor, setFloorForMonth } from '../src/sales-model.mjs';

const units = { Poliplast: { rate: 0.03, invoicePoints: ['0006'] } };
const sale = (date, net) => ({ date, unit: 'Poliplast', pointOfSale: '0006', currency: 'ARS', netAmount: net, total: net });
const now = { currentMonth: '2026-12' };
const opts = { units, firstMonth: '2026-10', currentMonth: '2026-12' };

test('cambiar el piso de un mes no cambia los anteriores', () => {
  let floor = { enabled: true, amount: 1000, currency: 'ARS' };
  floor = setFloorForMonth(floor, '2026-12', { amount: 5000 }, opts);
  assert.equal(floorForMonth(floor, '2026-10', now).amount, 1000);
  assert.equal(floorForMonth(floor, '2026-11', now).amount, 1000);
  assert.equal(floorForMonth(floor, '2026-12', now).amount, 5000);
  assert.equal(floorForMonth(floor, '2027-01', now).amount, 5000);
  assert.equal(floor.amount, 5000);
  const months = commissionFloorMonths([sale('2026-11-10', 2000), sale('2026-12-10', 2000)], floor);
  assert.equal(months['2026-11'].reached, true);
  assert.equal(months['2026-12'].reached, false);
});

test('tocar el piso de diciembre y después la tasa de la unidad cambia diciembre y no noviembre', () => {
  let floor = setFloorForMonth({}, '2026-12', { amount: 0 }, opts);
  const newUnits = { Poliplast: { rate: 0.05, invoicePoints: ['0006'] } };
  floor = freezeClosedMonths(floor, units, { firstMonth: '2026-10', currentMonth: '2026-12' });
  const nov = saleCommissionWithFloor(sale('2026-11-05', 1000), newUnits, floor, {}, now);
  const dec = saleCommissionWithFloor(sale('2026-12-05', 1000), newUnits, floor, {}, now);
  assert.equal(Math.round(nov), 30);
  assert.equal(Math.round(dec), 50);
});

test('el % cambiado a propósito vale solo para ese mes y se puede volver a la de la unidad', () => {
  let floor = setFloorForMonth({}, '2026-12', { rates: { Poliplast: 0.04 } }, opts);
  assert.equal(Math.round(saleCommissionWithFloor(sale('2026-12-05', 1000), units, floor, {}, now)), 40);
  assert.equal(Math.round(saleCommissionWithFloor(sale('2027-01-05', 1000), units, floor, {}, now)), 30);
  floor = setFloorForMonth(floor, '2026-12', { rates: { Poliplast: null } }, opts);
  assert.equal(Math.round(saleCommissionWithFloor(sale('2026-12-05', 1000), units, floor, {}, now)), 30);
});
