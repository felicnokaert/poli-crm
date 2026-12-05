// Gerencia → Explorar (07/12): lógica pura de src/explore.mjs.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import {
  DEFAULT_SPEC, OTROS, aggregateFacts, autoChart, buildView, cobrosFacts, comparePeriod, decodeSpec, deudaFacts, dimsFor,
  encodeSpec, guessSpec, measureValue, niceScale, normalizeSpec, parseAiSpec, pctDelta, resolvePeriod, scheduleDue,
  specFromHash, timeBuckets, viewCsv, viewMail, addSavedView, removeSavedView, explorePrompt,
} from '../src/explore.mjs';
import { GERENCIA_SUBMODULES } from '../src/gerencia-tabs.mjs';
import { SUBMODULES, GERENCIA_KEYS } from '../src/poliplast-app-plan.mjs';
import { SCREEN_HELP } from '../src/screen-help.mjs';

const TODAY = '2026-12-07';

test('normalizeSpec corrige lo que no entiende y no deja dimensiones que la medida no tiene', () => {
  const { spec, notes } = normalizeSpec({ measure: 'nada', dim: 'mes', period: 'xx' });
  assert.equal(spec.measure, 'usd');
  assert.equal(spec.period, '6m');
  assert.ok(notes.length);
  const deuda = normalizeSpec({ measure: 'deuda', dim: 'producto', compare: 'anio' }).spec;
  assert.equal(deuda.dim, 'mes'); // la deuda no se abre por producto
  assert.equal(deuda.compare, 'none'); // la deuda es de hoy: no se compara
  assert.equal(normalizeSpec({ dim: 'mes', dim2: 'mes' }).spec.dim2, '');
  assert.deepEqual(normalizeSpec({ filters: { razon: ['poliplast', 'POLIPLAST'], canal: [] } }).spec.filters, { razon: ['POLIPLAST'] });
  const custom = normalizeSpec({ period: 'custom', from: '2026-12-10', to: '2026-12-01' });
  assert.equal(custom.spec.period, '6m');
  assert.ok(dimsFor('cobros').includes('mes') && !dimsFor('cobros').includes('producto'));
});

test('períodos y comparaciones', () => {
  assert.deepEqual(resolvePeriod({ period: 'mes' }, TODAY), { from: '2026-12-01', to: TODAY, label: 'Este mes' });
  assert.equal(resolvePeriod({ period: 'mes-anterior' }, TODAY).to, '2026-11-30');
  assert.equal(resolvePeriod({ period: '6m' }, TODAY).from, '2026-07-01');
  assert.equal(resolvePeriod({ period: 'anio-anterior' }, TODAY).from, '2025-01-01');
  const period = { from: '2026-12-01', to: '2026-12-07' };
  assert.deepEqual(comparePeriod(period, 'anterior'), { from: '2026-11-24', to: '2026-11-30', label: 'Período anterior' });
  assert.equal(comparePeriod({ from: '2024-02-29', to: '2024-02-29' }, 'anio').from, '2023-02-28');
  assert.equal(comparePeriod(period, 'none'), null);
});

test('cortes de tiempo: meses, trimestres y semanas (lunes)', () => {
  assert.deepEqual(timeBuckets('mes', { from: '2026-10-15', to: '2026-12-07' }), ['2026-10', '2026-11', '2026-12']);
  assert.deepEqual(timeBuckets('trimestre', { from: '2026-05-20', to: '2026-12-07' }), ['2026-T2', '2026-T3', '2026-T4']);
  assert.deepEqual(timeBuckets('semana', { from: '2026-12-02', to: '2026-12-14' }), ['2026-11-30', '2026-12-07', '2026-12-14']);
});

test('medidas: ticket, margen y margen % sobre lo que tiene costo', () => {
  const row = { usd: 1000, unidades: 10, clientes: 3, comprobantes: 4, costo: 300, usd_costeado: 600 };
  assert.equal(measureValue(row, 'ticket'), 250);
  assert.equal(measureValue(row, 'margen'), 300);
  assert.equal(measureValue(row, 'margenPct'), 50);
  assert.equal(measureValue({}, 'ticket'), 0);
});

const facts = [
  { fecha: '2026-11-03', razon: 'POLIPLAST', vendedor: '1', cliente_key: 'cuit:1', cliente: 'Uno', familia: 'Espumas', usd: 100, comp: 'a' },
  { fecha: '2026-11-03', razon: 'POLIPLAST', vendedor: '1', cliente_key: 'cuit:1', cliente: 'Uno', familia: 'Resinas', usd: 50, comp: 'a' },
  { fecha: '2026-12-02', razon: 'POLIOCHO', vendedor: '2', cliente_key: 'cuit:2', cliente: 'Dos', familia: 'Espumas', usd: 300, comp: 'b' },
];

test('aggregateFacts arma subtotales y total sin contar dos veces clientes ni comprobantes', () => {
  const rows = aggregateFacts(facts, { ...DEFAULT_SPEC, dim: 'mes', dim2: 'familia' });
  const total = rows.find((r) => r.nivel === 0);
  assert.equal(total.usd, 450);
  assert.equal(total.clientes, 2);
  assert.equal(total.comprobantes, 2);
  const nov = rows.find((r) => r.nivel === 1 && r.k1 === '2026-11');
  assert.equal(nov.comprobantes, 1);
  assert.equal(rows.filter((r) => r.nivel === 2).length, 3);
  const filtered = aggregateFacts(facts, { ...DEFAULT_SPEC, dim: 'razon', filters: { razon: ['POLIOCHO'] } });
  assert.equal(filtered.find((r) => r.nivel === 0).usd, 300);
});

test('buildView: tiempo con cortes vacíos en cero, comparación por posición y series', () => {
  const spec = { ...DEFAULT_SPEC, dim: 'mes', dim2: 'familia' };
  const period = { from: '2026-10-01', to: '2026-12-07' };
  const rows = aggregateFacts(facts, spec);
  const compareRows = aggregateFacts([{ fecha: '2025-11-10', razon: 'POLIPLAST', usd: 75, comp: 'z' }], spec);
  const view = buildView(rows, spec, { compareRows, period, comparePeriod: { from: '2025-10-01', to: '2025-12-07' } });
  assert.deepEqual(view.categories.map((c) => c.key), ['2026-10', '2026-11', '2026-12']);
  assert.equal(view.categories[0].value, 0);
  assert.equal(view.categories[1].compare, 75);
  assert.equal(view.total, 450);
  assert.equal(view.compareTotal, 75);
  assert.deepEqual(view.series.map((s) => s.key), ['Espumas', 'Resinas']);
  assert.equal(view.categories[1].parts.Espumas, 100);
  assert.equal(view.chart, 'line');
});

test('buildView junta en «Otros» lo que pasa de 15 barras (la tabla trae todo)', () => {
  const many = Array.from({ length: 20 }, (_, i) => ({ fecha: '2026-12-01', cliente_key: `c${i}`, cliente: `Cliente ${i}`, usd: 100 - i, comp: `x${i}` }));
  const spec = { ...DEFAULT_SPEC, dim: 'cliente' };
  const view = buildView(aggregateFacts(many, spec), spec, {});
  assert.equal(view.categories.length, 15);
  assert.equal(view.categories.at(-1).key, OTROS);
  assert.equal(view.all.length, 20);
  assert.equal(view.categories[0].label, 'Cliente 0');
  assert.equal(view.chart, 'bar');
  assert.equal(autoChart({ ...spec, chart: 'auto' }, 50), 'table');
  assert.equal(autoChart({ ...spec, chart: 'line' }, 3), 'line');
});

test('deuda y cobros pasan a dólares con el dólar de cada comprobante', () => {
  const deuda = deudaFacts([{ key: 'k', company: 'POLIPLAST', cliente: 'Uno', items: [
    { id: '1', sign: 1, pendiente: 1000, currency: 'ARS', tc: 1000, days: 10, fecha: '2026-11-30', vendedor: '1' },
    { id: '2', sign: 1, pendiente: 50, currency: 'USD', days: 75, fecha: '2026-09-30' },
    { id: '3', sign: -1, pendiente: 10, currency: 'USD' },
    { id: '4', sign: 1, pendiente: 99, currency: 'ARS', tc: null },
  ] }]);
  assert.deepEqual(deuda.map((f) => [f.usd, f.antiguedad]), [[1, 'b30'], [50, 'mas']]);
  const cobros = cobrosFacts([{ id: 1, importe: 2000, moneda: 'ARS', tc_aplicado: 1000, fecha_operacion: '2026-12-01', unidad: { codigo: 'POLIPLAST' } }, { id: 2, importe: 3000, moneda: 'ARS', fecha_operacion: '2026-12-01' }], { dolar: 1500 });
  assert.deepEqual(cobros.map((f) => f.usd), [2, 2]);
});

test('link compartido: codifica y decodifica la misma vista', () => {
  const spec = normalizeSpec({ measure: 'unidades', dim: 'producto', dim2: 'razon', compare: 'anio', filters: { familia: ['Espumas ñ'] } }).spec;
  const encoded = encodeSpec(spec);
  assert.match(encoded, /^[A-Za-z0-9_-]+$/);
  assert.deepEqual(decodeSpec(encoded), spec);
  assert.deepEqual(specFromHash(`#explorar=${encoded}`), spec);
  assert.equal(decodeSpec('basura!!'), null);
});

test('vistas guardadas: la más nueva arriba y sin repetir nombre', () => {
  let list = addSavedView([], 'Mi vista', { dim: 'mes' }, 1);
  list = addSavedView(list, 'Otra', { dim: 'vendedor' }, 2);
  list = addSavedView(list, 'Mi vista', { dim: 'familia' }, 3);
  assert.deepEqual(list.map((v) => v.name), ['Mi vista', 'Otra']);
  assert.equal(list[0].spec.dim, 'familia');
  assert.equal(removeSavedView(list, list[1].id).length, 1);
});

test('«Preguntá en palabras»: el JSON de Poli se valida y, sin IA, se entiende por palabras', () => {
  const ok = parseAiSpec('Claro: {"measure":"usd","dim":"vendedor","period":"anio"} listo');
  assert.equal(ok.spec.dim, 'vendedor');
  assert.equal(parseAiSpec('no sé'), null);
  assert.equal(parseAiSpec('{"measure": "usd", roto'), null);
  const guess = guessSpec('ventas por mes de Resinplast contra el año pasado').spec;
  assert.equal(guess.dim, 'mes');
  assert.equal(guess.compare, 'anio');
  assert.deepEqual(guess.filters.unidad, ['Resinplast']);
  const debt = guessSpec('quién nos debe más').spec;
  assert.equal(debt.measure, 'deuda');
  assert.equal(debt.dim, 'cliente');
  assert.equal(guessSpec('cuánto vendió cada vendedor este año por familia').spec.dim2, 'familia');
  assert.match(explorePrompt(TODAY), /SOLO un objeto JSON/);
});

test('«Mandame esto cada lunes»: primer día hábil de la semana, una vez por semana', () => {
  const habil = (day) => day !== '2026-12-07'; // el lunes 7/12 es feriado (prueba)
  assert.equal(scheduleDue({ lastWeek: '' }, '2026-12-07', habil), false);
  assert.equal(scheduleDue({ lastWeek: '' }, '2026-12-08', habil), true);
  assert.equal(scheduleDue({ lastWeek: '2026-12-07' }, '2026-12-09', habil), false);
  assert.equal(scheduleDue({ lastWeek: '2026-11-30' }, '2026-12-14', () => true), true);
  assert.equal(scheduleDue({ lastWeek: '', paused: true }, '2026-12-14', () => true), false);
});

test('CSV y mail', () => {
  const spec = { ...DEFAULT_SPEC, dim: 'razon' };
  const view = buildView(aggregateFacts(facts, spec), spec, {});
  const csv = viewCsv(view, spec);
  assert.match(csv, /Razón social;Ventas \(USD sin IVA\)/);
  assert.match(csv, /Poliocho;300/);
  const mail = viewMail(view, spec, { period: { label: 'Este mes' }, link: 'https://x/#explorar=a' });
  assert.match(mail.subject, /Ventas por razón social/);
  assert.match(mail.body, /Total: US\$ 450/);
  assert.match(mail.body, /#explorar=a/);
  assert.equal(pctDelta(110, 100), 10);
  assert.equal(pctDelta(1, 0), null);
  assert.deepEqual(niceScale(0), { max: 1, ticks: [0] });
  assert.ok(niceScale(1234).max >= 1234);
});

test('la pestaña Explorar está en Gerencia, en Qué ve, en la ayuda y en la migración', () => {
  assert.ok(GERENCIA_SUBMODULES.includes('Explorar'));
  assert.deepEqual(SUBMODULES.gerencia, GERENCIA_SUBMODULES);
  assert.ok(GERENCIA_KEYS.includes('gerencia.explorar'));
  assert.ok(SCREEN_HELP.gerencia.tabs.Explorar);
  const sql = readFileSync(new URL('../supabase/migrations/20261207_gerencia_explorar.sql', import.meta.url), 'utf8');
  assert.match(sql, /is_poliplast_gerencia\(\)/);
  assert.match(sql, /gerencia_excluir_neto/);
  assert.match(sql, /grouping sets/);
  assert.match(sql, /revoke all on function public\.gerencia_explorar/);
});
