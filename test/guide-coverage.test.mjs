// 05/12 (Felipe: «que vos, los agentes y los que lo usen sepan explicar qué hace cada cosa del sistema»).
// Falla si un módulo o una pestaña de la app no tiene su explicación en src/screen-help.mjs (la que abre el «?» de la
// barra de arriba, usa Poli y lee la mesa chica), o si un módulo no tiene su entrada larga en src/crm-guide.mjs.
// Cómo arreglarla: escribí la explicación (qué es, para qué sirve, cómo se usa, quién lo ve y de dónde salen los datos).
import "./setup-dom.mjs"; // arma el DOM (jsdom) también si se corre este archivo solo: node --test <archivo>
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadJsxModule } from './helpers/load-jsx.mjs';
import { PERMISSION_ONLY, SUBMODULES } from '../src/poliplast-app-plan.mjs';
import { PAUSED_MODULES } from '../src/module-access.mjs';
import { childKey } from '../src/team-access.mjs';
import { AUTOMATION_TABS, COBROS_DUENO_TABS, COMPRAS_TABS, CONTEO_TABS, ML_TABS, QUE_VE_EXTRA, QUOTER_TABS, RADAR_TABS, STOCK_TABS } from '../src/screen-tabs.mjs';
import { MOSTRADOR_VIEW } from '../src/mostrador-nav.mjs';
import { CRM_GUIDE, guideItems } from '../src/crm-guide.mjs';
import { SCREEN_HELP, screenHelp, systemGuideForArea, tabKeyFor } from '../src/screen-help.mjs';
import { MESA_AREA_IDS } from '../src/mesa-chica.mjs';

const { NAV_GROUPS } = await loadJsxModule('src/AppSidebar.jsx');

const MODULES = [...new Set([
  ...NAV_GROUPS.flatMap(([, items]) => items.map(([id]) => id)),
  ...QUE_VE_EXTRA.map(([, id]) => id),
  MOSTRADOR_VIEW,
])];

// Pestañas que no son permiso (siempre se ven) también necesitan explicación.
const notPermission = (tabs) => tabs.filter((tab) => !tab.que).map((tab) => tab.label);
const SCREEN_ONLY = {
  stock: notPermission(STOCK_TABS), compras: notPermission(COMPRAS_TABS), radar: notPermission(RADAR_TABS),
  conteo: notPermission(CONTEO_TABS), quoter: notPermission(QUOTER_TABS), mercadolibre: notPermission(ML_TABS), tasks: AUTOMATION_TABS.map((tab) => tab.label),
  recibos: COBROS_DUENO_TABS.map((tab) => tab.label), // 11/12: Entrenamiento y Diagnóstico, solo Felipe (no son permiso)
};
const tabsOf = (module) => [...new Set([
  ...(SUBMODULES[module] || []).filter((label) => !PERMISSION_ONLY.has(childKey(module, label))),
  ...(SCREEN_ONLY[module] || []),
])];

const filled = (value) => typeof value === 'string' && value.trim().length >= 4;

test('cada módulo del menú tiene su explicación completa', () => {
  const missing = MODULES.filter((id) => !SCREEN_HELP[id]);
  assert.deepEqual(missing, [], `Módulos sin explicación en src/screen-help.mjs: ${missing.join(', ')}`);
  for (const id of MODULES) {
    const entry = SCREEN_HELP[id];
    for (const field of ['name', 'que', 'para', 'quien', 'datos']) assert.ok(filled(entry[field]) || (field === 'name' && entry.name), `${id}: falta «${field}»`);
    const min = PAUSED_MODULES.includes(id) ? 1 : 2;
    assert.ok(Array.isArray(entry.como) && entry.como.length >= min && entry.como.length <= 4, `${id}: «como» tiene que tener de ${min} a 4 pasos`);
  }
});

test('cada pestaña de cada módulo tiene su explicación', () => {
  const missing = [];
  for (const module of MODULES) {
    for (const tab of tabsOf(module)) {
      const entry = SCREEN_HELP[module]?.tabs?.[tab];
      if (!entry) { missing.push(`${module} → ${tab}`); continue; }
      assert.ok(filled(entry.que) && filled(entry.para), `${module} → ${tab}: falta «que» o «para»`);
      assert.ok(Array.isArray(entry.como) && entry.como.length >= 1 && entry.como.length <= 4, `${module} → ${tab}: «como» de 1 a 4 pasos`);
    }
  }
  assert.deepEqual(missing, [], `Pestañas sin explicación en src/screen-help.mjs:\n${missing.join('\n')}`);
});

test('ninguna explicación de pestaña sobra (la pestaña existe)', () => {
  const extra = [];
  for (const [module, entry] of Object.entries(SCREEN_HELP)) {
    if (module === 'settings') continue; // secciones de Datos: no son permisos
    const real = new Set(tabsOf(module));
    for (const tab of Object.keys(entry.tabs || {})) if (!real.has(tab)) extra.push(`${module} → ${tab}`);
  }
  assert.deepEqual(extra, [], `Explicaciones de pestañas que ya no existen:\n${extra.join('\n')}`);
});

test('cada módulo tiene su entrada larga en crm-guide (la que usa Poli)', () => {
  const ids = new Set(CRM_GUIDE.map((entry) => entry.id));
  const missing = MODULES.filter((id) => !ids.has(SCREEN_HELP[id]?.guide));
  assert.deepEqual(missing, [], `Módulos sin entrada en src/crm-guide.mjs: ${missing.join(', ')}`);
});

test('crm-guide no habla de cosas que ya no existen', () => {
  const text = CRM_GUIDE.map((entry) => `${entry.where} ${entry.what} ${entry.how}`).join('\n');
  assert.doesNotMatch(text, /poli-recibos\.vercel\.app|PoliRecibos/i, 'Cobros ya no usa links a PoliRecibos');
  assert.doesNotMatch(text, /Menú → Aprender → Base técnica|Menú → Hoy →/, 'Base técnica es la pestaña Fichas técnicas de Academia');
  assert.doesNotMatch(text, /Gerencia → Ganancia/, 'Ganancia se fusionó con Canales');
  for (const id of ['revisar', 'historial']) assert.match(CRM_GUIDE.find((entry) => entry.id === id).where, /pausa/i);
});

test('el «?» reconoce la pestaña por el texto del botón', () => {
  assert.equal(tabKeyFor('sales', 'Mis ventas'), 'Mis ventas');
  assert.equal(tabKeyFor('etiquetas', 'Pendientes 12'), 'Pendientes');
  assert.equal(tabKeyFor('mercadolibre', 'Preguntas'), 'Preguntas (responder)');
  assert.equal(tabKeyFor('stock', 'FULL'), 'FULL');
  assert.equal(tabKeyFor('radar', 'Venta directa'), 'Canal venta directa');
  assert.equal(tabKeyFor('sales', 'Algo que no existe'), null);
  const help = screenHelp('mejoras', 'Mejoras');
  assert.equal(help.module, 'productos');
  assert.ok(help.tab.quien && help.tab.datos, 'la pestaña hereda quién y datos');
});

test('Poli encuentra las pestañas y la mesa chica tiene la guía de su área', () => {
  const items = guideItems();
  assert.ok(items.some((item) => item.title === 'Etiquetas → Cortes'));
  for (const area of MESA_AREA_IDS) assert.ok(systemGuideForArea(area).length > 40, `${area} sin guía del sistema`);
  assert.ok(systemGuideForArea('ventas').length <= 1800);
});

test('el «?» abre la explicación con la pestaña abierta, Poli y Escape', async () => {
  const React = (await import('react')).default;
  const { render, fireEvent, cleanup } = await import('@testing-library/react');
  const { ScreenHelp, currentTabKey } = await loadJsxModule('src/ScreenHelp.jsx');
  const main = document.createElement('main');
  main.id = 'contenido';
  main.innerHTML = '<div role="tablist"><button role="tab" aria-selected="false">Escanear</button><button role="tab" aria-selected="true">Pendientes 4</button></div>';
  document.body.appendChild(main);
  assert.equal(currentTabKey('etiquetas'), 'Pendientes');
  main.remove();
  let closed = 0;
  let asked = null;
  const listen = (event) => { asked = event.detail.question; };
  window.addEventListener('poliplast:open-assistant', listen);
  const view = render(React.createElement(ScreenHelp, { view: 'etiquetas', tabKey: 'Pendientes', onClose: () => { closed += 1; } }));
  const dialog = view.container.querySelector('[role="dialog"]');
  assert.ok(dialog && dialog.getAttribute('aria-modal') === 'true');
  assert.match(dialog.textContent, /Esta pestaña: Pendientes/);
  assert.match(dialog.textContent, /De dónde salen los datos/);
  assert.equal(view.container.querySelector('a.secondary').getAttribute('href'), '/guia/#etiquetas');
  fireEvent.click(view.container.querySelector('.screen-help-actions button'));
  assert.match(asked, /Etiquetas → Pendientes/);
  assert.equal(closed, 1);
  fireEvent.keyDown(document, { key: 'Escape' });
  assert.ok(closed >= 2, 'Escape cierra');
  window.removeEventListener('poliplast:open-assistant', listen);
  cleanup();
});

test('la mesa chica recibe la guía solo cuando le preguntan algo (o es Sistemas)', async () => {
  const { systemGuideFor } = await import('../lib/mesa-chica.mjs');
  const { areaMessages } = await import('../src/mesa-chica.mjs');
  assert.equal(systemGuideFor('ventas', []), '');
  assert.ok(systemGuideFor('ventas', [{ id: 1 }]).includes('Ventas'));
  assert.ok(systemGuideFor('sistemas', []).length > 100);
  const [message] = areaMessages({ area: 'ventas', board: 'x', system: systemGuideFor('ventas', [{ id: 1 }]) });
  assert.match(message.content, /CÓMO FUNCIONA LA APP EN TU ÁREA/);
  const [plain] = areaMessages({ area: 'ventas', board: 'x' });
  assert.doesNotMatch(plain.content, /CÓMO FUNCIONA LA APP/);
});
