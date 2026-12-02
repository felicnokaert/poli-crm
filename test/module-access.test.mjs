import test from 'node:test';
import assert from 'node:assert/strict';
import { MODULES, canSee, deniedSet, filterNav, firstAllowedView, accessChange } from '../src/module-access.mjs';

const member = 'ezequiel@grupopoliplast.com.ar';
const rows = [{ module: 'shopify', allowed: false }, { module: 'mercadolibre.dinero', allowed: false }, { module: 'tasks', allowed: true }];

test('sin excepciones todos ven todo', () => {
  assert.equal(canSee(member, deniedSet([]), 'shopify'), true);
  assert.equal(canSee(member, null, 'mercadolibre', 'dinero'), true);
});

test('módulo y submódulo quitados', () => {
  const denied = deniedSet(rows);
  assert.equal(canSee(member, denied, 'shopify'), false);
  assert.equal(canSee(member, denied, 'shopify', 'productos'), false);
  assert.equal(canSee(member, denied, 'mercadolibre'), true);
  assert.equal(canSee(member, denied, 'mercadolibre', 'dinero'), false);
  assert.equal(canSee(member, denied, 'mercadolibre', 'resumen'), true);
  assert.equal(canSee(member, denied, 'tasks'), true);
});

test('Perfil y Datos no se pueden quitar y el administrador ve todo', () => {
  const denied = deniedSet([{ module: 'profile', allowed: false }, { module: 'settings', allowed: false }, { module: 'shopify', allowed: false }]);
  assert.equal(canSee(member, denied, 'profile'), true);
  assert.equal(canSee(member, denied, 'settings'), true);
  assert.equal(canSee('felipe@grupopoliplast.com.ar', denied, 'shopify'), true);
});

test('el menú saca los grupos vacíos y la pantalla cae en otra permitida', () => {
  const groups = [['Canales', [['shopify', 'Shopify', null]]], ['Hoy', [['dashboard', 'Inicio', null], ['tasks', 'Tareas', null]]]];
  const denied = deniedSet([{ module: 'shopify', allowed: false }, { module: 'tasks', allowed: false }]);
  assert.deepEqual(filterNav(groups, member, denied).map(([name, items]) => [name, items.length]), [['Hoy', 1]]);
  assert.equal(firstAllowedView(member, denied, 'shopify'), 'dashboard');
  assert.equal(firstAllowedView(member, deniedSet([{ module: 'dashboard', allowed: false }]), 'dashboard'), 'tasks');
});

test('al volver a permitir se borra la excepción', () => {
  assert.deepEqual(accessChange('A@x.com', 'shopify', true), { op: 'delete', email: 'a@x.com', module: 'shopify' });
  assert.equal(accessChange('A@x.com', 'shopify', false).row.allowed, false);
});

test('Entregas es un módulo: todo el equipo lo ve y se puede quitar', () => {
  assert.ok(MODULES.some((m) => m.id === 'entregas'));
  assert.equal(canSee(member, deniedSet([]), 'entregas'), true);
  assert.equal(canSee(member, deniedSet([{ module: 'entregas', allowed: false }]), 'entregas'), false);
});

test('Por revisar e Historial en pausa para todos (30/11), también administradores', () => {
  const member = 'brenda@grupopoliplast.com.ar';
  assert.equal(canSee(member, null, 'inbox'), false);
  assert.equal(canSee(member, null, 'conversations'), false);
  assert.equal(canSee('felipe@grupopoliplast.com.ar', null, 'inbox'), false);
  assert.equal(canSee(member, null, 'sales'), true);
});

test('2/12: «Datos y conexiones» solo para Felipe entre los administradores; el resto del equipo sigue igual', () => {
  assert.equal(canSee('felipe@grupopoliplast.com.ar', deniedSet([]), 'settings'), true);
  assert.equal(canSee('yuliani@grupopoliplast.com.ar', deniedSet([]), 'settings'), false);
  assert.equal(canSee('yuliani@grupopoliplast.com.ar', deniedSet([]), 'profile'), true);
  assert.equal(canSee('yuliani@grupopoliplast.com.ar', deniedSet([]), 'team'), true);
  assert.equal(canSee(member, deniedSet([]), 'settings'), true);
});
