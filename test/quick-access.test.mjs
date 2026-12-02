import test from 'node:test';
import assert from 'node:assert/strict';
import { PIN_MAX, countUse, pinToggle, pinsFull, quickAccessIds } from '../src/quick-access.mjs';

test('Acceso rápido: fijadas primero, después las más usadas, solo las permitidas', () => {
  let value = { uses: {}, pins: [] };
  for (let i = 0; i < 5; i += 1) value = countUse(value, 'sales');
  for (let i = 0; i < 3; i += 1) value = countUse(value, 'quoter');
  value = countUse(value, 'map');
  value = pinToggle(value, 'entregas');
  assert.deepEqual(quickAccessIds(value, ['sales', 'quoter', 'map', 'entregas', 'dashboard']), ['entregas', 'sales', 'quoter']);
  assert.deepEqual(quickAccessIds(value, ['quoter']), ['quoter']);
  assert.deepEqual(pinToggle(value, 'entregas').pins, []);
});

test('Acceso rápido: tope de fijadas sin pisar ni reordenar (02/12)', () => {
  let value = { uses: {}, pins: [] };
  for (const id of ['a', 'b', 'c', 'd']) value = pinToggle(value, id);
  assert.equal(PIN_MAX, 4);
  assert.deepEqual(value.pins, ['a', 'b', 'c', 'd']);
  assert.equal(pinsFull(value, 'e'), true);
  assert.deepEqual(pinToggle(value, 'e').pins, ['a', 'b', 'c', 'd']);
  assert.equal(pinsFull(value, 'b'), false);
  assert.deepEqual(pinToggle(value, 'b').pins, ['a', 'c', 'd']);
});
