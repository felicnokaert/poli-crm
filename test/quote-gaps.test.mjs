import test from 'node:test';
import assert from 'node:assert/strict';
import { quoteGaps, quoteGapsQuestion } from '../src/quote-send.mjs';

const ok = { id: 1, quantity: 2, row: { gross: 10, currency: 'USD' } };

test('presupuesto completo: no avisa nada', () => {
  assert.deepEqual(quoteGaps({ client: 'Taller Sur', lines: [ok], validDays: 7, dollar: { rate: 1500 } }), []);
});

test('avisa cliente, sin precio, sin cantidad, mínimo mayorista, validez y dólar', () => {
  const gaps = quoteGaps({ client: ' ', lines: [{ id: 2, quantity: 1, row: null }, { id: 3, quantity: 0, row: { gross: 5, currency: 'USD' } }], warnings: [{ brand: 'Resinplast' }], validDays: 0, dollar: null });
  assert.deepEqual(gaps, ['falta el cliente', '1 producto va sin precio', '1 producto no tiene cantidad', 'no llega al mínimo mayorista de Resinplast', 'no dice hasta cuándo vale', 'falta el dólar del día para pasar a pesos']);
  assert.match(quoteGapsQuestion(gaps), /¿Lo mandás igual\?$/);
});

test('sin productos y precios raros', () => {
  assert.deepEqual(quoteGaps({ client: 'X', lines: [], validDays: 7 }), ['no tiene productos']);
  assert.deepEqual(quoteGaps({ client: 'X', lines: [ok], validDays: 7, dollar: { rate: 1 }, rare: () => ({}) }), ['1 precio parece raro (⚠ Precio raro)']);
});
