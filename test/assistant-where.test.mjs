// 06/12 (Felipe: «pulí el asistente»): Poli como asistente interno. Cuando no tiene el dato en vivo, manda a la pantalla
// exacta. Esta prueba controla que cada camino exista en el menú de verdad (AppSidebar + RRHH y Mostrador, que se suman
// según el permiso) y que la pestaña exista en src/screen-help.mjs; y que las entradas de src/crm-guide.mjs que dicen
// «Menú → …» nombren grupos y pantallas que existen.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadJsxModule } from './helpers/load-jsx.mjs';
import { WHERE_TOPICS, whereFor, whereParts } from '../src/assistant-where.mjs';
import { SCREEN_HELP, tabKeyFor } from '../src/screen-help.mjs';
import { CRM_GUIDE } from '../src/crm-guide.mjs';
import { RRHH_GROUP } from '../src/rrhh-nav.mjs';
import { MOSTRADOR_GROUP } from '../src/mostrador-nav.mjs';

const { NAV_GROUPS, MENU_PARENT, SECTION_TABS } = await loadJsxModule('src/AppSidebar.jsx');

// Grupo → [ [id, nombre] ] con RRHH y Mostrador, que entran al menú solo a quien los ve.
const MENU = new Map(NAV_GROUPS.map(([group, items]) => [group, items.map(([id, name]) => [id, name])]));
MENU.get(RRHH_GROUP).push(['rrhh', 'RRHH']);
MENU.get(MOSTRADOR_GROUP).push(['mostrador', 'Mostrador']);

function screenOf(group, name) {
  return (MENU.get(group) || []).find(([, label]) => label === name)?.[0] || null;
}

// Pestañas que se ven arriba de una pantalla (las de screen-help y las de sección, como Stock → Contar).
function tabExists(module, tab) {
  if (SCREEN_HELP[module]?.tabs?.[tab] || tabKeyFor(module, tab)) return true;
  return (SECTION_TABS[module] || []).some(([, label]) => label === tab);
}

test('cada «dónde está» de Poli apunta a una pantalla y pestaña que existen', () => {
  for (const topic of WHERE_TOPICS) {
    const match = topic.path.match(/^Menú → ([^→]+) → ([^→]+?)(?: → pestaña (.+))?$/);
    assert.ok(match, `${topic.id}: el camino tiene que ser «Menú → Grupo → Pantalla[ → pestaña X]» (${topic.path})`);
    const [, group, name, tab] = match;
    const module = screenOf(group.trim(), name.trim());
    assert.ok(module, `${topic.id}: «${group} → ${name}» no está en el menú`);
    if (tab) assert.ok(tabExists(module, tab.trim()), `${topic.id}: la pestaña «${tab}» no existe en ${name}`);
    assert.ok(topic.what && topic.label, `${topic.id}: falta qué se ve`);
  }
});

test('las entradas de la guía que dicen «Menú → …» nombran grupos y pantallas del menú actual', () => {
  const hidden = new Set(Object.keys(MENU_PARENT));
  for (const entry of CRM_GUIDE) {
    const match = String(entry.where).match(/^Menú → ([^→(]+?) → ([^→(]+?)(?: →|\s*\(|$)/);
    if (!match) continue;
    const module = screenOf(match[1].trim(), match[2].trim());
    assert.ok(module && !hidden.has(module), `crm-guide «${entry.id}»: «${match[1]} → ${match[2]}» no está en el menú`);
  }
});

test('Poli sabe a qué pantalla mandar cuando no tiene el dato en vivo', () => {
  const cases = [
    ['cuánto vendí este mes', 'mis-ventas'],
    ['cuánta comisión llevo este mes', 'comision'],
    ['quién vende más', 'vendedores'],
    ['cómo viene el objetivo del mes', 'objetivo'],
    ['qué presupuestos tengo abiertos', 'embudo'],
    ['cuánto nos deben', 'deudores'],
    ['dónde veo los saldos de los clientes', 'saldos'],
    ['cheques que vencen esta semana', 'cheques'],
    ['cobros por revisar', 'cobros-revisar'],
    ['dónde cargo un comprobante de pago de un cliente', 'cobros-revisar'],
    ['cuánta plata tenemos disponible', 'cajas'],
    ['qué tenemos que pagar esta semana', 'pagar'],
    ['cómo cierro la caja', 'cierre-caja'],
    ['qué hay que despachar hoy', 'despachar'],
    ['cuánto stock hay de espuma PU-46', 'stock'],
    ['dónde está el pasillo del balde de 20 litros', 'pasillo'],
    ['pedidos de shopify sin despachar', 'shopify-pedidos'],
    ['cuántas etiquetas de mercado libre faltan preparar', 'etiquetas'],
    ['dónde cargo un remito', 'remito'],
    ['cómo firmo un remito', 'firma'],
    ['qué tengo que contar hoy', 'contar'],
    ['preguntas sin responder', 'preguntas-ml'],
    ['cuánto vendimos en mercado libre este mes', 'ventas-ml'],
    ['qué clientes se están cayendo', 'salud'],
    ['cómo apruebo vacaciones', 'vacaciones'],
  ];
  for (const [query, id] of cases) assert.ok(whereFor(query).some((topic) => topic.id === id), `${query} → ${id} (dio ${whereFor(query).map((topic) => topic.id)})`);
  // Lo que no es de una pantalla no trae «dónde está».
  for (const query of ['cuánto rinde el easyspray', 'con qué pistola se aplica', 'cuál es el público objetivo de Penosil', 'hacen envíos a córdoba', 'cuánta comisión cobra mercado libre en la premium']) {
    assert.deepEqual(whereFor(query).filter((topic) => !['ventas-ml'].includes(topic.id)).map((topic) => topic.id), [], query);
  }
  // Pedidos de Shopify: la pantalla de Shopify, no Expedición hoy.
  assert.ok(!whereFor('pedidos de shopify sin despachar').some((topic) => topic.id === 'despachar'));
});

test('cada «dónde está» va con su módulo para que el servidor lo saque a quien no lo ve', () => {
  const [part] = whereParts(whereFor('cheques que vencen esta semana'));
  assert.equal(part.module, 'recibos');
  assert.match(part.text, /Menú → Administración → Cobros → pestaña Cheques/);
  assert.match(part.text, /no lo tenés en vivo/);
  assert.equal(whereParts(whereFor('quién vende más'))[0].module, 'gerencia.ventas');
});
