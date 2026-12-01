import test from 'node:test';
import assert from 'node:assert/strict';

import { etiquetasTabs } from '../src/logistica/etiquetas-tabs.mjs';

test('Etiquetas (01/12): «Pendientes» no lo ve Expedición; administradores y depósito sí', () => {
  assert.ok(!etiquetasTabs({ role: 'expedicion' }).includes('pendientes'));
  assert.ok(etiquetasTabs({ role: 'expedicion' }).includes('escanear'), 'Expedición sigue escaneando');
  assert.ok(etiquetasTabs({ role: 'admin' }).includes('pendientes'));
  assert.ok(etiquetasTabs(null).includes('pendientes'), 'sin perfil (cuentas de antes) como siempre');
  assert.ok(!etiquetasTabs({ role: 'expedicion', overrides: { etiquetas: true } }).includes('pendientes'), 'aunque tenga el permiso tildado');
});
