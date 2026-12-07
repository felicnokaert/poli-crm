// 06/12 (Felipe): «Mi menú» (ocultar para uno mismo) y «el administrador ve absolutamente todo».
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { applyMenuHidden, hiddenSet, menuChoices, normalizeMenuHidden, showAll, toggleHidden } from '../src/menu-hidden.mjs';
import { mergeWorkspaceState } from '../src/workspace.mjs';
import { accessAllows } from '../src/team-access.mjs';

test('ocultar y volver a mostrar; Inicio y Perfil nunca se ocultan; «Mostrar todo» vacía', () => {
  let value = toggleHidden(undefined, 'stock', '2026-12-06T10:00:00Z');
  value = toggleHidden(value, 'mercadolibre.mercado', '2026-12-06T10:01:00Z');
  assert.deepEqual(value.ids, ['stock', 'mercadolibre.mercado']);
  assert.equal(value.updatedAt, '2026-12-06T10:01:00Z');
  assert.deepEqual(toggleHidden(value, 'dashboard').ids, value.ids);
  assert.deepEqual(toggleHidden(value, 'profile').ids, value.ids);
  assert.deepEqual(toggleHidden(value, 'stock').ids, ['mercadolibre.mercado']);
  assert.deepEqual(showAll().ids, []);
  assert.deepEqual(normalizeMenuHidden({ ids: ['dashboard', 'x y', 'quoter.precios-y-condiciones', 'tasks'] }).ids, ['tasks'], 'ni Inicio, ni basura, ni permisos');
});

test('el menú saca lo oculto y los grupos vacíos', () => {
  const groups = [['Inicio', [['dashboard', 'Inicio']]], ['Depósito', [['stock', 'Stock'], ['entregas', 'Entregas']]], ['Aprender', [['academy', 'Academia']]]];
  const out = applyMenuHidden(groups, { ids: ['stock', 'academy', 'dashboard'] });
  assert.deepEqual(out.map(([name, items]) => [name, items.map(([id]) => id)]), [['Inicio', ['dashboard']], ['Depósito', ['entregas']]]);
  assert.equal(applyMenuHidden(groups, null), groups);
});

test('una pestaña oculta deja de verse, pero nunca un permiso (precios) ni a otra persona', () => {
  const mine = { role: 'admin', owner: true, menuHidden: hiddenSet({ ids: ['mercadolibre.mercado', 'quoter.precios-y-condiciones'] }) };
  assert.equal(accessAllows(mine, 'mercadolibre', 'Mercado'), false);
  assert.equal(accessAllows(mine, 'mercadolibre'), true, 'el módulo sigue (se saca del menú aparte)');
  assert.equal(accessAllows(mine, 'quoter', 'Precios y condiciones'), true, 'un permiso no se oculta así');
  assert.equal(accessAllows({ role: 'admin', owner: true }, 'mercadolibre', 'Mercado'), true, 'sin su lista, se ve');
});

test('el administrador ve Contar, Dosificar y Tambores y máquinas', () => {
  for (const id of ['conteo', 'dosificado', 'tambores', 'expresos', 'gerencia', 'produccion']) assert.equal(accessAllows({ role: 'admin', owner: true }, id), true, id);
  const app = readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8');
  assert.match(app, /id === "tambores" && previewAccess\.role !== "admin"/);
});

test('se guarda en el espacio de trabajo: gana el cambio más reciente (compu y celular)', () => {
  const older = { ids: ['stock'], updatedAt: '2026-12-06T10:00:00Z' };
  const newer = { ids: [], updatedAt: '2026-12-06T11:00:00Z' };
  assert.deepEqual(mergeWorkspaceState({ menuHidden: older }, { menuHidden: newer }).menuHidden, newer);
  assert.deepEqual(mergeWorkspaceState({ menuHidden: newer }, { menuHidden: older }).menuHidden, newer);
  assert.deepEqual(mergeWorkspaceState({}, { menuHidden: older }).menuHidden, older);
});

test('qué se puede personalizar: solo lo permitido; Contar y Dosificar van dentro de Stock', () => {
  const groups = [['Inicio', [['dashboard', 'Inicio']]], ['Depósito', [['entregas', 'Entregas'], ['stock', 'Stock'], ['conteo', 'Conteo'], ['dosificado', 'Dosificado']]], ['Aprender', [['academy', 'Academia']]]];
  const choices = menuChoices(groups, {
    allowsView: (id) => id !== 'academy',
    extra: [['stock', 'conteo', 'Contar'], ['stock', 'dosificado', 'Dosificar']],
  });
  assert.deepEqual(choices.map(([name]) => name), ['Depósito']);
  const items = choices[0][1];
  assert.deepEqual(items.map((item) => item.id), ['entregas', 'stock']);
  const stock = items.find((item) => item.id === 'stock');
  assert.deepEqual(stock.tabs.slice(0, 2).map((tab) => tab.key), ['conteo', 'dosificado']);
  assert.ok(items.find((item) => item.id === 'entregas').tabs.some((tab) => tab.key.startsWith('entregas.')));
});

test('la cuenta compartida de expedición no personaliza el menú (lo que oculta uno se le ocultaría a todos)', () => {
  const app = readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8');
  assert.match(app, /const canCustomizeMenu = ownView && !isExpeditionAccount;/);
});
