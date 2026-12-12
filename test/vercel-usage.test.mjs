import "./setup-dom.mjs"; // arma el DOM (jsdom) también si se corre este archivo solo: node --test <archivo>
import test from 'node:test';
import assert from 'node:assert/strict';
import { addUsage, calibrationFactor, isNonUrgentCron, MONTHLY_CPU_MS, monthOf, normalizeUsage, routeOf, shouldBrake, usageSummary, vercelUsageAlerts, VERCEL_USAGE_KEY } from '../src/vercel-usage.mjs';
import { __resetForTests, brakeFor, bufferUsage, flushUsage, pendingCalls, trackResponse, usageStart } from '../lib/vercel-usage.mjs';
import { integrationsStatus, needsAttention } from '../src/integrations-status.mjs';
import { buildCrmAlerts } from '../src/crm-alerts.mjs';

const NOW = Date.parse('2026-12-15T12:00:00Z');
const withPct = (pct, extra = {}) => ({ mes: '2026-12', cpu_ms: MONTHLY_CPU_MS * pct / 100, wall_ms: 0, llamadas: 10, rutas: {}, ...extra });

test('urgentes y no urgentes', () => {
  for (const name of ['mercadolibre-mercado', 'mesa-chica-ventas', 'mesa-chica-reunion', 'entrenamiento-1', 'examen-2', 'mercadolibre-clips-7']) assert.ok(isNonUrgentCron(name), name);
  for (const name of ['contabilium', 'contabilium-reciente', 'fichero', 'alertas', 'tiempo-real', 'gmail-envios', 'aviso-deudas', 'mercadolibre-1', 'mercadolibre-ventas-3']) assert.ok(!isNonUrgentCron(name), name);
});

test('ruta de cada pedido', () => {
  assert.equal(routeOf({ cron: 'fichero' }), 'cron:fichero');
  assert.equal(routeOf({}, { action: 'assistant' }), 'action:assistant');
  assert.equal(routeOf({ etiquetas: 'lookup' }), 'etiquetas:lookup');
  assert.equal(routeOf({ dolar: '1' }), 'dolar');
  assert.equal(routeOf({}, {}), 'otro');
});

test('suma por mes y arranca de cero al cambiar de mes, conservando la calibración', () => {
  let state = addUsage(null, { 'cron:a': { cpu_ms: 100, wall_ms: 1000, llamadas: 1 } }, NOW);
  state = addUsage(state, { 'cron:a': { cpu_ms: 50, wall_ms: 500, llamadas: 1 }, 'action:x': { cpu_ms: 10, wall_ms: 20, llamadas: 3 } }, NOW);
  assert.equal(state.cpu_ms, 160);
  assert.equal(state.llamadas, 5);
  assert.deepEqual(state.rutas['cron:a'], { cpu_ms: 150, wall_ms: 1500, llamadas: 2 });
  const next = normalizeUsage({ ...state, factor: 2 }, Date.parse('2027-01-02T00:00:00Z'));
  assert.equal(next.mes, '2027-01');
  assert.equal(next.cpu_ms, 0);
  assert.equal(next.factor, 2);
  assert.equal(monthOf(NOW), '2026-12');
});

test('resumen: horas, %, nivel, top 5 y proyección', () => {
  const rutas = Object.fromEntries(Array.from({ length: 7 }, (_, i) => [`cron:r${i}`, { cpu_ms: (i + 1) * 1000, wall_ms: 0, llamadas: 1 }]));
  const summary = usageSummary(withPct(50, { rutas }), NOW);
  assert.equal(Math.round(summary.pct), 50);
  assert.equal(summary.hours, 2);
  assert.equal(summary.level, 'ok');
  assert.equal(summary.top.length, 5);
  assert.equal(summary.top[0].route, 'cron:r6');
  assert.ok(summary.projectedPct > 90 && summary.projectedPct < 120);
  assert.equal(usageSummary(withPct(72), NOW).level, 'aviso');
  assert.equal(usageSummary(withPct(86), NOW).level, 'freno');
  assert.equal(usageSummary(withPct(40, { factor: 2.2 }), NOW).level, 'freno');
  assert.equal(usageSummary(null, NOW).pct, 0);
});

test('freno solo para lo no urgente y solo pasado el 85 %', () => {
  assert.equal(shouldBrake(withPct(90), 'mesa-chica-ventas', NOW), true);
  assert.equal(shouldBrake(withPct(90), 'contabilium', NOW), false);
  assert.equal(shouldBrake(withPct(80), 'mesa-chica-ventas', NOW), false);
  // el mes pasado no frena el mes nuevo
  assert.equal(shouldBrake({ ...withPct(99), mes: '2026-11' }, 'entrenamiento-1', NOW), false);
});

test('calibración: factor = real ÷ medido', () => {
  assert.equal(calibrationFactor(withPct(30), 90, NOW), 3);
  assert.equal(calibrationFactor(withPct(30), '45,0', NOW), 1.5);
  assert.equal(calibrationFactor(withPct(0.1), 90, NOW), null);
  assert.equal(calibrationFactor(withPct(30), 'nada', NOW), null);
});

test('alerta vercel-consumo al 70 y al 85 %', () => {
  const row = (pct) => [{ key: VERCEL_USAGE_KEY, detail: withPct(pct) }];
  assert.deepEqual(vercelUsageAlerts(row(50), NOW), []);
  assert.equal(vercelUsageAlerts(row(75), NOW)[0].severity, 'media');
  const brake = vercelUsageAlerts(row(90), NOW)[0];
  assert.equal(brake.type, 'vercel-consumo');
  assert.equal(brake.severity, 'alta');
  assert.match(brake.title, /frenado hasta el 01\/01/);
  assert.ok(buildCrmAlerts({ statusRows: row(90) }, NOW).some((alert) => alert.type === 'vercel-consumo'));
});

test('cron frenado no cuenta como problema en Conexiones', () => {
  const list = integrationsStatus([{ key: 'integration:mercadolibre-mercado', last_run_at: new Date(NOW).toISOString(), ok: true, detail: { skipped: 'frenado', braked: true } }], { now: NOW });
  const entry = list.find((item) => item.key === 'integration:mercadolibre-mercado');
  assert.equal(entry.state, 'braked');
  assert.ok(!needsAttention(list).includes(entry));
});

function fakeStore(detail) {
  const calls = { select: 0, upsert: [] };
  return {
    calls,
    async select() { calls.select += 1; return detail ? [{ detail }] : []; },
    async upsert(table, rows) { calls.upsert.push({ table, rows }); detail = rows[0].detail; },
  };
}

test('servidor: frena con la fila leída, no lee para lo urgente', async () => {
  const store = fakeStore(withPct(90, { mes: monthOf() }));
  assert.equal(await brakeFor(store, 'contabilium'), null);
  assert.equal(store.calls.select, 0);
  const brake = await brakeFor(store, 'mesa-chica-ventas');
  assert.match(brake.text, /frenado por consumo/);
});

test('servidor: los pedidos de pantalla se juntan en memoria y se escriben de una', async () => {
  __resetForTests();
  const start = usageStart();
  let ended = 0;
  const response = { end() { ended += 1; return 'ok'; } };
  trackResponse({ query: {}, body: { action: 'assistant' } }, response, start);
  response.end(); response.end();
  assert.equal(ended, 2);
  assert.equal(pendingCalls(), 1);
  bufferUsage('action:bcra', { cpu_ms: 5, wall_ms: 10, llamadas: 1 });
  const store = fakeStore(null);
  const detail = await flushUsage(store, { 'cron:fichero': { cpu_ms: 7, wall_ms: 100, llamadas: 1 } });
  assert.equal(store.calls.upsert.length, 1);
  assert.equal(store.calls.upsert[0].rows[0].key, VERCEL_USAGE_KEY);
  assert.equal(detail.llamadas, 3);
  assert.ok(detail.rutas['action:assistant']);
  assert.equal(pendingCalls(), 0);
  // sin nada para escribir no toca la base
  assert.equal(await flushUsage(store), null);
  assert.equal(store.calls.upsert.length, 1);
});

test('tarjeta: muestra horas de 4, el aviso de freno y lo que más gasta', async () => {
  const { render, cleanup, waitFor } = await import('@testing-library/react');
  const React = await import('react');
  const { loadJsxModule } = await import('./helpers/load-jsx.mjs');
  const { VercelUsage } = await loadJsxModule('src/VercelUsage.jsx');
  const detail = withPct(90, { mes: monthOf(), rutas: { 'cron:contabilium-stock-1': { cpu_ms: 5000, wall_ms: 0, llamadas: 14 } } });
  const supabase = { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { detail }, error: null }) }) }) }) };
  const view = render(React.createElement(VercelUsage, { supabase }));
  await waitFor(() => assert.ok(view.container.querySelector('.vercel-usage-figure')));
  const text = view.container.textContent;
  assert.match(text, /h de 4 · 90 %/);
  assert.match(text, /Frenado/);
  assert.match(text, /Automático: contabilium-stock-1/);
  assert.match(text, /vercel\.com → Usage/);
  cleanup();
});
