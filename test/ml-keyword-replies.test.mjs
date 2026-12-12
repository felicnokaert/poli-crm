import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanRules, matchRule } from '../src/ml-keyword-replies.mjs';

test('limpia reglas vacías y normaliza palabras', () => {
  const r = cleanRules([{ palabras: 'Factura, A', respuesta: 'Sí, hacemos factura A.' }, { palabras: '', respuesta: 'x' }, { palabras: 'envío', respuesta: '' }]);
  assert.equal(r.length, 1);
  assert.deepEqual(r[0].palabras, ['factura', 'a']);
});

test('coincide solo con todas las palabras, sin acentos, y gana la más específica', () => {
  const rules = [{ id: '1', palabras: 'factura', respuesta: 'Sí.' }, { id: '2', palabras: 'factura, a', respuesta: 'Sí, A.' }, { id: '3', palabras: 'envio', respuesta: 'Mirá tu CP.', activa: false }];
  assert.equal(matchRule('¿Hacen Factura A?', rules).id, '2');
  assert.equal(matchRule('¿Hacen factura?', rules).id, '1');
  assert.equal(matchRule('¿Cuánto sale el envío?', rules), null);
  assert.equal(matchRule('facturan?', [{ palabras: 'factura', respuesta: 'Sí.' }]).respuesta, 'Sí.');
});
