// 06/12 (Felipe: «la lista de "Qué ve" no coincide con el menú: Mostrador no aparece y figuran cosas que ya no existen»).
// Esta prueba falla si el árbol de «Qué ve» (Equipo y cuentas y Perfiles) y el menú real se desfasan otra vez:
// - una pantalla del menú (o una pestaña de sección: Mapa, Contar, Tambores…) sin casilla, o una casilla sin pantalla;
// - otro nombre u otro orden que el menú;
// - una pestaña con otro nombre que el que se ve en pantalla.
// Cómo arreglarla: la pantalla nueva va en NAV_GROUPS (src/AppSidebar.jsx) o en QUE_VE_EXTRA (src/screen-tabs.mjs) con su
// lugar; las pestañas, en src/screen-tabs.mjs con el mismo rótulo (si cambia el rótulo de una que ya existía, poné `key`
// con la clave vieja para no perder lo tildado).
import "./setup-dom.mjs"; // arma el DOM (jsdom) también si se corre este archivo solo: node --test <archivo>
import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { render, cleanup } from '@testing-library/react';
import { loadJsxModule } from './helpers/load-jsx.mjs';
import { ADMIN_ONLY, PAUSED_MODULES } from '../src/module-access.mjs';
import { SUBMODULES } from '../src/poliplast-app-plan.mjs';
import { accessAllows, changesCount, childKey, isKnownKey, moduleTree, personMark, toggleAccess } from '../src/team-access.mjs';
import { MODULE_TABS, PERMISSION_TABS, QUE_VE_EXTRA, STOCK_TABS } from '../src/screen-tabs.mjs';
import { withMostrador } from '../src/mostrador-nav.mjs';
import { withRrhh } from '../src/rrhh-nav.mjs';

const { NAV_GROUPS, SECTION_TABS, MENU_PARENT, MOSTRADOR_ITEM, RRHH_ITEM } = await loadJsxModule('src/AppSidebar.jsx');

const hidden = (id) => id === 'profile' || ADMIN_ONLY.includes(id) || PAUSED_MODULES.includes(id);
// El menú tal como lo ve alguien que ve todo: NAV_GROUPS + Mostrador y RRHH (se suman aparte) + las pantallas que son
// pestaña de otra (Mapa en Clientes; Contar, Dosificar, Tambores, Expresos en Stock; Depósito 3D en la Hoja de Stock).
function realMenu() {
  const menu = withMostrador(withRrhh(NAV_GROUPS, true, RRHH_ITEM), true, MOSTRADOR_ITEM).map(([group, items]) => [group, items.map(([id, label]) => [id, label])]);
  const screens = new Map(menu.flatMap(([group, items]) => items.map(([id, label]) => [id, { group, label }])));
  const sectionScreens = Object.entries(SECTION_TABS).flatMap(([parent, tabs]) => tabs.map(([id]) => [id, parent]));
  for (const [id, parent] of sectionScreens) if (!screens.has(id)) screens.set(id, { group: screens.get(parent).group, label: null });
  for (const tab of STOCK_TABS.filter((item) => item.que === null && item.id !== 'hoja')) if (!screens.has(tab.id)) screens.set(tab.id, { group: screens.get('stock').group, label: null });
  return { menu, screens };
}

test('Qué ve = menú: cada pantalla tiene su casilla en su familia y no hay casillas sin pantalla', () => {
  const { screens } = realMenu();
  const tree = moduleTree(NAV_GROUPS);
  const inTree = new Map(tree.flatMap(([group, items]) => items.map((item) => [item.id, { group, label: item.label }])));
  const missing = [...screens].filter(([id]) => !hidden(id) && !inTree.has(id)).map(([id]) => id);
  assert.deepEqual(missing, [], `Pantallas del menú sin casilla en «Qué ve»: ${missing.join(', ')} (sumalas a QUE_VE_EXTRA en src/screen-tabs.mjs)`);
  const ghosts = [...inTree.keys()].filter((id) => !screens.has(id));
  assert.deepEqual(ghosts, [], `Casillas de «Qué ve» sin pantalla en el menú: ${ghosts.join(', ')}`);
  for (const [id, where] of inTree) {
    assert.equal(where.group, screens.get(id).group, `${id}: en «Qué ve» está en ${where.group} y en el menú en ${screens.get(id).group}`);
    if (screens.get(id).label) assert.equal(where.label, screens.get(id).label, `${id}: mismo nombre que en el menú`);
  }
  // Las extras dicen dónde van (y ese lugar existe).
  for (const [group, id, , after] of QUE_VE_EXTRA) {
    assert.ok(tree.some(([name]) => name === group), `${id}: la familia ${group} no existe en el menú`);
    if (after) assert.ok(screens.has(after), `${id}: va después de ${after}, que no existe`);
  }
});

test('Qué ve = menú: mismo orden (las pestañas de Stock van detrás de Stock; Mostrador detrás de Ventas)', () => {
  const { menu } = realMenu();
  const tree = moduleTree(NAV_GROUPS);
  for (const [group, items] of tree) {
    const order = (menu.find(([name]) => name === group)?.[1] || []).map(([id]) => id).filter((id) => !hidden(id));
    const treeMenuIds = items.map((item) => item.id).filter((id) => order.includes(id));
    assert.deepEqual(treeMenuIds, order, `${group}: el orden de «Qué ve» no es el del menú`);
  }
  const ids = (group) => tree.find(([name]) => name === group)[1].map((item) => item.id);
  const vender = ids('Vender');
  assert.equal(vender[vender.indexOf('sales') + 1], 'mostrador');
  const deposito = ids('Depósito');
  const stockFamily = deposito.slice(deposito.indexOf('stock'), deposito.indexOf('stock') + 6);
  assert.deepEqual(stockFamily, ['stock', 'conteo', 'dosificado', 'tambores', 'expresos', 'deposito3d']);
  assert.ok(Object.keys(MENU_PARENT).every((id) => tree.some(([, items]) => items.some((item) => item.id === id))), 'las pestañas de sección figuran');
});

test('Qué ve: cada pestaña se llama igual que en la pantalla', () => {
  // Excepciones con motivo: el RADAR dice «Canal …» (para no confundir con los módulos Mercado Libre y Shopify) y la
  // Rutina es «Cierre del día» para el resto (mismo permiso). Un detalle entre paréntesis también vale («Preguntas (responder)»).
  const ALIAS = { radar: /^Canal /, tasks: /^Rutina \/ Cierre del día$/ };
  const wrong = [];
  for (const [module, tabs] of Object.entries(MODULE_TABS)) {
    for (const tab of tabs.filter((item) => item.que)) {
      const same = tab.que === tab.label || tab.que.startsWith(`${tab.label} (`) || ALIAS[module]?.test(tab.que);
      if (!same) wrong.push(`${module}: en pantalla «${tab.label}», en «Qué ve» «${tab.que}»`);
    }
    assert.deepEqual(SUBMODULES[module].filter((label) => !(PERMISSION_TABS[module] || []).includes(label)), tabs.filter((tab) => tab.que).map((tab) => tab.que), module);
  }
  assert.deepEqual(wrong, [], wrong.join('\n'));
});

test('Qué ve: los rótulos nuevos conservan la clave guardada (no se pierde lo tildado)', () => {
  const keys = {
    'sales|Objetivos': 'sales.ajustes-de-ventas', 'map|Ventas (sin aplicadores)': 'map.ventas',
    'stock|Conciliar / Revisar': 'stock.ajustar-revisar', 'stock|FULL': 'stock.full', 'compras|Comparar': 'compras.comparar-proveedores',
    'compras|Buscar nuevos': 'compras.buscar-proveedores-nuevos', 'produccion|Políticas y ajustes': 'produccion.politicas',
    'compras|Subir comprobante de compra (IA)': 'compras.leer-documento-del-proveedor-ia', 'mercadolibre|Publicidad': 'mercadolibre.dinero',
  };
  for (const [pair, key] of Object.entries(keys)) {
    const [module, label] = pair.split('|');
    assert.equal(childKey(module, label), key, pair);
    assert.ok(SUBMODULES[module].includes(label), `${pair} figura en «Qué ve»`);
  }
  const david = { role: 'gerencia', overrides: { 'sales.ajustes-de-ventas': false, 'stock.ajustar-revisar': false } };
  assert.equal(accessAllows(david, 'sales', 'Objetivos'), false, 'lo quitado con el rótulo viejo sigue quitado');
  assert.equal(accessAllows(david, 'stock', 'Conciliar / Revisar'), false);
  assert.ok(!SUBMODULES.compras.includes('Comparar con la factura (IA)'), '#589 sacó «Comparar con la factura»');
  assert.ok(!SUBMODULES.compras.includes('Leer documento del proveedor (IA)'));
});

test('Qué ve: un permiso viejo guardado de algo que ya no existe no se muestra ni se cuenta', () => {
  const person = { email: 'x@grupopoliplast.com.ar', role: 'comercial', overrides: { 'compras.comparar-con-la-factura-ia': false, 'shopify.mejorar': false, 'shopify.productos': false, techdocs: false, 'sales.ventas': false, 'clients.personas-de-contacto': false, 'sales.deudores': false } };
  assert.equal(changesCount(person), 1, 'solo cuenta sales.deudores (06/12: «Cargadas a mano» y «Personas de contacto» ya no son pestañas)');
  assert.equal(isKnownKey('sales.mostrador'), true);
  assert.equal(isKnownKey('rrhh.fichero'), true);
  assert.equal(isKnownKey('fichero'), true, 'tilde viejo del Fichero (hasta la migración)');
  assert.equal(isKnownKey('clients.diferencias-con-contabilium'), true, '06/12: Directorio e importar se sacó; queda «Diferencias con Contabilium»');
});

test('Mostrador: en «Qué ve» por persona (clave sales.mostrador, la que mira la base); de fábrica Ezequiel y los administradores', () => {
  const ezequiel = { email: 'ezequiel@grupopoliplast.com.ar', role: 'comercial', overrides: {} };
  const brenda = { email: 'brenda@grupopoliplast.com.ar', role: 'comercial', overrides: {} };
  assert.equal(accessAllows(ezequiel, 'mostrador'), true);
  assert.equal(accessAllows(brenda, 'mostrador'), false);
  assert.equal(accessAllows({ role: 'admin', overrides: {} }, 'mostrador'), true);
  assert.equal(accessAllows({ role: 'gerencia', overrides: {} }, 'mostrador'), false, 'ningún perfil lo trae de fábrica');
  const conTilde = toggleAccess(brenda, 'mostrador');
  assert.deepEqual(conTilde.overrides, { 'sales.mostrador': true });
  assert.equal(accessAllows(conTilde, 'mostrador'), true);
  assert.equal(personMark(conTilde, 'mostrador'), 'sumado');
  assert.deepEqual(toggleAccess(conTilde, 'mostrador').overrides, {}, 'volver a lo de fábrica borra la fila');
  const sinMostrador = toggleAccess(ezequiel, 'mostrador');
  assert.deepEqual(sinMostrador.overrides, { 'sales.mostrador': false });
  assert.equal(accessAllows(sinMostrador, 'mostrador'), false);
  const item = moduleTree(NAV_GROUPS).flatMap(([, items]) => items).find((entry) => entry.id === 'mostrador');
  assert.ok(item?.personOnly, 'Mostrador se da por persona');
});

test('Mostrador en el árbol: tildable por persona, sin casilla activa en un perfil', async () => {
  const { AccessTree } = await loadJsxModule('src/AccessTree.jsx');
  let next = null;
  const person = { email: 'brenda@grupopoliplast.com.ar', role: 'comercial', overrides: {} };
  const view = render(React.createElement(AccessTree, { person, groups: NAV_GROUPS, onChange: (value) => { next = value; } }));
  const box = [...view.container.querySelectorAll('label')].find((label) => label.textContent.trim() === 'Mostrador')?.querySelector('input');
  assert.ok(box && !box.disabled && !box.checked);
  box.click();
  assert.deepEqual(next.overrides, { 'sales.mostrador': true });
  cleanup();
  const profile = render(React.createElement(AccessTree, { groups: NAV_GROUPS, allows: () => true, onToggle: () => {}, mark: () => '' }));
  const profileBox = [...profile.container.querySelectorAll('label')].find((label) => label.textContent.trim() === 'Mostrador')?.querySelector('input');
  assert.ok(profileBox?.disabled, 'en un perfil no se tilda (la base mira el tilde de cada persona)');
  cleanup();
});
