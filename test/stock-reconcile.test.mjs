import test from 'node:test';
import assert from 'node:assert/strict';
import { accuracySnapshot, adjustmentsCsv, buildReconcile, causeCounts, cleanDecision, filterReconcile, formulaText, invoicedIndex, looseSku, mergeAccuracy, packFactors, physicalCounts, weekOf } from '../src/stock-reconcile.mjs';
import { reconteoTask, stockConciliarAdmin } from '../lib/stock-conciliar.mjs';
import { inventoryAccuracy } from '../src/metricas.mjs';

const VD = { depId: 'dep-mtkk777i', depNombre: 'Villa Dominico' };
const MDQ = { depId: 'mardel', depNombre: 'Mar del Plata' };
const line = (dep, sku, cant, fecha, extra = {}) => ({ ...dep, sku, nombre: sku, cant, fecha, hora: '09:00', unidad: 'Unidad', contador: 'Neyen', ...extra });
const log = (...rows) => [{ key: 'log:x', value: rows }];
const moves = (map = {}) => new Map(Object.entries(map).map(([sku, value]) => [sku, { vd: [], mdq: [], ...value }]));
const cbOf = (map) => new Map(Object.entries(map));
const TODAY = '2026-12-07';

test('physicalCounts separa el conteo físico de las compras recibidas después', () => {
  const counts = physicalCounts(log(
    line(VD, 'BL-10', 10, '1/12/2026'),
    line(VD, 'BL-10', 16, '3/12/2026', { contador: 'Recepción de compra (diego)', recepcion: true }),
    line(VD, 'BL-10', 20, '4/12/2026', { contador: 'Recepción de compra (diego)', recepcion: true }),
  ));
  const cell = counts.get('vd|BL-10');
  assert.equal(cell.count, 10);
  assert.equal(cell.received, 10);
  assert.equal(cell.at, '2026-12-01T09:00');
  assert.equal(cell.physical, true);
});

test('coincide dentro de la tolerancia y la exactitud se calcula por SKU y depósito', () => {
  const counts = physicalCounts(log(line(VD, 'A-1', 100, '1/12/2026'), line(VD, 'B-1', 10, '1/12/2026')));
  const result = buildReconcile({ counts, cb: cbOf({ 'A-1': { vd: 101 }, 'B-1': { vd: 30 } }), today: TODAY });
  assert.equal(result.checked, 2);
  assert.equal(result.matching, 1);
  assert.equal(result.pct, 50);
  assert.equal(result.rows.length, 1);
  assert.equal(result.rows[0].sku, 'B-1');
});

test('fórmula: conteo + compras − remitos − ML + devoluciones', () => {
  const counts = physicalCounts(log(line(VD, 'X-1', 50, '1/12/2026'), line(VD, 'X-1', 60, '2/12/2026', { recepcion: true })));
  const result = buildReconcile({
    counts, today: TODAY,
    cb: cbOf({ 'X-1': { vd: 0 } }),
    moves: { remitos: moves({ 'X-1': { vd: [{ fecha: '2026-12-03', cantidad: 5, numero: '0006-1' }] } }), ml: moves({ 'X-1': { vd: [{ fecha: '2026-12-03', cantidad: 2 }] } }), dev: moves({ 'X-1': { vd: [{ fecha: '2026-12-04', cantidad: 1 }] } }) },
  });
  const row = result.rows[0];
  assert.equal(row.app, 54);
  assert.match(formulaText(row), /contado 50 \+ 10 compras recibidas − 5 remitos − 2 etiquetas ML \+ 1 devoluciones = 54/);
});

test('causa: compra recibida sin cargar en Contabilium', () => {
  const counts = physicalCounts(log(line(VD, 'C-1', 10, '1/12/2026'), line(VD, 'C-1', 30, '2/12/2026', { recepcion: true })));
  const row = buildReconcile({ counts, cb: cbOf({ 'C-1': { vd: 10 } }), today: TODAY }).rows[0];
  assert.equal(row.diff, 20);
  assert.equal(row.cause, 'compra-sin-cargar');
  const neg = buildReconcile({ counts: physicalCounts(log(line(VD, 'C-2', 4, '6/12/2026'))), cb: cbOf({ 'C-2': { vd: -30 } }), today: TODAY }).rows[0];
  assert.equal(neg.cause, 'compra-sin-cargar');
  assert.equal(neg.evidence.negativo, true);
});

test('una caja con capacidad sí resta remitos (en unidades); el tambor no', () => {
  const counts = physicalCounts(log(line(VD, 'CJ-1', 2, '1/12/2026', { unidad: 'Caja', cap: 12 })));
  const remitos = moves({ 'CJ-1': { vd: [{ fecha: '2026-12-02', cantidad: 5 }] } });
  const row = buildReconcile({ counts, cb: cbOf({ 'CJ-1': { vd: 30 } }), moves: { remitos }, today: TODAY }).rows[0];
  assert.equal(row.app, 19);
  assert.equal(row.parts.remitos, 5);
});

test('causa: remito sin factura (COT) usa lo facturado desde el conteo', () => {
  const counts = physicalCounts(log(line(VD, 'R-1', 20, '1/12/2026')));
  const remitos = moves({ 'R-1': { vd: [{ fecha: '2026-12-02', cantidad: 8, numero: '0006-9' }] } });
  const row = buildReconcile({ counts, cb: cbOf({ 'R-1': { vd: 20 } }), moves: { remitos }, invoiced: invoicedIndex([]), today: TODAY }).rows[0];
  assert.equal(row.app, 12);
  assert.equal(row.cause, 'remito-sin-factura');
  assert.deepEqual(row.parts.remitoNums, ['0006-9']);
  const facturado = buildReconcile({ counts, cb: cbOf({ 'R-1': { vd: 20 } }), moves: { remitos }, invoiced: invoicedIndex([{ codigo: 'R-1', cantidad: 8, signo: 1, fecha: '2026-12-02' }]), today: TODAY }).rows[0];
  assert.notEqual(facturado.cause, 'remito-sin-factura');
});

test('causa: facturado en otro depósito (lo que falta en uno sobra en el otro)', () => {
  const counts = physicalCounts(log(line(VD, 'D-1', 10, '1/12/2026'), line(MDQ, 'D-1', 10, '1/12/2026')));
  const result = buildReconcile({ counts, cb: cbOf({ 'D-1': { vd: 5, mdq: 15 } }), today: TODAY });
  assert.equal(result.rows.length, 2);
  assert.ok(result.rows.every((row) => row.cause === 'otro-deposito'));
});

test('causa: SKU distinto (0.750 = 750) y unidad distinta (pack)', () => {
  assert.equal(looseSku('RE-608-0.750'), looseSku('RE-608-750'));
  assert.deepEqual(packFactors('BLRO-10-X10', 'Balde x10'), [10]);
  const counts = physicalCounts(log(line(VD, 'RE-608-750', 12, '1/12/2026'), line(VD, 'RE-608-0.750', 0, '1/12/2026')));
  const twin = buildReconcile({ counts, cb: cbOf({ 'RE-608-750': { vd: 0 }, 'RE-608-0.750': { vd: 12 } }), today: TODAY });
  assert.ok(twin.rows.every((row) => row.cause === 'sku-distinto'));
  const pack = buildReconcile({ counts: physicalCounts(log(line(VD, 'BL-X10', 3, '1/12/2026'))), cb: cbOf({ 'BL-X10': { vd: 30 } }), today: TODAY });
  assert.equal(pack.rows[0].cause, 'unidad-distinta');
  assert.equal(pack.rows[0].evidence.factor, 10);
});

test('causa: dosificado (en kilos) y conteo viejo; kilos no restan remitos', () => {
  const kg = physicalCounts(log(line(VD, '618-ISO', 2, '1/12/2026', { unidad: 'Tambor', cap: 250 })));
  const remitos = moves({ '618-ISO': { vd: [{ fecha: '2026-12-02', cantidad: 50 }] } });
  const row = buildReconcile({ counts: kg, cb: cbOf({ '618-ISO': { vd: 700 } }), moves: { remitos }, today: TODAY }).rows[0];
  assert.equal(row.app, 500);
  assert.equal(row.parts.remitos, 0);
  assert.equal(row.cause, 'dosificado');
  const old = buildReconcile({ counts: physicalCounts(log(line(VD, 'V-1', 5, '1/10/2026'))), cb: cbOf({ 'V-1': { vd: 40 } }), today: TODAY }).rows[0];
  assert.equal(old.cause, 'conteo-viejo');
  assert.ok(old.countDays > 30);
  const none = buildReconcile({ counts: physicalCounts(log(line(VD, 'N-1', 5, '6/12/2026'))), cb: cbOf({ 'N-1': { vd: 40 } }), today: TODAY }).rows[0];
  assert.equal(none.cause, 'sin-explicar');
});

test('negativo en Contabilium sin conteo y orden por plata en juego', () => {
  const counts = physicalCounts(log(line(VD, 'A', 1, '6/12/2026'), line(VD, 'B', 1, '6/12/2026')));
  const result = buildReconcile({ counts, cb: cbOf({ A: { vd: 11 }, B: { vd: 101 }, Z: { vd: -4 } }), costs: new Map([['A', 100], ['B', 1]]), today: TODAY });
  assert.deepEqual(result.rows.map((row) => row.sku), ['A', 'B', 'Z']);
  assert.equal(result.rows[0].usd, 1000);
  assert.equal(result.rows[2].cause, 'sin-conteo');
  assert.equal(result.usdAtStake, 1100);
  assert.equal(causeCounts(result.rows)['sin-conteo'], 1);
});

test('decisiones: valen mientras los números no cambien, filtros y CSV de ajustes', () => {
  const counts = physicalCounts(log(line(VD, 'A', 1, '6/12/2026'), line(VD, 'B', 1, '6/12/2026')));
  const cb = cbOf({ A: { vd: 11 }, B: { vd: 21 } });
  const decisions = { 'A|vd': { choice: 'app', app: 1, cb: 11, note: 'Se rompió' }, 'B|vd': { choice: 'contabilium', app: 3, cb: 21 } };
  const result = buildReconcile({ counts, cb, decisions, today: TODAY, companies: new Map([['A', ['Poliplast']]]) });
  const a = result.rows.find((row) => row.sku === 'A');
  const b = result.rows.find((row) => row.sku === 'B');
  assert.equal(a.state, 'decidido-app');
  assert.equal(b.state, 'pendiente');
  assert.deepEqual(filterReconcile(result.rows, { state: 'pendiente' }).map((row) => row.sku), ['B']);
  assert.deepEqual(filterReconcile(result.rows, { state: 'decidido' }).map((row) => row.sku), ['A']);
  const csv = adjustmentsCsv(result.rows);
  assert.match(csv, /^﻿"Depósito";"Código"/);
  assert.match(csv, /"Villa Domínico";"A";"A";"Poliplast";"11";"1";"-10"/);
  assert.match(csv, /Se rompió/);
  assert.doesNotMatch(csv, /"B"/);
});

test('exactitud semanal: semana del lunes, historial de 26 y métrica', () => {
  assert.equal(weekOf('2026-12-07'), '2026-12-07');
  assert.equal(weekOf('2026-12-13'), '2026-12-07');
  const snap = accuracySnapshot({ pct: 80, checked: 10, matching: 8, usdAtStake: 5, rows: [] }, '2026-12-09');
  assert.equal(snap.week, '2026-12-07');
  let history = {};
  for (let i = 0; i < 30; i += 1) history = mergeAccuracy(history, { week: `2026-0${1 + (i % 9)}-${String(10 + i).padStart(2, '0')}`, pct: i });
  assert.ok(Object.keys(history).length <= 26);
  const kpi = inventoryAccuracy({ accuracy: { '2026-11-30': { week: '2026-11-30', pct: 70, matching: 7, checked: 10 }, '2026-12-07': snap } });
  assert.equal(kpi.valor, 80);
  assert.match(kpi.texto, /semana anterior 70 %/);
  assert.match(inventoryAccuracy(null).texto, /sin dato/);
});

test('cleanDecision y tarea de reconteo', () => {
  assert.ok(cleanDecision({ sku: '' }).error);
  const { key, decision } = cleanDecision({ sku: ' bl-10 ', slot: 'mdq', choice: 'app', note: 'ok', app: '3', cb: 5 }, 'Diego@x');
  assert.equal(key, 'BL-10|mdq');
  assert.equal(decision.app, 3);
  assert.equal(decision.by, 'diego@x');
  const task = reconteoTask({ sku: 'bl-10', slot: 'mdq', app: 3, cb: 5, diff: -2, usd: 300, cause: 'Conteo viejo' }, 'felipe@x', Date.parse('2026-12-05T15:00:00Z'));
  assert.equal(task.title, 'Recontar BL-10 en Mar del Plata');
  assert.equal(task.priority, 'Alta');
  assert.equal(task.dueDate, '2026-12-07');
  assert.equal(task.externalId, 'reconteo-BL-10-mdq-2026-12-1');
});

test('servidor: expedición no entra, solo deciden quienes pueden y el reconteo va a la lista de Diego', async () => {
  const saved = [];
  const calls = [];
  const http = async (url, options = {}) => {
    calls.push(url);
    if (url.includes('/auth/v1/admin/users')) return { ok: true, json: async () => ({ users: [{ id: 'u-diego', email: 'diegoraul@grupopoliplast.com.ar' }] }) };
    if (url.includes('append_workspace_task')) return { ok: true, json: async () => true };
    if (options.method === 'POST') { saved.push(JSON.parse(options.body)); return { ok: true, json: async () => ({}) }; }
    return { ok: true, json: async () => (saved.length ? [{ detail: saved[saved.length - 1][0].detail }] : []) };
  };
  const environment = { SUPABASE_URL: 'https://x', SUPABASE_SERVICE_ROLE_KEY: 'k' };
  const as = (email) => ({ authenticate: async () => ({ id: '1', email }), isAdmin: (mail) => mail === 'felipe@grupopoliplast.com.ar' });
  const exp = await stockConciliarAdmin({ body: { op: 'list' } }, environment, http, as('expedicion@grupopoliplast.com.ar'));
  assert.equal(exp.status, 403);
  const denied = await stockConciliarAdmin({ body: { op: 'decide', sku: 'A', slot: 'vd', choice: 'app' } }, environment, http, as('brenda@grupopoliplast.com.ar'));
  assert.equal(denied.status, 403);
  const ok = await stockConciliarAdmin({ body: { op: 'decide', sku: 'A', slot: 'vd', choice: 'app', app: 1, cb: 2 } }, environment, http, as('felipe@grupopoliplast.com.ar'));
  assert.equal(ok.status, 200);
  assert.equal(ok.body.decisions['A|vd'].choice, 'app');
  const rec = await stockConciliarAdmin({ body: { op: 'reconteo', sku: 'A', slot: 'vd', app: 1, cb: 2 } }, environment, http, as('brenda@grupopoliplast.com.ar'));
  assert.equal(rec.status, 200);
  assert.equal(rec.body.to, 'diegoraul@grupopoliplast.com.ar');
  assert.ok(rec.body.decisions['A|vd'].reconteoAt);
  assert.equal(rec.body.decisions['A|vd'].choice, 'app');
  assert.ok(calls.some((url) => url.includes('append_workspace_task')));
});

test('la pantalla Conciliar se arma con datos (render en el servidor, sin llamadas)', async () => {
  const { createElement } = await import('react');
  const { renderToStaticMarkup } = await import('react-dom/server');
  const { loadJsxModule } = await import('./helpers/load-jsx.mjs');
  const { StockConciliar } = await loadJsxModule('src/StockConciliar.jsx');
  const counts = physicalCounts(log(line(VD, 'A-1', 10, '1/12/2026'), line(VD, 'B-1', 3, '1/12/2026')));
  const html = renderToStaticMarkup(createElement(StockConciliar, { counts, cb: cbOf({ 'A-1': { vd: 10 }, 'B-1': { vd: 30 } }), moves: {}, invoiced: null, costs: new Map([['B-1', 2]]), names: new Map([['B-1', 'Balde']]), companies: new Map(), esQuimico: () => false, showUsd: true, today: TODAY }));
  for (const text of ['Exactitud de inventario', '50 %', 'Balde', 'Ajustes para cargar en Contabilium', 'USD 54', 'Ver y decidir', 'Cómo se calcula']) assert.ok(html.includes(text), text);
});
