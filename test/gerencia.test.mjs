// 02/12 · Gerencia: una sola pantalla que junta lo que sirve para gerencia, con submódulos «gerencia.<id>» por perfil.
import test from 'node:test';
import assert from 'node:assert/strict';
import { GERENCIA_TABS, GERENCIA_SUBMODULES, gerenciaTabsFor, roleSees, monthCompare, sellerPeriod, sellerTotals, summaryFrom } from '../src/gerencia-tabs.mjs';
import { SUBMODULES, GERENCIA_KEYS } from '../src/poliplast-app-plan.mjs';
import { accessAllows, childKey, moduleTree, toggleRoleAccess } from '../src/team-access.mjs';
import { loadJsxModule } from './helpers/load-jsx.mjs';

const { NAV_GROUPS } = await loadJsxModule('src/AppSidebar.jsx');
const tabIds = (access, canPrices = true) => gerenciaTabsFor(access, undefined, { canPrices }).map((tab) => tab.id);
// 04/12: sin Ganancia (va en Canales), sin Reclamos (Etiquetas) ni Comisiones (Ventas).
const ALL = ['resumen', 'ventas', 'administracion', 'compras-y-stock', 'canales', 'explorar', 'equipo', 'condiciones'];
// 02/12 v3: Condiciones (antes en Stock) pide además el permiso de precios; sin él, la pestaña no aparece.
const NO_PRICES = ALL.filter((id) => id !== 'condiciones');

test('las pestañas de la pantalla y los submódulos del árbol de permisos son los mismos', () => {
  assert.deepEqual(SUBMODULES.gerencia, GERENCIA_SUBMODULES);
  assert.deepEqual(GERENCIA_SUBMODULES.map((label) => childKey('gerencia', label)), GERENCIA_KEYS);
  assert.deepEqual(GERENCIA_TABS.map((tab) => tab.id), ALL);
  const node = moduleTree(NAV_GROUPS).find(([group]) => group === 'Gerencia')[1][0];
  assert.equal(node.id, 'gerencia');
  assert.deepEqual(node.children, GERENCIA_SUBMODULES);
});

test('de fábrica: Gerencia y administradores ven todo; el resto (depósito incluido) nada', () => {
  assert.deepEqual(tabIds({ role: 'admin' }), ALL);
  assert.deepEqual(tabIds({ role: 'gerencia' }), ALL);
  for (const role of ['deposito', 'jefe_ventas', 'comercial', 'administrativo', 'expedicion']) {
    assert.deepEqual(tabIds({ role }), [], role);
  }
  assert.equal(accessAllows({}, 'gerencia'), false, 'una cuenta sin perfil no la ve');
});

test('Gerencia completa trae todas las partes (sin Comparación, Ganancia aparte ni Reclamos)', () => {
  const parts = gerenciaTabsFor({ role: 'gerencia' }).flatMap((tab) => tab.parts.map((part) => part.id));
  assert.deepEqual(parts, ['resumen', 'vendedores', 'ranking', 'mastin-historico', 'saldos', 'tesoreria', 'terceros', 'tambores', 'canales', 'ganancia-ml', 'explorar', 'equipo']);
  assert.deepEqual(tabIds({ role: 'gerencia' }, false), NO_PRICES, 'sin permiso de precios no ve Condiciones');
  assert.ok(gerenciaTabsFor({ role: 'gerencia' }, undefined, { canPrices: true }).some((tab) => tab.id === 'condiciones'));
  assert.ok(!parts.includes('compras') && !parts.includes('se-termina'), 'sin órdenes de compra ni «Se termina»');
});

test('Felipe tilda por perfil: sumar Ventas al Jefe de ventas', () => {
  let changes = toggleRoleAccess({}, 'jefe_ventas', 'gerencia');
  changes = toggleRoleAccess(changes, 'jefe_ventas', 'gerencia', 'Ventas');
  assert.deepEqual(tabIds({ role: 'jefe_ventas', roleChanges: changes }), ['ventas']);
});

test('si al perfil le sacan el módulo de origen, esa parte no aparece en Gerencia', () => {
  const changes = toggleRoleAccess({}, 'gerencia', 'facturacion');
  const admin = gerenciaTabsFor({ role: 'gerencia', roleChanges: changes }).find((tab) => tab.id === 'administracion');
  assert.deepEqual(admin.parts.map((part) => part.id), ['tesoreria', 'terceros']);
  // 03/12: lo que se saca a mano POR PERSONA (el menú) ya no apaga partes de Gerencia (a David se le sacaron Ventas,
  // Facturación… del menú y el Resumen le quedaba solo con el stock). Para que no vea una pestaña se le saca la pestaña.
  const david = gerenciaTabsFor({ role: 'gerencia', overrides: { sales: false, facturacion: false, recibos: false, etiquetas: false, stock: false } });
  assert.deepEqual(david.map((tab) => tab.id), tabIds({ role: 'gerencia' }, false));
  assert.ok(roleSees({ role: 'gerencia', overrides: { sales: false } }, 'sales'));
  const sinCanales = gerenciaTabsFor({ role: 'gerencia', overrides: { 'gerencia.canales': false } });
  assert.ok(!sinCanales.some((tab) => tab.id === 'canales'));
});

test('períodos y comparación del mes', () => {
  assert.deepEqual(sellerPeriod('mes', '2026-12-02'), { from: '2026-12-01', to: '2026-12-02' });
  assert.deepEqual(sellerPeriod('anterior', '2026-12-02'), { from: '2026-11-01', to: '2026-11-30' });
  assert.deepEqual(sellerPeriod('anterior', '2026-01-15'), { from: '2025-12-01', to: '2025-12-31' });
  assert.deepEqual(sellerPeriod('90', '2026-12-02'), { from: '2026-09-04', to: '2026-12-02' });
  assert.equal(summaryFrom('2026-01-10'), '2025-12-01');
  const totals = { ARS: { series: [{ periodo: '2026-11-01', neto: 100 }, { periodo: '2026-12-01', neto: 40 }] }, USD: { series: [{ periodo: '2026-12-01', neto: 5 }] } };
  assert.deepEqual(monthCompare(totals, '2026-12-02'), { ARS: { current: 40, previous: 100 }, USD: { current: 5, previous: 0 } });
  assert.deepEqual(sellerTotals([{ usd: 1, ars: 10, comprobantes: 2 }, { usd: 2.5, ars: 5, comprobantes: 1 }]), { usd: 3.5, ars: 15, comprobantes: 3 });
});

test('QA por perfil (6/12): el Jefe de depósito no ve «Tablero de gerencia» vacío en el menú', () => {
  assert.equal(accessAllows({ role: 'deposito', overrides: {} }, 'gerencia'), false);
  assert.equal(accessAllows({ role: 'deposito', overrides: { gerencia: true } }, 'gerencia'), true, 'Felipe se la puede tildar a mano');
});

test('10/12: un perfil Depósito con Resumen tildado no ve un Resumen vacío (no ve ventas, saldos ni cajas)', () => {
  const overrides = { gerencia: true, 'gerencia.resumen': true, 'gerencia.ventas': true, 'gerencia.compras-y-stock': true, 'gerencia.equipo': true };
  assert.deepEqual(tabIds({ role: 'deposito', overrides }), ['compras-y-stock', 'equipo']);
  assert.ok(tabIds({ role: 'gerencia' }).includes('resumen'));
});
