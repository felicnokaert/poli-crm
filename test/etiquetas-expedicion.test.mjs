import test from 'node:test';
import assert from 'node:assert/strict';
import { etiquetasTabs } from '../src/logistica/etiquetas-tabs.mjs';

test('Etiquetas (01/12, corrección): Expedición SÍ ve «Pendientes»; «Qué falta preparar» solo administradores y depósito', () => {
  assert.ok(etiquetasTabs({ role: 'expedicion' }).includes('pendientes'));
  assert.ok(etiquetasTabs({ role: 'expedicion' }).includes('escanear'));
  assert.ok(!etiquetasTabs({ role: 'expedicion' }).includes('preparar'));
  assert.ok(!etiquetasTabs({ role: 'expedicion', overrides: { etiquetas: true } }).includes('preparar'), 'aunque tenga el permiso tildado');
  assert.ok(etiquetasTabs({ role: 'admin' }).includes('preparar'));
  assert.ok(etiquetasTabs(null).includes('preparar'), 'sin perfil (cuentas de antes) como siempre');
  assert.deepEqual(etiquetasTabs({ role: 'admin' }).slice(0, 3), ['escanear', 'pendientes', 'preparar']);
});
