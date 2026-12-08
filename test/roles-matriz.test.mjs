// 1/12 · Matriz «quién ve qué» (regla de Felipe). Fija los módulos de cada rol y que Expedición y Comercial
// nunca vean costos, compras, facturación ni configuración. Si alguien cambia un rol, esta prueba lo avisa.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ROLES, ROLES_PENDING_DB, roleAllows, OPT_IN } from '../src/poliplast-app-plan.mjs';
import { accessAllows } from '../src/team-access.mjs';
import { allowedGroups } from '../src/stock-columns.mjs';
import { ADMIN_ONLY } from '../src/module-access.mjs';
import { loadJsxModule } from './helpers/load-jsx.mjs';

const { NAV_GROUPS } = await loadJsxModule('src/AppSidebar.jsx');
const ALL_MODULES = NAV_GROUPS.flatMap(([, items]) => items.map(([id]) => id));
const sees = (role) => ALL_MODULES.filter((id) => accessAllows({ role }, id)).sort();

const EXPECTED = {
  gerencia: ['pdf', 'academy', 'clients', 'gerencia', 'compras', 'dashboard', 'entregas', 'etiquetas', 'facturacion', 'gastos', 'map', 'mastin', 'mercadolibre', 'produccion', 'productos', 'profile', 'quoter', 'radar', 'recibos', 'sales', 'shopify', 'stock', 'tasks'], // 07/12: + Producción y MAS TIN
  jefe_ventas: ['pdf', 'academy', 'clients', 'dashboard', 'entregas', 'map', 'mercadolibre', 'productos', 'profile', 'quoter', 'radar', 'sales', 'settings', 'shopify', 'tasks'],
  comercial: ['pdf', 'academy', 'clients', 'dashboard', 'entregas', 'map', 'mercadolibre', 'productos', 'profile', 'quoter', 'radar', 'sales', 'settings', 'shopify', 'tasks'],
  administrativo: ['pdf', 'clients', 'compras', 'dashboard', 'entregas', 'facturacion', 'gastos', 'mastin', 'profile', 'recibos', 'settings', 'stock', 'tasks'],
  deposito: ['pdf', 'academy', 'conteo', 'dashboard', 'dosificado', 'entregas', 'etiquetas', 'profile', 'settings', 'stock', 'tambores', 'tasks'], // 06/12: sin gerencia (QA: quedaba vacío desde que Reclamos salió de Gerencia); deposito3d: pestaña de Stock (ver deposito3d.test)
  expedicion: ['conteo', 'dashboard', 'dosificado', 'entregas', 'etiquetas', 'fichar', 'profile', 'tambores'], // 06/12: Tambores y máquinas en el menú; 07/12: Fichar
};

test('los roles de la matriz existen, en este orden', () => {
  assert.deepEqual(ROLES.map((role) => role.id), ['admin', 'gerencia', 'jefe_ventas', 'comercial', 'administrativo', 'deposito', 'expedicion']);
});

for (const [role, modules] of Object.entries(EXPECTED)) {
  test(`${role} ve exactamente sus módulos`, () => assert.deepEqual(sees(role), [...modules].sort()));
}

test('el administrador ve todo, también Contar y Dosificar (06/12: «en modo administrador quiero ver absolutamente todo»)', () => {
  // 03/12 (sin candados): Prospección (antes «solo Felipe») arranca oculta para los otros administradores;
  // Felipe (owner) la ve siempre, y con ella absolutamente todo el menú.
  for (const id of ALL_MODULES) assert.equal(accessAllows({ role: 'admin' }, id), id !== 'prospecting', id);
  for (const id of ALL_MODULES) assert.equal(accessAllows({ role: 'admin', owner: true }, id), true, id);
  assert.equal(accessAllows({ role: 'admin', owner: true }, 'fichero'), true);
  assert.equal(accessAllows({ role: 'admin', overrides: { conteo: false } }, 'conteo'), false, 'si a un administrador se le saca a mano, manda eso');
});

test('Expedición y Comercial nunca ven compras, facturación, cobros ni configuración', () => {
  for (const role of ['expedicion', 'comercial']) {
    for (const id of ['compras', 'facturacion', 'recibos', 'team', 'plan', 'avisos', 'deposito3d']) assert.equal(roleAllows(role, id), false, `${role} no debería ver ${id}`);
  }
  assert.equal(roleAllows('expedicion', 'settings'), false, 'expedición (cuenta compartida) no ve Datos y conexiones');
});

test('Gerencia: todo lo de negocio, sin configuración técnica ni Equipo y cuentas', () => {
  for (const id of ['sales', 'facturacion', 'recibos', 'compras', 'productos', 'stock', 'entregas', 'etiquetas']) assert.equal(roleAllows('gerencia', id), true, id);
  for (const id of ['settings', 'team', 'plan', 'avisos', 'deposito3d', 'prospecting']) assert.equal(roleAllows('gerencia', id), false, id);
});

test('Jefe de ventas: lo comercial, sin costos ni compras', () => {
  for (const id of ['compras', 'facturacion', 'recibos', 'stock']) assert.equal(roleAllows('jefe_ventas', id), false, id);
});

test('nadie ve por rol costos ni «Precios y condiciones»: son de administradores o de quien se habilite', () => {
  for (const role of ROLES.filter((item) => item.id !== 'admin')) {
    assert.equal(accessAllows({ role: role.id }, 'quoter', 'Precios y condiciones'), false, role.id);
  }
  assert.ok(OPT_IN.has('quoter.precios-y-condiciones'));
  const ids = (access) => allowedGroups(access).map((group) => group.id);
  assert.ok(!ids({ isAdmin: false, canPrices: false }).includes('costo'), 'sin ser administrador no hay columna de costo ni margen en Stock');
  assert.ok(!ids({ isAdmin: false, canPrices: true }).includes('costo'));
  assert.ok(ids({ isAdmin: true }).includes('costo'));
});

test('las pantallas de configuración del equipo siguen siendo solo de administradores', () => {
  for (const id of ['team', 'plan', 'avisos']) assert.ok(ADMIN_ONLY.includes(id), id);
});

test('Depósito 3D: administradores y Jefe de depósito, nadie más', () => {
  for (const role of ROLES.filter((item) => !['admin', 'deposito'].includes(item.id))) assert.equal(accessAllows({ role: role.id }, 'deposito3d'), false, role.id);
});

test('los perfiles nuevos se marcan como pendientes en la base (CHECK de app_user_roles)', () => {
  assert.deepEqual([...ROLES_PENDING_DB], []);
});

