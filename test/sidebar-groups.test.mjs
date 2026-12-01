import test from 'node:test';
import assert from 'node:assert/strict';
import { loadJsxModule } from './helpers/load-jsx.mjs';

const { NAV_GROUPS, SOLO_GROUPS } = await loadJsxModule('src/AppSidebar.jsx');
const ids = (name) => NAV_GROUPS.find(([group]) => group === name)[1].map(([id]) => id);

test('Inicio va suelto: grupo propio, primero y con un solo ítem', () => {
  assert.equal(NAV_GROUPS[0][0], 'Inicio');
  assert.deepEqual(ids('Inicio'), ['dashboard']);
  assert.ok(SOLO_GROUPS.includes('Inicio'));
});

test('Por revisar e Historial están en Ventas', () => {
  assert.ok(ids('Ventas').includes('inbox'));
  assert.ok(ids('Ventas').includes('conversations'));
});

test('barra de abajo del celular: Inicio + hasta 3 de Acceso rápido, completa con las de siempre', async () => {
  const { loadJsxModule } = await import('./helpers/load-jsx.mjs');
  const { tabbarIds, shortLabel } = await loadJsxModule('src/AppSidebar.jsx');
  const allowed = ['dashboard', 'tasks', 'sales', 'clients', 'stock', 'entregas', 'compras'];
  assert.deepEqual(tabbarIds([], allowed), ['dashboard', 'tasks', 'sales', 'clients']);
  assert.deepEqual(tabbarIds(['entregas', 'stock'], allowed), ['dashboard', 'entregas', 'stock', 'tasks']);
  assert.deepEqual(tabbarIds(['entregas', 'stock', 'compras', 'tasks'], allowed), ['dashboard', 'entregas', 'stock', 'compras']);
  assert.deepEqual(tabbarIds(['noexiste', 'dashboard', 'stock'], allowed), ['dashboard', 'stock', 'tasks', 'sales']);
  assert.equal(shortLabel('Clientes y contactos'), 'Clientes');
  assert.equal(shortLabel('Entregas'), 'Entregas');
});
