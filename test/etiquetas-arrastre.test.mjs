// 7/12 (Felipe): lo que quedó sin escanear en un corte cerrado se suma al corte siguiente que sigue abierto.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { arrastrar, cortesPorLlegada } from '../src/logistica/tableroCortes.mjs';

const card = (hora, estado, envios, pendientes, unidades = envios, unidadesPend = pendientes) => ({ hora, estado, envios, unidades, escaneadas: envios - pendientes, pendientes, unidadesPend });

test('caso de la captura: 08:00 cerrado con 13 faltantes → pasan a las 10:00 (en preparación)', () => {
  const cards = [card(8, 'cerrado', 67, 13, 96, 20), card(10, 'preparacion', 1, 1), card(12, 'pendiente', 1, 1)];
  arrastrar(cards);
  assert.deepEqual([cards[0].envios, cards[0].pendientes, cards[0].pasaron, cards[0].pasaronA], [54, 0, 13, 10]);
  assert.deepEqual([cards[1].envios, cards[1].pendientes, cards[1].arrastradas, cards[1].arrastradasDe, cards[1].unidades], [14, 14, 13, [8], 21]);
  assert.equal(cards[2].arrastradas, undefined, 'solo va al primer corte abierto');
  const total = (k) => cards.reduce((s, c) => s + c[k], 0);
  assert.equal(total('envios'), 69, 'el total del día no cambia');
  assert.equal(total('pendientes'), 15);
});

test('dos cortes cerrados con faltantes se juntan en el abierto; sin corte abierto se quedan donde están', () => {
  const cards = [card(8, 'cerrado', 10, 2), card(10, 'cerrado', 5, 1), card(12, 'preparacion', 3, 3)];
  arrastrar(cards);
  assert.deepEqual([cards[2].arrastradas, cards[2].arrastradasDe, cards[2].pendientes], [3, [8, 10], 6]);
  const cerrados = [card(8, 'cerrado', 10, 2), card(10, 'cerrado', 5, 1)];
  arrastrar(cerrados);
  assert.deepEqual(cerrados.map((c) => c.pendientes), [2, 1]);
  assert.equal(cerrados[0].pasaron, undefined);
});

test('sin la lista de pendientes no se mueve nada', () => {
  const cards = [card(8, 'cerrado', 10, 2), card(10, 'preparacion', 1, 1)];
  arrastrar(cards, false);
  assert.equal(cards[0].pendientes, 2);
});

test('de punta a punta: una etiqueta de las 7 sin escanear a las 10:30 aparece en el corte de las 10', () => {
  const ahora = new Date('2026-12-07T13:30:00Z'); // lunes 10:30 en Argentina
  const pend = [{ envio: '1', date_created: '2026-12-07T07:00:00-03:00', lines: [{ qty: 2 }] }];
  const r = cortesPorLlegada([], [8, 10, 12], ahora, pend, new Map(), { colecta: 13, flex: 14 }, { feriados: [] });
  const ocho = r.tarjetas.find((t) => t.hora === 8);
  const diez = r.tarjetas.find((t) => t.hora === 10);
  assert.equal(ocho.estado, 'cerrado');
  assert.equal(ocho.pasaron, 1);
  assert.equal(diez.arrastradas, 1);
  assert.equal(diez.unidades, 2);
  assert.equal(r.total.pendientes, 1);
});
