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

test('Por revisar e Historial están en Vender (en pausa, pero sus permisos siguen)', () => {
  assert.ok(ids('Vender').includes('inbox'));
  assert.ok(ids('Vender').includes('conversations'));
});

test('barra de abajo del celular: Inicio + hasta 3 de Acceso rápido, completa con las de siempre', async () => {
  const { loadJsxModule } = await import('./helpers/load-jsx.mjs');
  const { tabbarIds, shortLabel } = await loadJsxModule('src/AppSidebar.jsx');
  const allowed = ['dashboard', 'tasks', 'sales', 'clients', 'stock', 'entregas', 'compras'];
  assert.deepEqual(tabbarIds([], allowed), ['dashboard', 'tasks', 'sales', 'clients', 'stock']);
  assert.deepEqual(tabbarIds(['entregas', 'stock'], allowed), ['dashboard', 'entregas', 'stock', 'tasks', 'sales']);
  assert.deepEqual(tabbarIds(['entregas', 'stock', 'compras', 'tasks'], allowed), ['dashboard', 'entregas', 'stock', 'compras', 'tasks']);
  assert.deepEqual(tabbarIds(['noexiste', 'dashboard', 'stock'], allowed), ['dashboard', 'stock', 'tasks', 'sales', 'clients']);
  // 02/12: Expedición (sin Tareas/Ventas/Clientes) tiene la barra completa con lo que sí ve.
  assert.deepEqual(tabbarIds([], ['dashboard', 'entregas', 'etiquetas', 'stock']), ['dashboard', 'entregas', 'etiquetas', 'stock']);
  assert.equal(shortLabel('Clientes y contactos'), 'Clientes');
  assert.equal(shortLabel('Entregas'), 'Entregas');
});

// 1/12 · Revisión de UX: menú de 26 entradas en 7 grupos a ~15 en 6, sin cambiar los ids (permisos y pantallas guardadas).
test('menú nuevo: Inicio · Gerencia (02/12) · Vender · Productos y canales · Depósito · Administración · Aprender; Configuración al final (02/12, Felipe: no la encontraba)', async () => {
  const { menuGroups, PROFILE_GROUP } = await loadJsxModule('src/AppSidebar.jsx');
  const shown = menuGroups(NAV_GROUPS);
  assert.deepEqual(shown.map(([name]) => name), ['Inicio', 'Gerencia', 'Vender', 'Productos y canales', 'Depósito', 'Administración', 'Aprender', PROFILE_GROUP]);
  const visible = shown.filter(([name]) => name !== PROFILE_GROUP).flatMap(([, items]) => items.map(([id]) => id)).filter((id) => !['inbox', 'conversations'].includes(id));
  // Para el equipo (sin Prospección, que es solo de Felipe, ni Depósito 3D, solo administradores): 15 como máximo.
  // 02/12: Gerencia tampoco cuenta: la ven Gerencia y los administradores (el depósito, solo Reclamos), no los comerciales.
  // 02/12: Gastos tampoco: lo ven administradores, Gerencia y Administrativo.
  // 04/12: el Editor de PDF es una herramienta (no una pantalla de trabajo diario): no cuenta para el tope.
  // 07/12: Producción tampoco (de fábrica administradores y Gerencia), ni Fichar (solo la cuenta de Expedición), ni MAS TIN
  // (administradores, Gerencia y Administrativo).
  const forTeam = visible.filter((id) => !['prospecting', 'deposito3d', 'gerencia', 'gastos', 'pdf', 'produccion', 'fichar', 'mastin'].includes(id));
  // 03/12: + RADAR (16). Junta oportunidades que estaban sueltas; la propuesta de unificación (docs/UNIFICAR_2026-12-03.md)
  // saca entradas a cambio: volver a 15 cuando se haga.
  assert.ok(forTeam.length <= 16, `entradas visibles: ${forTeam.length}`);
  assert.ok(!visible.includes('map') && !visible.includes('conteo') && !visible.includes('dosificado'));
  assert.ok(ids(PROFILE_GROUP).includes('settings') && ids(PROFILE_GROUP).includes('team'));
});

test('ningún módulo se perdió al reordenar el menú (mismos ids que los permisos)', async () => {
  const { MODULES } = await import('../src/module-access.mjs');
  const { SUBMODULES } = await import('../src/poliplast-app-plan.mjs');
  const all = new Set(NAV_GROUPS.flatMap(([, items]) => items.map(([id]) => id)));
  // 02/12 (Felipe): el Depósito 3D vive como pestaña de Stock (no es entrada propia del menú)
  // 03/12: RRHH lo suma la base (withRrhh), no el menú fijo.
  const comoPestana = new Set(['deposito3d', 'rrhh']);
  for (const { id } of MODULES) assert.ok(all.has(id) || comoPestana.has(id), `falta ${id} en el menú`);
  for (const id of Object.keys(SUBMODULES)) assert.ok(all.has(id) || comoPestana.has(id), `falta ${id} en el menú`);
});

test('Mapa, Conteo y Dosificado marcan a Clientes y Stock, y se abren como pestañas', async () => {
  const { MENU_PARENT, sectionOf, SECTION_TABS } = await loadJsxModule('src/AppSidebar.jsx');
  assert.equal(MENU_PARENT.map, 'clients');
  assert.equal(sectionOf('conteo'), 'stock');
  assert.equal(sectionOf('stock'), 'stock');
  assert.equal(sectionOf('sales'), 'sales');
  assert.equal(sectionOf('prospecting'), 'sales');
  assert.deepEqual(SECTION_TABS.stock.map(([id]) => id), ['stock', 'conteo', 'dosificado', 'tambores', 'expresos']);
});

test('2/12: sin Stock (Expedición), Conteo y Dosificado aparecen como entradas propias del menú', async () => {
  const { menuGroups } = await loadJsxModule('src/AppSidebar.jsx');
  const { navForAccess } = await import('../src/team-access.mjs');
  const exp = menuGroups(navForAccess(NAV_GROUPS, { role: 'expedicion', overrides: {} }));
  const visibles = exp.flatMap(([, items]) => items.map(([id]) => id));
  assert.ok(visibles.includes('conteo') && visibles.includes('dosificado'), visibles.join(','));
  assert.ok(!visibles.includes('stock'));
  const adm = menuGroups(navForAccess(NAV_GROUPS, { role: 'admin', overrides: {} })).flatMap(([, items]) => items.map(([id]) => id));
  assert.ok(adm.includes('stock') && !adm.includes('conteo'), 'quien ve Stock los tiene como pestañas de Stock');
});

test('4/12: barra del celular por perfil (administrativo con Cobros y Facturación, gerencia con Gerencia); la ⭐ manda', async () => {
  const { loadJsxModule } = await import('./helpers/load-jsx.mjs');
  const { tabbarIds } = await loadJsxModule('src/AppSidebar.jsx');
  const adm = ['dashboard', 'tasks', 'clients', 'recibos', 'facturacion', 'compras', 'gastos'];
  assert.deepEqual(tabbarIds([], adm, { role: 'administrativo' }), ['dashboard', 'recibos', 'facturacion', 'tasks', 'clients']);
  assert.deepEqual(tabbarIds(['gastos'], adm, { role: 'administrativo', pins: ['gastos'] }), ['dashboard', 'gastos', 'recibos', 'facturacion', 'tasks']);
  assert.deepEqual(tabbarIds(['compras'], adm, { role: 'administrativo' }).slice(0, 4), ['dashboard', 'recibos', 'facturacion', 'compras']);
  const ger = ['dashboard', 'tasks', 'sales', 'clients', 'gerencia'];
  assert.deepEqual(tabbarIds([], ger, { role: 'gerencia' }), ['dashboard', 'gerencia', 'tasks', 'sales', 'clients']);
  // Si el perfil no ve esa pantalla, no aparece.
  assert.deepEqual(tabbarIds([], ['dashboard', 'tasks'], { role: 'gerencia' }), ['dashboard', 'tasks']);
});
