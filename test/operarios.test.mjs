// 02/12: un solo nombre por preparador (lista de operarios de Entregas), con alias.
import test from 'node:test';
import assert from 'node:assert/strict';
import { nombreOperario } from '../src/logistica/operarios.mjs';

test('los tres nombres de Juan son la misma persona; el resto según la lista', () => {
  for (const v of ['Juan M.', 'JUAN MANUEL', 'Juan', 'juan m', ' juanma ']) assert.equal(nombreOperario(v), 'Juan', v);
  assert.equal(nombreOperario('JERE'), 'Jeremías');
  assert.equal(nombreOperario('jeremias'), 'Jeremías');
  assert.equal(nombreOperario('FACU'), 'Facundo');
  assert.equal(nombreOperario('NEYEN'), 'Neyen');
  assert.equal(nombreOperario('Marcos P.'), 'Marcos');
});

test('lo que no se reconoce queda como estaba (sin borrar datos)', () => {
  assert.equal(nombreOperario('  Pedro   Gómez '), 'Pedro Gómez');
  assert.equal(nombreOperario(''), '');
  assert.equal(nombreOperario(null), '');
});
