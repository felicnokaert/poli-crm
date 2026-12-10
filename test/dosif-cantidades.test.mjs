import test from 'node:test';
import assert from 'node:assert/strict';
import { cantidadesDe, conCantidad, limpiarCantidad, sinCantidad } from '../src/logistica/dosif-cantidades.mjs';

// 10/12 (Diego): de cada producto, en qué cantidades se dosifica (R29: 500 cm3, 1 kg, 2 kg). Solo consulta.
test('qué se dosifica: normaliza, ordena y no repite', () => {
  assert.equal(limpiarCantidad('1kg'), '1 kg');
  assert.equal(limpiarCantidad('500cc'), '500 cm3');
  assert.equal(limpiarCantidad('1.5 litros'), '1,5 L');
  assert.equal(limpiarCantidad('2 kilos'), '2 kg');
  let v = conCantidad({}, 'r-29', '2 kilos');
  v = conCantidad(v, 'R-29', '500 cm3');
  v = conCantidad(v, 'R-29', '1kg');
  v = conCantidad(v, 'R-29', '1 KG');
  assert.deepEqual(v, { 'R-29': ['500 cm3', '1 kg', '2 kg'] });
  v = sinCantidad(v, 'R-29', '1 kg');
  assert.deepEqual(v['R-29'], ['500 cm3', '2 kg']);
  assert.deepEqual(sinCantidad(sinCantidad(v, 'R-29', '500 cm3'), 'R-29', '2 kg'), {});
  assert.deepEqual(cantidadesDe(null), {});
  assert.deepEqual(cantidadesDe({ x: [] }), {});
});
