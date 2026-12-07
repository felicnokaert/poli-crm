// 7/12 (Felipe: «pregunta quién sos dos veces»): la persona elegida en la app pasa a Entregas (que tenía su propio «¿Quién sos?»).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('la app le pasa a Entregas la persona elegida y Entregas la guarda como operador', () => {
  const app = readFileSync('src/App.jsx', 'utf8');
  assert.match(app, /<EntregasNativa [^>]*persona=\{isExpedition && !expeditionWho\?\.preview \? expeditionWho\?\.who \|\| "" : ""\}/);
  const nativa = readFileSync('src/EntregasNativa.jsx', 'utf8');
  assert.match(nativa, /persona = ""/);
  assert.match(nativa, /if \(quien && quien !== operadorActual\(\)\) setOperador\(quien\);/);
});
