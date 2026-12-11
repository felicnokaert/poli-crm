import { test } from 'node:test';
import assert from 'node:assert/strict';
import { todayView, priceGap, ago, soldOutSelling } from '../src/ml-today.mjs';

const now = Date.parse('2026-12-10T12:00:00Z');

test('Hoy junta las 4 cosas y ordena lo que más espera primero', () => {
  const view = todayView({
    now,
    nickname: { 1: 'POLIPLAST' },
    questions: [
      { id: 'a', seller_id: 1, question: 'nueva', asked_at: '2026-12-10T11:00:00Z', status: 'pendiente' },
      { id: 'b', seller_id: 1, question: 'vieja', asked_at: '2026-12-09T10:00:00Z', status: 'pendiente' },
      { id: 'c', seller_id: 1, question: 'ya', asked_at: '2026-12-09T10:00:00Z', status: 'respondida' },
    ],
    claims: [{ claim_id: 9, cuenta: 'POLIPLAST', estado_ml: 'opened', fecha: '2026-12-08T00:00:00Z', resumen: 'No llegó' }, { claim_id: 8, estado_ml: 'closed' }],
    items: [
      { id: 'M1', seller_id: 1, title: 'Balde', status: 'paused', available_quantity: 0, sold_quantity: 50, visits_30d: 10 },
      { id: 'M2', seller_id: 1, title: 'Guante', status: 'paused', available_quantity: 0, sold_quantity: 5, visits_30d: 90 },
      { id: 'M3', seller_id: 1, title: 'Nunca vendió', status: 'paused', available_quantity: 0, sold_quantity: 0 },
    ],
    catalog: [{ item_id: 'M1', seller_id: 1, status: 'competing', our_price: 1000, price_to_win: 950, winner_nickname: 'OTRO' }, { item_id: 'M2', status: 'winning' }],
  });
  const by = Object.fromEntries(view.blocks.map((block) => [block.key, block]));
  assert.equal(by.preguntas.count, 2);
  assert.equal(by.preguntas.top[0].text, 'vieja');
  assert.match(by.preguntas.top[0].meta, /POLIPLAST · hace 1 día/);
  assert.equal(by.reclamos.count, 1);
  assert.deepEqual(by['sin-stock'].top.map((row) => row.text), ['Guante', 'Balde']);
  assert.equal(by.catalogo.count, 1);
  assert.match(by.catalogo.top[0].meta, /gana OTRO · bajar .*50 \(5 %\)/);
  assert.equal(view.clean, false);
});

test('Sin permiso de reclamos no aparece ese bloque; sin nada pendiente queda «al día»', () => {
  const view = todayView({ claims: null });
  assert.deepEqual(view.blocks.map((block) => block.key), ['preguntas', 'sin-stock', 'catalogo']);
  assert.equal(view.clean, true);
});

test('Filtro por cuenta', () => {
  assert.equal(soldOutSelling([{ seller_id: 2, status: 'paused', available_quantity: 0, sold_quantity: 3 }], '1').length, 0);
});

test('priceGap y ago', () => {
  assert.equal(priceGap({ our_price: 100, price_to_win: 120 }), '');
  assert.equal(priceGap({}), '');
  assert.equal(ago('2026-12-10T11:30:00Z', now), 'hace menos de 1 h');
  assert.equal(ago('2026-12-10T09:00:00Z', now), 'hace 3 h');
});
