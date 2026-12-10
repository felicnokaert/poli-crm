// 6/12 (Felipe, Stock v2): una pestaña «Productos» (Hoja + Clasificar + Conciliar) con «Mostrar», ocultar productos que
// no usamos, subfamilia, fila compacta (sin la línea de remitos), panel más corto, listas de a 50, fotos fuera de Stock
// (en Conteo, Dosificado y Presupuestos) con corrección que enseña a la IA, y stock contado en Productos.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cellSummary, MODE_STATUS, pickStatus, PRODUCTOS_ORIGEN, remitoNumbers, stockModes } from '../src/stock-productos.mjs';
import { conFamiliaPropia, filaParaGuardar, sinOcultos, skusOcultos } from '../src/stock-clasificar.mjs';
import { MOTIVO_OCULTO, mostrarSkus, ocultarSkus, separarEliminados, sinEliminados } from '../src/productos-eliminados.mjs';
import { addCorrection, canCountWithPhoto, cleanCorrection, CORRECCIONES_KEY, COUNT_PROMPT, examplesText, MAX_CORRECCIONES, pickExamples, stockVisionAdmin } from '../lib/stock-vision.mjs';
import { conteoStockBySku } from '../src/product-hub.mjs';
import { STOCK_TABS } from '../src/screen-tabs.mjs';

const src = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const code = (path) => src(path).split('\n').filter((line) => !/^\s*(\/\/|\/\*|\{\/\*)/.test(line)).join('\n');

test('Productos: una sola pestaña (antes Hoja) y las vistas según el permiso', () => {
  assert.equal(STOCK_TABS.find((tab) => tab.id === 'hoja').label, 'Productos');
  assert.ok(STOCK_TABS.some((tab) => tab.que === 'Clasificar') && STOCK_TABS.some((tab) => tab.que === 'Conciliar / Revisar'), 'los permisos de «Qué ve» no cambian');
  const ids = (opts) => stockModes(opts).map(([id]) => id);
  assert.deepEqual(ids({}), ['stock'], 'sin permisos: solo Stock');
  assert.deepEqual(ids({ canClasificar: true, canRevision: true, cbHasDepots: true, ocultos: 3 }), ['stock', 'clasificar', 'diferencias', 'ocultos']);
  assert.deepEqual(ids({ canRevision: true, cbHasDepots: false }), ['stock'], 'sin depósitos de Contabilium no hay diferencias');
  assert.deepEqual(ids({ ocultos: 2 }), ['stock', 'ocultos'], 'si hay ocultos se ven aunque no pueda clasificar');
  assert.equal(stockModes({ canClasificar: true, ocultos: 4 }).find(([id]) => id === 'ocultos')[1], 'Ocultos (4)');
  const pantalla = code('src/StockView.jsx');
  assert.match(pantalla, /aria-label="Mostrar"/);
  assert.doesNotMatch(pantalla, /vistas\.push\(\["clasificar"/, 'Clasificar ya no es pestaña aparte');
  assert.doesNotMatch(pantalla, /vistas\.push\(\["revision"/, 'Conciliar / Revisar ya no es pestaña aparte');
  assert.match(pantalla, /PRODUCTOS_ORIGEN/);
  assert.match(PRODUCTOS_ORIGEN, /Contabilium/);
  assert.match(PRODUCTOS_ORIGEN, /catálogo/);
});

test('Productos: el filtro de estado también lleva a Clasificación, Diferencias y Ocultos', () => {
  const modes = stockModes({ canClasificar: true, canRevision: true, cbHasDepots: true, ocultos: 1 });
  assert.deepEqual(pickStatus('sin-clasificar', { modes }), { mode: 'clasificar', status: '', estadoClasif: 'sin' });
  assert.equal(pickStatus('diferencia', { modes }).mode, 'diferencias');
  assert.equal(pickStatus('ocultos', { modes }).mode, 'ocultos');
  assert.deepEqual(pickStatus('hay', { modes }), { mode: 'stock', status: 'hay', estadoClasif: null });
  assert.equal(pickStatus('diferencia', { modes: [['stock', 'Stock']] }).mode, null, 'sin permiso no cambia de vista');
  assert.deepEqual(Object.keys(MODE_STATUS).sort(), ['diferencia', 'ocultos', 'sin-clasificar']);
});

test('Fila compacta: un solo número (≈ lo que queda) y el detalle de remitos fuera del renglón', () => {
  const cell = { count: 400, unit: 'Unidad', at: '2026-12-01T10:00' };
  const sum = cellSummary(cell, { salio: 350, ml: 10, dev: 2 });
  assert.equal(sum.main, '≈ 42');
  assert.equal(sum.counted, '400 u.');
  assert.match(sum.moves, /− 350 por remitos/);
  assert.match(sum.moves, /\+ 2 por devoluciones/);
  assert.equal(cellSummary(cell).main, '400 u.', 'sin movimientos, lo contado');
  // 10/12: 8 tiras de 20 baldes = 160 u. (como Contabilium), no «160 kg» ni «8 tira»
  assert.equal(cellSummary({ count: 8, unit: 'Tira', cap: 20, name: 'BALDE 20 L' }).main, '160 u.');
  assert.equal(cellSummary({ count: 3, unit: 'Caja', cap: 12 }).main, '36 u.');
  assert.equal(cellSummary({ count: 2, unit: 'Tambor', kg: 440, kgNow: 440 }, { salio: 1 }).main, '440 kg', 'en kilos no resta remitos');
  assert.equal(cellSummary({ count: 1, unit: 'u' }, { salio: 3 }).negative, true);
  assert.deepEqual(remitoNumbers([{ numero: 'A' }, { numero: 'A' }, { numero: 'B' }, { numero: '' }, { numero: 'C' }, { numero: 'D' }, { numero: 'E' }]), { shown: ['#A', '#B', '#C', '#D'], more: 1 });
  const pantalla = code('src/StockView.jsx');
  assert.doesNotMatch(pantalla, /salió en remito/, 'la fila ya no dice «salió en remito #…»');
  assert.doesNotMatch(pantalla, /remitos=\{row\.(vd|mdq)/, 'la celda ya no recibe los remitos');
});

test('Panel del producto: sin fotos, un bloque de stock y una línea de ventas, precio y costo', () => {
  const pantalla = code('src/StockView.jsx');
  assert.doesNotMatch(pantalla, /StockPhotoButton|CountPhotoButton/, 'Stock no tiene «📷 Foto» ni «Contar con foto»');
  assert.doesNotMatch(code('src/StockClasificar.jsx'), /StockPhotoButton|CountPhotoButton/, 'Clasificar tampoco');
  assert.equal((pantalla.match(/<h4>/g) || []).length, 1, 'un solo título (Stock por depósito); ventas, precio y costo son líneas');
  assert.match(pantalla, /<b>Ventas<\/b>/);
  assert.match(pantalla, /<b>Precio<\/b>/);
  assert.match(pantalla, /<b>Costo<\/b>/);
});

test('Eliminar es un tachito chico con nombre accesible', () => {
  const pantalla = code('src/StockView.jsx');
  assert.match(pantalla, /stock-tacho" title="Eliminar" aria-label=\{`Eliminar \$\{row\.sku\}`\}/);
  assert.doesNotMatch(pantalla, /className="danger-link small" onClick=\{\(event\) => \{ event\.stopPropagation\(\); setEliminando/);
});

test('Ocultar: distinto de eliminar, sale de las listas de Stock y no del ranking', () => {
  const { set, filas, ocultos } = separarEliminados([{ sku: 'flete', motivo: 'Envío' }, { sku: 'viejo-1', motivo: MOTIVO_OCULTO }]);
  assert.deepEqual([...set], ['FLETE']);
  assert.equal(filas.length, 1, 'los ocultos no figuran como eliminados');
  assert.deepEqual([...ocultos], ['VIEJO-1']);
  assert.deepEqual(sinEliminados([{ sku: 'VIEJO-1' }], set).length, 1, 'el ranking (sinEliminados) lo sigue viendo');
  const todos = skusOcultos(new Map([['A', { oculto: true }], ['B', { oculto: false }]]), ocultos);
  assert.deepEqual([...todos].sort(), ['A', 'VIEJO-1']);
  assert.deepEqual(sinOcultos([{ sku: 'a' }, { sku: 'b' }, { sku: 'viejo-1' }], todos).map((r) => r.sku), ['b']);
  assert.equal(filaParaGuardar('A', { um: 'Caja' }).oculto, undefined, 'sin la columna nunca se manda');
  assert.equal(filaParaGuardar('A', { oculto: true }).oculto, true);
});

function fakeSupabase({ failColumn = false } = {}) {
  const calls = [];
  const table = (name) => {
    const q = {
      upsert: async (rows, opts) => { calls.push({ name, op: 'upsert', rows, opts }); return failColumn && name === 'stock_sku_config' ? { error: { message: "Could not find the 'oculto' column of 'stock_sku_config' in the schema cache" } } : { error: null }; },
      update: (values) => { const call = { name, op: 'update', values, filters: [] }; calls.push(call); const chain = { in: (col, list) => { call.filters.push(['in', col, list]); return chain; }, eq: (col, v) => { call.filters.push(['eq', col, v]); return chain; }, then: (resolve) => resolve(failColumn && name === 'stock_sku_config' ? { error: { message: 'column "oculto" does not exist' } } : { error: null }) }; return chain; },
    };
    return q;
  };
  return { calls, from: table };
}

test('ocultarSkus: con la columna guarda en la clasificación; sin ella, administradores como «Oculto»', async () => {
  const ok = fakeSupabase();
  assert.deepEqual(await ocultarSkus(ok, ['a-1', 'A-1', 'b'], { quien: 'diego@x' }), { modo: 'columna' });
  assert.deepEqual(ok.calls[0].rows.map((r) => [r.sku, r.oculto]), [['A-1', true], ['B', true]]);
  const sinColumna = fakeSupabase({ failColumn: true });
  await assert.rejects(ocultarSkus(sinColumna, ['A'], { puedeEliminados: false }), /cambio en la base/);
  const admin = fakeSupabase({ failColumn: true });
  assert.deepEqual(await ocultarSkus(admin, ['A'], { puedeEliminados: true, nombres: new Map([['A', 'Producto A']]) }), { modo: 'eliminados' });
  const fallback = admin.calls.find((c) => c.name === 'productos_eliminados');
  assert.equal(fallback.rows[0].motivo, MOTIVO_OCULTO);
  assert.equal(fallback.rows[0].nombre, 'Producto A');
  const back = fakeSupabase({ failColumn: true });
  await mostrarSkus(back, ['a']);
  const elim = back.calls.find((c) => c.name === 'productos_eliminados');
  assert.deepEqual(elim.values, { activo: false });
  assert.ok(elim.filters.some(([, col, v]) => col === 'motivo' && v === MOTIVO_OCULTO), 'solo des-oculta, no restaura eliminados');
});

test('Subfamilia propia: pisa la del catálogo; familia propia sin subfamilia la deja vacía', () => {
  const row = { sku: 'X', family: 'Resinas', subfamily: 'Epoxi' };
  assert.equal(conFamiliaPropia(row, null), row);
  assert.deepEqual([conFamiliaPropia(row, { subfamilia: 'Cristal' }).family, conFamiliaPropia(row, { subfamilia: 'Cristal' }).subfamily], ['Resinas', 'Cristal']);
  const otra = conFamiliaPropia(row, { familia: 'Pinturas' });
  assert.deepEqual([otra.family, otra.subfamily, otra.familyCatalogo, otra.subfamilyCatalogo], ['Pinturas', '', 'Resinas', 'Epoxi']);
  assert.equal(filaParaGuardar('X', { subfamilia: '  Cristal ' }).subfamilia, 'Cristal');
  assert.ok(!('subfamilia' in filaParaGuardar('X', { um: 'Caja' })));
  const migracion = src('supabase/migrations/20261206_stock_v2.sql');
  assert.match(migracion, /add column if not exists oculto boolean/);
  assert.match(migracion, /add column if not exists subfamilia text/);
  assert.doesNotMatch(migracion, /\bdrop\b|\bdelete\b/i, 'solo suma');
  assert.match(code('src/StockClasificar.jsx'), /SubfamiliaCampo/);
  assert.match(code('src/StockClasificar.jsx'), /Ocultar los \{marcados\.size\}/, 'ocultar en lote');
});

test('Listas largas de Stock de a 50 con números (FULL incluido)', () => {
  assert.match(code('src/StockView.jsx'), /const PAGE = 50;/);
  assert.doesNotMatch(code('src/StockView.jsx'), /Página \{paged\.page\} de/, 'sin el paginador viejo «Anterior / Siguiente»');
  assert.match(code('src/logistica/StockFull.jsx'), /usePaged\(filas, 50/);
  assert.match(code('src/FullTablero.jsx'), /usePaged\(filas, 50/);
  assert.doesNotMatch(code('src/FullTablero.jsx'), /Ver todas/);
  assert.match(code('src/StockConciliar.jsx'), /usePaged\(filtered, 50/);
});

test('Contar con foto: en Conteo, Dosificado y Presupuestos, con «¿Contó mal? Corregir»', () => {
  assert.match(code('src/logistica/Conteo.jsx'), /<CountPhotoButton/);
  assert.match(code('src/logistica/Dosificado.jsx'), /<CountPhotoButton[^>]*onUse=\{\(n\) => editar\(l\.key, 'cant'/);
  const quote = code('src/QuoteBuilder.jsx');
  assert.match(quote, /<StockPhotoButton compact supabase=\{supabase\} sku=\{line\.sku\}/);
  assert.match(quote, /<CountPhotoButton compact sku=\{line\.sku\}[^>]*desde="presupuestos"/);
  const tools = code('src/StockPhotoTools.jsx');
  assert.match(tools, /¿Contó mal\? Corregir/);
  assert.match(tools, /Guardar corrección/);
});

test('Correcciones: se limpian, se guardan hasta 200 y van de ejemplo (primero las del mismo SKU)', () => {
  assert.equal(cleanCorrection({ correcto: 48, ia: 48 }), null, 'igual a la IA no sirve');
  assert.equal(cleanCorrection({ correcto: 'x' }), null);
  const item = cleanCorrection({ sku: 'gr-1', objeto: 'o-ring', ia: 46, correcto: 50 }, { by: 'diego@x', at: '2026-12-06T10:00:00Z' });
  assert.deepEqual([item.sku, item.ia, item.correcto, item.by], ['GR-1', 46, 50, 'diego@x']);
  assert.equal(cleanCorrection({ ia: null, correcto: 12 }).ia, null, 'si no pudo contar también se corrige');
  let list = [];
  for (let i = 0; i < MAX_CORRECCIONES + 5; i += 1) list = addCorrection(list, { sku: `S${i}`, ia: 1, correcto: 2 });
  assert.equal(list.length, MAX_CORRECCIONES);
  assert.equal(list[0].sku, `S${MAX_CORRECCIONES + 4}`, 'la más nueva primero');
  const items = [{ sku: 'B', objeto: 'tornillo', ia: 1, correcto: 2 }, { sku: 'A', objeto: 'pico', ia: 10, correcto: 12 }, { sku: 'C', objeto: 'o-ring negro', ia: 20, correcto: 25 }];
  assert.deepEqual(pickExamples(items, { sku: 'a', nombre: 'Oring negro chico' }).map((e) => e.sku), ['A', 'C', 'B']);
  assert.equal(pickExamples(items, {}, 2).length, 2);
  assert.equal(examplesText([]), '');
  assert.match(examplesText([items[1]]), /la IA contó 10, eran 12/);
});

const auth = async () => ({ id: 'u', email: 'diego@grupopoliplast.com.ar' });
const roleScope = (role) => async () => ({ admin: role === 'admin', role, known: true, denied: new Set(), granted: new Set() });
function store(initial = {}) {
  const rows = { ...initial };
  const writes = [];
  return {
    writes,
    async select(path) { const key = /key=eq\.([^&]+)/.exec(path)?.[1]; return rows[key] ? [{ detail: rows[key] }] : []; },
    async upsert(_table, list) { writes.push(list[0]); rows[list[0].key] = list[0].detail; },
  };
}

test('stockVisionAdmin: guarda la corrección sin gastar IA y la usa de ejemplo en la próxima foto', async () => {
  const base = store();
  const noIa = async () => { throw new Error('no tendría que llamar a la IA'); };
  const saved = await stockVisionAdmin({ body: { op: 'correccion', sku: 'GR-248130', objeto: 'pico', ia: 46, correcto: 50 } }, {}, noIa, { authenticate: auth, scope: roleScope('deposito'), store: base });
  assert.equal(saved.status, 200);
  assert.equal(base.writes[0].key, CORRECCIONES_KEY);
  assert.equal(base.writes[0].detail.items[0].correcto, 50);
  const bad = await stockVisionAdmin({ body: { op: 'correccion', ia: 5, correcto: 5 } }, {}, noIa, { authenticate: auth, scope: roleScope('deposito'), store: base });
  assert.equal(bad.status, 400);
  const sent = [];
  const http = async (url, options) => { sent.push(JSON.parse(options.body)); return { ok: true, status: 200, json: async () => ({ stop_reason: 'end_turn', usage: { input_tokens: 100, output_tokens: 20 }, content: [{ type: 'text', text: '{"cantidad":49}' }] }) }; };
  const result = await stockVisionAdmin({ body: { mime: 'image/jpeg', file: 'eA==', sku: 'GR-248130', nombre: 'Pico' } }, { ANTHROPIC_API_KEY: 'k' }, http, { authenticate: auth, scope: roleScope('deposito'), store: base, now: Date.parse('2026-12-06T15:00:00Z') });
  assert.equal(result.status, 200);
  assert.equal(result.body.ejemplos, 1);
  assert.ok(sent[0].system.startsWith(COUNT_PROMPT));
  assert.match(sent[0].system, /la IA contó 46, eran 50/);
});

test('canCountWithPhoto: desde Presupuestos alcanza con Presupuestos; sin eso, el comercial no', () => {
  const comercial = { known: true, role: 'comercial', denied: new Set(), granted: new Set() };
  assert.equal(canCountWithPhoto(comercial), false);
  assert.equal(canCountWithPhoto(comercial, { desde: 'presupuestos' }), true);
  assert.equal(canCountWithPhoto({ known: true, role: 'comercial', denied: new Set(['quoter']), granted: new Set() }, { desde: 'presupuestos' }), false);
});

test('Productos (canales): stock contado total, Villa Domínico y Mar del Plata, solo de Conteo', () => {
  const map = conteoStockBySku([
    { sku: 'bl-20', vd: { count: 12, unit: 'Unidad', at: '2026-12-01T10:00' }, mdq: { count: 4, unit: 'Unidad', at: '2026-12-03T10:00' } },
    { sku: 'SP-618', vd: { count: 2, unit: 'Tambor', kgNow: 440, at: '2026-12-01T10:00' }, mdq: null },
    { sku: 'MIX', vd: { count: 3, unit: 'Caja' }, mdq: { count: 30, unit: 'Unidad' } },
    { sku: 'NADA', vd: null, mdq: null },
  ]);
  assert.deepEqual([map.get('BL-20').total, map.get('BL-20').vd.qty, map.get('BL-20').mdq.qty, map.get('BL-20').at], [16, 12, 4, '2026-12-03T10:00']);
  assert.deepEqual([map.get('SP-618').total, map.get('SP-618').unit], [440, 'kg']);
  assert.equal(map.get('MIX').total, null, 'unidades distintas no se suman');
  assert.ok(!map.has('NADA'));
  const hub = code('src/ProductHub.jsx');
  // 9/12 (Felipe): Productos ya no muestra stock (lo ve Diego en Stock); la lectura del conteo queda para otras pantallas.
  assert.doesNotMatch(hub, /Stock total|ConteoStrip/);
  assert.match(code('src/product-hub-data.js'), /kv_store/, 'lee la app de conteo, no Contabilium');
});
