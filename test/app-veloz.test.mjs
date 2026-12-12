// 11/12 (velocidad, Felipe: «quiero que toda la app sea veloz»): lo que se sacó del arranque no vuelve a entrar sin
// querer, y las fichas de Contabilium se leen una sola vez aunque las pidan varias pantallas.
import "./setup-dom.mjs"; // arma el DOM (jsdom) también si se corre este archivo solo: node --test <archivo>
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { loadFichasBasicas } from '../src/contabilium-fichas-data.js';
import { helpModuleFor, selectedTabTexts } from '../src/screen-help-alias.mjs';
import { helpModuleFor as helpFromFull } from '../src/screen-help.mjs';

const EXTS = ['', '.js', '.jsx', '.mjs'];
function resolveImport(from, spec) {
  if (!spec.startsWith('.')) return null;
  const base = path.resolve(path.dirname(from), spec);
  for (const ext of EXTS) if (fs.existsSync(base + ext) && fs.statSync(base + ext).isFile()) return base + ext;
  return null;
}
/** Archivos que entran en el primer programa que baja la app (imports estáticos desde src/main.jsx). */
function startupFiles() {
  const start = path.resolve('src/main.jsx');
  const seen = new Set([start]);
  const queue = [start];
  while (queue.length) {
    const file = queue.shift();
    const source = fs.readFileSync(file, 'utf8').replace(/\/\/.*$/gm, '');
    for (const match of source.matchAll(/(?:^|\n)\s*(?:import|export)\s[^;]*?from\s*["']([^"']+)["']|(?:^|\n)\s*import\s*["']([^"']+)["']/g)) {
      const next = resolveImport(file, match[1] || match[2]);
      if (next && !seen.has(next)) { seen.add(next); queue.push(next); }
    }
  }
  return [...seen].map((file) => path.relative(process.cwd(), file));
}

test('el arranque de la app no arrastra pantallas pesadas que se bajan aparte', () => {
  const files = new Set(startupFiles());
  for (const heavy of ['src/screen-help.mjs', 'src/mesa-chica.mjs', 'src/AgentDesk.jsx', 'src/TaskBoard.jsx', 'src/Calendar.jsx', 'src/client-health.mjs', 'src/metricas.mjs', 'src/cobros-logic.mjs', 'src/cobros-data.mjs', 'src/crm-alerts.mjs', 'src/caja-proyeccion.mjs']) {
    assert.ok(!files.has(heavy), `${heavy} volvió a entrar en el arranque`);
  }
});

test('las fichas de Contabilium se leen una vez y las comparten las pantallas', async () => {
  let reads = 0;
  const rows = [{ company: 'POLIPLAST', id: '1', razon_social: 'ACME', cuit: '20123456789', telefono: '', email: '' }];
  const builder = { select() { return this; }, order() { return this; }, range() { reads += 1; return Promise.resolve({ data: rows, error: null }); } };
  const supabase = { from: () => builder };
  const [a, b] = await Promise.all([loadFichasBasicas(supabase), loadFichasBasicas(supabase)]);
  assert.equal(reads, 1);
  assert.deepEqual(a, rows);
  assert.equal(a, b);
});

test('la ayuda «?» sabe el módulo y la pestaña sin bajar todos los textos', () => {
  assert.equal(helpModuleFor('mejoras'), 'productos');
  assert.equal(helpModuleFor('sales'), 'sales');
  assert.equal(helpFromFull, helpModuleFor);
  const root = document.createElement('div');
  root.innerHTML = '<button role="tab" aria-selected="false">Uno</button><button role="tab" aria-selected="true">Pendientes 3</button>';
  assert.deepEqual(selectedTabTexts(root), ['Pendientes 3']);
  assert.deepEqual(selectedTabTexts(null), []);
});
