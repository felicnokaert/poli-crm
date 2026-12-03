import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { accessAllows, moduleTree, toggleAccess, OWNER_KEYS } from '../src/team-access.mjs';
import { QUE_VE_INFO } from '../src/screen-tabs.mjs';
import { isLogisticsAdmin } from '../lib/app-firma.mjs';
import { ficheroTildado } from '../lib/fichero.mjs';
import { loadJsxModule } from './helpers/load-jsx.mjs';

const { NAV_GROUPS } = await loadJsxModule('src/AppSidebar.jsx');

// 03/12 (Felipe: «no me pongas el candado… sacá los candados, no los quiero»): lo que era «solo Felipe» o «solo
// administradores» arranca oculto para el resto y se habilita con el tilde de «Qué ve».
const CASOS = [
  ['prospecting', ''],
  ['map', 'Prospectos'],
  ['mercadolibre', 'Publicidad'],
  ['tasks', 'Automatizaciones'],
  ['stock', 'Productos y kits'],
  ['gastos', 'Categorías'],
  ['rrhh', 'Fichero'],
];
const KEY = { prospecting: 'prospecting', 'map:Prospectos': 'map.prospectos', 'mercadolibre:Publicidad': 'mercadolibre.dinero', 'tasks:Automatizaciones': 'tasks.automatizaciones', 'stock:Productos y kits': 'stock.productos-y-kits', 'gastos:Categorías': 'gastos.categorias', 'rrhh:Fichero': 'rrhh.fichero' };
const keyOf = (module, child) => KEY[child ? `${module}:${child}` : module];

test('sin candados: ninguna nota de «Qué ve» bloquea la casilla', () => {
  for (const [key, info] of Object.entries(QUE_VE_INFO)) assert.ok(!('locked' in info), key);
  assert.doesNotMatch(readFileSync(new URL('../src/AccessTree.jsx', import.meta.url), 'utf8'), /🔒|locked/);
});

test('sin candados: sin tilde, un no administrador no lo ve (con perfil y sin perfil)', () => {
  // Gerencia trae Gastos y Stock; Jefe de depósito, Stock y Tareas: igual no ven estas partes sin el tilde.
  for (const role of ['comercial', 'gerencia', 'deposito', 'administrativo', '']) {
    for (const [module, child] of CASOS) {
      const access = { role, overrides: { [module]: true } }; // el módulo prendido, la parte sin tildar
      const plain = { role, overrides: {} };
      if (child) assert.equal(accessAllows(access, module, child), false, `${role || 'sin perfil'}: ${module} → ${child}`);
      else assert.equal(accessAllows(plain, module), false, `${role || 'sin perfil'}: ${module}`);
    }
  }
});

test('sin candados: con el tilde, un no administrador lo ve', () => {
  for (const role of ['comercial', 'deposito', '']) {
    for (const [module, child] of CASOS) {
      const access = { role, overrides: { [module]: true, ...(child ? { [keyOf(module, child)]: true } : {}) } };
      assert.equal(accessAllows(access, module, child), true, `${role || 'sin perfil'}: ${module} ${child}`);
    }
  }
});

test('sin candados: tildar desde «Qué ve» (toggleAccess) escribe el permiso que se lee', () => {
  for (const [module, child] of CASOS) {
    let person = { role: 'deposito', overrides: {} };
    if (!accessAllows(person, module)) person = toggleAccess(person, module);
    if (child) person = toggleAccess(person, module, child);
    assert.equal(accessAllows(person, module, child), true, `${module} ${child}`);
    assert.equal(person.overrides[keyOf(module, child)], true, `${module} ${child}: guarda true`);
  }
});

test('sin candados: Felipe ve siempre lo que era «solo Felipe»; los administradores, lo que era «solo administradores»', () => {
  for (const key of OWNER_KEYS) {
    const [module, rest] = key.split('.');
    const child = CASOS.find(([m, c]) => keyOf(m, c) === key)?.[1] || '';
    assert.ok(module && (rest ? child : true), key);
    assert.equal(accessAllows({ role: 'admin', owner: true }, module, child), true, `Felipe: ${key}`);
    assert.equal(accessAllows({ role: 'admin' }, module, child), false, `otro administrador sin tilde: ${key}`);
    const tilded = { role: 'admin', overrides: { [module]: true, [key]: true } };
    assert.equal(accessAllows(tilded, module, child), true, `otro administrador con tilde: ${key}`);
  }
  for (const [module, child] of [['tasks', 'Automatizaciones'], ['stock', 'Productos y kits'], ['gastos', 'Categorías']]) {
    assert.equal(accessAllows({ role: 'admin' }, module, child), true, `administrador: ${module} → ${child}`);
  }
  // marketing@ (Felipe, sin ser administrador) también.
  assert.equal(accessAllows({ role: '', overrides: {}, owner: true }, 'prospecting'), true);
  assert.equal(accessAllows({ role: '', overrides: {}, owner: true }, 'map', 'Prospectos'), true);
});

test('sin candados: todas las casillas están en «Qué ve» con su nota de ayuda', () => {
  const items = moduleTree(NAV_GROUPS).flatMap(([, list]) => list);
  const byId = Object.fromEntries(items.map((item) => [item.id, item]));
  for (const [module, child] of CASOS) {
    assert.ok(byId[module], module);
    if (child) {
      assert.ok(byId[module].children.includes(child), `${module} → ${child}`);
      assert.match(byId[module].childInfo[child]?.note || '', /oculto de fábrica/, `${module} → ${child}`);
    } else assert.match(byId[module].note, /oculto de fábrica/, module);
  }
  assert.ok(!byId.fichero, 'el Fichero ya no es un módulo aparte: es RRHH → Fichero');
  assert.match(byId.rrhh.childInfo.Fichero.note, /Felipe lo ve siempre/);
});

test('sin candados: las pantallas respetan el tilde (Automatizaciones, Categorías, Productos y kits)', async () => {
  const { stockExtraTabIds } = await loadJsxModule('src/StockHub.jsx');
  assert.deepEqual(stockExtraTabIds({ productosKits: true, canProductos: true }), ['productos']);
  assert.deepEqual(stockExtraTabIds({ productosKits: true }), []);
  const tasks = readFileSync(new URL('../src/Tasks.jsx', import.meta.url), 'utf8');
  assert.match(tasks, /isAdmin \|\| canAutomations/);
  const gastos = readFileSync(new URL('../src/Gastos.jsx', import.meta.url), 'utf8');
  assert.match(gastos, /isAdmin \|\| canCategorias/);
  const app = readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8');
  assert.match(app, /canAutomations=\{tabAllowed\("tasks", "Automatizaciones"\)\}/);
  assert.match(app, /canCategorias=\{tabAllowed\("gastos", "Categorías"\)\}/);
  assert.match(app, /canSeeAds=\{isFelipeTools \|\| tabAllowed\("mercadolibre", "Publicidad"\)\}/);
  assert.doesNotMatch(app, /tab\.id !== "prospectos" \|\| isFelipeTools/, 'Mapa → Prospectos ya no es solo Felipe');
});

test('sin candados: el servidor también respeta el tilde (Productos y kits en Conteo, Fichero)', async () => {
  assert.ok(isLogisticsAdmin('brenda@grupopoliplast.com.ar', [{ module: 'stock.productos-y-kits', allowed: true }]));
  assert.ok(!isLogisticsAdmin('brenda@grupopoliplast.com.ar', []));
  const store = (rows) => ({ select: async () => rows });
  assert.equal(await ficheroTildado('diegoraul@grupopoliplast.com.ar', store([{ module: 'rrhh.fichero', allowed: true }])), true);
  assert.equal(await ficheroTildado('brenda@grupopoliplast.com.ar', store([])), false);
  assert.equal(await ficheroTildado('', store([{ allowed: true }])), false);
});

test('sin candados: las migraciones nuevas existen y no borran datos', () => {
  for (const name of ['20261203_fichero_tildado.sql', '20261203_sin_candados.sql', '20261203_rrhh_fichero_pestana.sql']) {
    const sql = readFileSync(new URL(`../supabase/migrations/${name}`, import.meta.url), 'utf8');
    assert.doesNotMatch(sql, /\bdelete\s+from\b|\btruncate\b|\bdrop\s+table\b/i, name);
  }
  const sql = readFileSync(new URL('../supabase/migrations/20261203_sin_candados.sql', import.meta.url), 'utf8');
  assert.match(sql, /gastos\.categorias/);
});
