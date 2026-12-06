import test from 'node:test';
import assert from 'node:assert/strict';
import { BANK_COLORS, bancosDe, bankTone, filtrarCuentas } from '../src/bank-colors.mjs';
import { moveActive, topOptions, wantsOptions, MAX_OPTIONS } from '../src/combobox-nav.mjs';
import { RECIBOS_TABS, COBROS_GROUPS } from '../src/screen-tabs.mjs';
import { COBROS_TABS } from '../src/cobros-logic.mjs';

const unidades = [{ id: 'u1', codigo: 'POLIPLAST' }, { id: 'u2', codigo: 'COMARG' }];
const cuentas = [
  { id: 1, unidad_id: 'u2', banco: 'Banco Macro', moneda: 'ARS' },
  { id: 2, unidad_id: 'u1', banco: 'Galicia', moneda: 'USD' },
  { id: 3, unidad_id: 'u1', banco: 'ICBC', moneda: 'ARS' },
  { id: 4, unidad_id: 'u1', banco: 'Galicia', moneda: 'ARS', activa: false },
  { id: 5, unidad_id: 'u2', banco: 'Santander', moneda: 'ARS' },
];

test('colores por banco: Galicia naranja, ICBC rojo, Macro celeste y gris para el resto', () => {
  assert.equal(bankTone('Banco Galicia').key, 'galicia');
  assert.equal(bankTone('ICBC').key, 'icbc');
  assert.equal(bankTone('Banco Macro S.A.').key, 'macro');
  assert.equal(bankTone('Santander').key, 'otro');
  assert.equal(bankTone('').key, 'otro');
  assert.equal(new Set(BANK_COLORS.map((b) => b.key)).size, BANK_COLORS.length);
});

test('cuentas: filtrar por empresa y banco, ocultar inactivas y ordenar', () => {
  assert.deepEqual(filtrarCuentas(cuentas, unidades).map((c) => c.id), [1, 5, 2, 3]); // COMARG primero, inactiva afuera
  assert.deepEqual(filtrarCuentas(cuentas, unidades, { empresa: 'u1' }).map((c) => c.id), [2, 3]);
  assert.deepEqual(filtrarCuentas(cuentas, unidades, { banco: 'galicia', verInactivas: true }).map((c) => c.id), [4, 2]);
  assert.deepEqual(filtrarCuentas(cuentas, unidades, { orden: 'banco' }).map((c) => c.id), [1, 2, 3, 5]);
  assert.deepEqual(filtrarCuentas(cuentas, unidades, { orden: 'moneda' }).map((c) => c.moneda), ['ARS', 'ARS', 'ARS', 'USD']);
  assert.deepEqual(bancosDe(cuentas), ['Banco Macro', 'Galicia', 'ICBC', 'Santander']);
});

test('buscador con desplegable: 2 letras, máximo 10 y flechas que dan la vuelta', () => {
  const list = Array.from({ length: 30 }, (_, i) => i);
  assert.equal(wantsOptions('a'), false);
  assert.equal(wantsOptions(' ab '), true);
  assert.deepEqual(topOptions(list, 'a'), []);
  assert.equal(topOptions(list, 'ab').length, MAX_OPTIONS);
  assert.equal(moveActive(-1, 'ArrowDown', 3), 0);
  assert.equal(moveActive(2, 'ArrowDown', 3), 0);
  assert.equal(moveActive(0, 'ArrowUp', 3), 2);
  assert.equal(moveActive(-1, 'ArrowUp', 3), 2);
  assert.equal(moveActive(1, 'x', 3), 1);
  assert.equal(moveActive(0, 'ArrowDown', 0), -1);
});

test('Cobros: Cuentas ya no trae «Clientes» y Entrenamiento sigue siendo una pestaña (se filtra a administradores)', () => {
  assert.ok(!COBROS_TABS.some(([id]) => id === 'clientes'));
  assert.ok(!RECIBOS_TABS.some((t) => t.id === 'clientes'));
  assert.ok(!COBROS_GROUPS.some((g) => g.ids.includes('clientes')));
  assert.ok(COBROS_GROUPS.find((g) => g.key === 'cuentas').ids.includes('entrenamiento'));
});
