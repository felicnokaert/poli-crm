import test from 'node:test';
import assert from 'node:assert/strict';
import { welcomeIntro, welcomeSteps } from '../src/welcome-steps.mjs';
import { roleAllows } from '../src/poliplast-app-plan.mjs';

test('2/12: la bienvenida sale de los módulos de cada persona', () => {
  const exp = (m) => roleAllows('expedicion', m);
  assert.deepEqual(welcomeSteps(exp).map((s) => s.go), ['etiquetas', 'entregas', 'conteo']);
  assert.match(welcomeIntro(exp), /depósito/);
  const com = (m) => roleAllows('comercial', m);
  assert.deepEqual(welcomeSteps(com).map((s) => s.go), ['clients', 'tasks', 'profile']);
  assert.match(welcomeIntro(com), /personal/);
  assert.equal(welcomeSteps(() => false).length, 0);
});
