import test from 'node:test';
import assert from 'node:assert/strict';
import { recommendFor, technicalRecommendations } from '../src/quote-recommend.mjs';
import { boughtTogether } from '../src/quote-client.mjs';

const pick = (list) => list.map((item) => [item.sku, item.quantity]);

test('recomendado: tambor de R-11 → catalizador y acelerador al 2 %', () => {
  assert.deepEqual(pick(technicalRecommendations([{ sku: 'R-11', quantity: 220 }])), [['MH1001', 4.4], ['1001-MEK', 4.4]]);
  assert.deepEqual(pick(technicalRecommendations([{ sku: 'R-29', quantity: 220 }])), [['1001-MEK', 4.4]]);
  // Lo que ya está no se recomienda.
  assert.deepEqual(technicalRecommendations([{ sku: 'R-29', quantity: 20 }, { sku: '1001-MEK', quantity: 1 }]), []);
});

test('recomendado: fibra → resina al doble; gelcoat → MEK; epoxi → catalizador 2:1', () => {
  assert.deepEqual(pick(technicalRecommendations([{ sku: 'FV-300', quantity: 45 }])), [['R-29', 90]]);
  assert.deepEqual(pick(technicalRecommendations([{ sku: 'FV-300-1M2', quantity: 10 }])), [['R-29', 6]]);
  assert.deepEqual(pick(technicalRecommendations([{ sku: 'GC1020-1', quantity: 5 }])), [['1001-MEK', 0.1]]);
  assert.deepEqual(pick(technicalRecommendations([{ sku: 'R-29', quantity: 100 }, { sku: 'GC1030', quantity: 20 }])), [['1001-MEK', 2.4]]);
  assert.deepEqual(pick(technicalRecommendations([{ sku: 'RE-608-1', quantity: 10 }])), [['RE-608-CAT', 5]]);
  // Kits y presentaciones con catalizador incluido no recomiendan nada.
  assert.deepEqual(technicalRecommendations([{ sku: 'RE-608-1.6', quantity: 2 }]), []);
});

test('recomendado: lo que se suele llevar con cantidad proporcional y sin «veces»', () => {
  const rows = [
    { comprobante_id: 1, codigo: 'PU-46', nombre: 'Espuma', cantidad: 12 }, { comprobante_id: 1, codigo: 'PIST', nombre: 'Pistola', cantidad: 1 }, { comprobante_id: 1, codigo: 'LIMP', nombre: 'Limpiador', cantidad: 2 },
    { comprobante_id: 2, codigo: 'PU-46', nombre: 'Espuma', cantidad: 24 }, { comprobante_id: 2, codigo: 'PIST', nombre: 'Pistola', cantidad: 2 }, { comprobante_id: 2, codigo: 'LIMP', nombre: 'Limpiador', cantidad: 4 },
  ];
  const together = boughtTogether(rows, ['PU-46']);
  assert.equal(together.find((item) => item.code === 'LIMP').ratio.toFixed(4), (1 / 6).toFixed(4));
  const out = recommendFor([{ sku: 'PU-46', quantity: 36 }], together);
  assert.deepEqual(out.map((item) => [item.sku, item.quantity, item.source]), [['PIST', 3, 'historico'], ['LIMP', 6, 'historico']]);
  assert.ok(out.every((item) => !('times' in item)));
});

test('recomendado: la técnica gana y no se repite con lo que se suele llevar', () => {
  const together = [{ code: '1001-MEK', name: 'Catalizador', ratio: 0.5, integer: true, bases: ['R-11'] }, { code: 'P1001', name: 'Pincel', ratio: 0.05, integer: true, bases: ['R-11'] }];
  const out = recommendFor([{ sku: 'R-11', quantity: 100 }], together);
  assert.deepEqual(out.map((item) => [item.sku, item.source]), [['MH1001', 'tecnico'], ['1001-MEK', 'tecnico'], ['P1001', 'historico']]);
  assert.equal(out[2].quantity, 5);
});
