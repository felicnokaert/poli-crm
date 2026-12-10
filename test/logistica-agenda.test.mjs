import test from 'node:test';
import assert from 'node:assert/strict';
import { DIAS, DIAS_CORTO, agendaDe, alternar } from '../src/logistica/agendaConteo.mjs';

// 28/11 (Felipe): se trabaja de lunes a viernes; la agenda no tiene sábado.
test('Agenda de conteo: solo lunes a viernes', () => {
  assert.deepEqual(Object.keys(DIAS), ['1', '2', '3', '4', '5']);
  assert.deepEqual(Object.keys(DIAS_CORTO), ['1', '2', '3', '4', '5']);
  const a = agendaDe({ agenda: { 6: { personas: ['Neyen'], familias: ['x'] }, 1: { personas: ['Marcos'], familias: [] } } });
  assert.equal(a[6], undefined);
  assert.deepEqual(a[1].personas, ['Marcos']);
  assert.deepEqual(alternar(a, 1, 'personas', 'Marcos')[1].personas, []);
});

// 10/12 (Diego): familias por contador, para que Marcos y Braian no elijan las mismas el viernes.
test('Agenda de conteo: familias por persona sin repetir', async () => {
  const { alternarDePersona, agendaHoy } = await import('../src/logistica/agendaConteo.mjs');
  let a = agendaDe({ agenda: { 5: { personas: ['Marcos', 'Braian'], familias: ['comun'] } } });
  a = alternarDePersona(a, 5, 'Marcos', 'baldes');
  a = alternarDePersona(a, 5, 'Braian', 'pigmentos');
  a = alternarDePersona(a, 5, 'Braian', 'baldes'); // pasa de Marcos a Braian
  assert.deepEqual(a[5].porPersona, { Braian: ['pigmentos', 'baldes'] });
  a = alternarDePersona(a, 5, 'Marcos', 'cintas');
  const viernes = new Date('2026-12-11T15:00:00Z');
  const m = agendaHoy({ agenda: a }, 'Marcos', viernes);
  assert.equal(m.meToca, true);
  assert.deepEqual(m.familias, ['cintas']);
  assert.equal(m.asignadas.baldes, 'Braian');
  assert.deepEqual(agendaHoy({ agenda: a }, 'braian', viernes).familias, ['pigmentos', 'baldes']);
  // Sin asignación propia, ve las de todos ese día.
  const sinNada = agendaDe({ agenda: { 5: { personas: ['Marcos', 'Braian'], familias: ['comun'] } } });
  assert.deepEqual(agendaHoy({ agenda: sinNada }, 'Marcos', viernes).familias, ['comun']);
  // Si Braian deja de contar ese día, sus familias se liberan.
  assert.equal(alternar(a, 5, 'personas', 'Braian')[5].porPersona.Braian, undefined);
});
