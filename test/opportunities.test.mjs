import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_PROBABILITIES, buildPipeline, bySeller, lossPareto, manualRow, monthEnd, monthForecast, monthGoal,
  opportunitiesFromCotice, opportunitiesFromQuotes, probabilitiesWith, quoteAmountUsd, stageTotals, visibleFor,
} from '../src/opportunities.mjs';

const TODAY = '2026-12-07';
const CUIT = '30712345678';
const team = [{ user_id: 'u1', email: 'Brenda@grupopoliplast.com.ar', full_name: 'Brenda' }, { user_id: 'u2', email: 'ezequiel@grupopoliplast.com.ar', full_name: 'Ezequiel' }];
const quote = (id, extra = {}) => ({ id, quote_number: `PA-${id}`, owner_id: 'u1', client_name: 'Talleres Sur SRL', client_cuit: CUIT, status: 'enviada', created_at: '2026-11-01T12:00:00Z', updated_at: '2026-11-01T12:00:00Z', exchange_rate: 1000, discount_percent: 0, surcharge_percent: 0, ...extra });
const item = (quoteId, gross, qty = 1, extra = {}) => ({ quote_id: quoteId, unit_amount: gross, quantity: qty, currency: 'USD', vat_rate: 0.21, active: true, ...extra });
const sale = (extra = {}) => ({ company: 'POLIPLAST', id: String(Math.random()), tipo: 'FCA', numero: '0006-00000123', fecha: '2026-11-20', cliente: 'Talleres Sur', cuit: CUIT, neto: 1000, moneda: 'USD', tc: 1000, ...extra });
const build = (quotes, items, comprobantes = [], extra = {}) => buildPipeline({ opportunities: opportunitiesFromQuotes(quotes, items, team), comprobantes, today: TODAY, ...extra });

test('monto en dólares sin IVA: saca el IVA del renglón, pasa pesos al dólar del presupuesto y aplica descuento', () => {
  assert.deepEqual(quoteAmountUsd(quote('a'), [item('a', 121, 10)]), { usd: 1000, missing: false });
  assert.deepEqual(quoteAmountUsd(quote('a'), [item('a', 121000, 1, { currency: 'ARS' })]), { usd: 100, missing: false });
  assert.deepEqual(quoteAmountUsd(quote('a', { exchange_rate: 0 }), [item('a', 121000, 1, { currency: 'ARS' })]), { usd: 0, missing: true });
  assert.equal(quoteAmountUsd(quote('a', { discount_percent: 10 }), [item('a', 121, 10)]).usd, 900);
  assert.equal(quoteAmountUsd(quote('a'), [item('a', 121, 10, { active: false })]).usd, 0);
});

test('dueño del presupuesto con nombre y mail del equipo', () => {
  const [opp] = opportunitiesFromQuotes([quote('a')], [item('a', 121, 10)], team);
  assert.equal(opp.ownerEmail, 'brenda@grupopoliplast.com.ar');
  assert.equal(opp.ownerName, 'Brenda');
  assert.equal(opp.amountUsd, 1000);
});

test('ganada sola: venta del mismo CUIT en 60 días que cubre el 70 %', () => {
  const [opp] = build([quote('a')], [item('a', 121, 10)], [sale({ neto: 700 })]);
  assert.equal(opp.stage, 'ganada');
  assert.equal(opp.auto, 'venta');
  assert.equal(opp.wonSales[0].numero, '0006-00000123');
});

test('no gana con menos del 70 %, ni fuera de los 60 días, ni con otro CUIT; suma varias ventas', () => {
  assert.equal(build([quote('a')], [item('a', 121, 10)], [sale({ neto: 600 })])[0].stage, 'presupuestado');
  assert.equal(build([quote('a')], [item('a', 121, 10)], [sale({ neto: 600 })])[0].partialUsd, 600);
  assert.equal(build([quote('a')], [item('a', 121, 10)], [sale({ fecha: '2027-01-15' })])[0].stage, 'presupuestado');
  assert.equal(build([quote('a')], [item('a', 121, 10)], [sale({ fecha: '2026-10-20' })])[0].stage, 'presupuestado');
  assert.equal(build([quote('a')], [item('a', 121, 10)], [sale({ cuit: '20111111112' })])[0].stage, 'presupuestado');
  const two = build([quote('a')], [item('a', 121, 10)], [sale({ id: '1', neto: 400 }), sale({ id: '2', neto: 400, fecha: '2026-11-25', numero: '0006-00000124' })]);
  assert.equal(two[0].stage, 'ganada');
  assert.equal(two[0].wonSales.length, 2);
});

test('la venta en pesos se pasa al dólar de su comprobante y la COT cuenta como venta', () => {
  const [opp] = build([quote('a')], [item('a', 121, 10)], [sale({ tipo: 'COT', moneda: 'ARS', neto: 800000, tc: 1000 })]);
  assert.equal(opp.stage, 'ganada');
});

test('cada venta cierra un solo presupuesto', () => {
  const list = build([quote('a'), quote('b', { created_at: '2026-11-05T12:00:00Z' })], [item('a', 121, 10), item('b', 121, 10)], [sale({ neto: 1000 })]);
  assert.deepEqual(list.map((opp) => opp.stage), ['ganada', 'presupuestado']);
});

test('sin CUIT empareja por nombre (sin S.A./SRL ni orden)', () => {
  const [opp] = build([quote('a', { client_cuit: '', client_name: 'Sur Talleres S.R.L.' })], [item('a', 121, 10)], [sale({ cuit: '', cliente: 'TALLERES SUR' })]);
  assert.equal(opp.stage, 'ganada');
});

test('etapa por estado del presupuesto, marca a mano y sugerencia de perdida tras 60 días', () => {
  const list = build([
    quote('a', { status: 'aceptada' }), quote('b', { status: 'rechazada' }), quote('c', { status: 'facturada' }),
    quote('d', { created_at: '2026-09-01T12:00:00Z', updated_at: '2026-09-01T12:00:00Z' }), quote('e', { created_at: '2026-11-30T12:00:00Z' }),
  ], [], [], { manual: { e: { stage: 'conversacion', updated_at: '2026-12-01T10:00:00Z' } } });
  const by = Object.fromEntries(list.map((opp) => [opp.id, opp]));
  assert.equal(by.a.stage, 'negociacion');
  assert.equal(by.b.stage, 'perdida');
  assert.equal(by.b.lossReason, 'sin-motivo');
  assert.equal(by.c.stage, 'ganada');
  assert.equal(by.d.suggestLost, true);
  assert.equal(by.d.stage, 'presupuestado'); // solo se sugiere: no se cierra sola
  assert.equal(by.e.stage, 'conversacion');
  assert.equal(by.e.auto, 'manual');
});

test('la venta gana aunque esté marcada perdida a mano', () => {
  const [opp] = build([quote('a')], [item('a', 121, 10)], [sale()], { manual: { a: { stage: 'perdida', loss_reason: 'precio' } } });
  assert.equal(opp.stage, 'ganada');
});

test('ponderado por probabilidad de etapa (editable) y totales por etapa', () => {
  const list = build([quote('a'), quote('b', { status: 'aceptada' })], [item('a', 121, 10), item('b', 121, 20)], [], { probabilities: { presupuestado: 20 } });
  assert.equal(list[0].weighted, 200);
  assert.equal(list[1].weighted, 1200);
  const totals = stageTotals(list);
  assert.equal(totals.open.count, 2);
  assert.equal(totals.open.usd, 3000);
  assert.equal(totals.open.weighted, 1400);
  assert.equal(totals.stages.find((row) => row.id === 'negociacion').usd, 2000);
});

test('probabilidades: de fábrica, sin pasarse de 0-100 e ignorando vacíos', () => {
  assert.deepEqual(probabilitiesWith({}), DEFAULT_PROBABILITIES);
  const custom = probabilitiesWith({ presupuestado: 150, conversacion: '', negociacion: '45' });
  assert.equal(custom.presupuestado, 100);
  assert.equal(custom.conversacion, 30);
  assert.equal(custom.negociacion, 45);
  assert.equal(custom.ganada, 100);
});

test('pronóstico del mes = facturado + ponderado de las que cierran hasta fin de mes', () => {
  const list = build([quote('a', { created_at: '2026-11-20T12:00:00Z' }), quote('b', { created_at: '2026-12-05T12:00:00Z' })], [item('a', 121, 10), item('b', 121, 10)]);
  // a cierra 20/12 (dentro del mes), b cierra 04/01 (afuera).
  const forecast = monthForecast({ pipeline: list, invoicedUsd: 5000, goalUsd: 10000, today: TODAY });
  assert.equal(forecast.weighted, 100);
  assert.equal(forecast.forecast, 5100);
  assert.equal(forecast.pct, 51);
  assert.equal(forecast.gap, 4900);
  assert.equal(monthForecast({ pipeline: [], invoicedUsd: 10, today: TODAY }).goal, null);
  assert.equal(monthEnd('2026-02-10'), '2026-02-28');
});

test('objetivo del mes: del comercial o la suma de los totales del equipo', () => {
  const meses = { '2026-12': { 'brenda@x': 1000, 'ezequiel@x': 2000, 'brenda@x|rs:poliplast': 500 } };
  assert.equal(monthGoal(meses, '2026-12', 'Brenda@x'), 1000);
  assert.equal(monthGoal(meses, '2026-12'), 3000);
  assert.equal(monthGoal(meses, '2026-11'), null);
});

test('por qué perdemos: Pareto con «sin motivo» al final', () => {
  const list = build([quote('a', { status: 'rechazada' }), quote('b'), quote('c'), quote('d')], [], [], {
    manual: { b: { stage: 'perdida', loss_reason: 'precio' }, c: { stage: 'perdida', loss_reason: 'precio' }, d: { stage: 'perdida', loss_reason: 'plazo' } },
  });
  const pareto = lossPareto(list);
  assert.equal(pareto.total, 4);
  assert.deepEqual(pareto.rows.map((row) => [row.key, row.count, row.cumulative]), [['precio', 2, 50], ['plazo', 1, 75], ['sin-motivo', 1, 100]]);
});

test('cada comercial ve lo suyo; gerencia ve todo y filtra', () => {
  const list = build([quote('a'), quote('b', { owner_id: 'u2' })], []);
  assert.deepEqual(visibleFor(list, { email: 'brenda@grupopoliplast.com.ar' }).map((opp) => opp.id), ['a']);
  assert.deepEqual(visibleFor(list, { userId: 'u2' }).map((opp) => opp.id), ['b']);
  assert.equal(visibleFor(list, { seeAll: true }).length, 2);
  assert.deepEqual(visibleFor(list, { seeAll: true, seller: 'ezequiel@grupopoliplast.com.ar' }).map((opp) => opp.id), ['b']);
  const sellers = bySeller(list);
  assert.equal(sellers.length, 2);
});

test('«Coticé hoy» sin presupuesto guardado es una oportunidad sin monto; con presupuesto cerca no se repite', () => {
  const fromQuotes = opportunitiesFromQuotes([quote('a')], [], team);
  const out = opportunitiesFromCotice([
    { id: 'c1', company: 'Talleres Sur', cuit: CUIT, lastQuotedAt: '2026-11-02' },
    { id: 'c2', company: 'Otra', cuit: '20999999990', lastQuotedAt: '2026-11-10' },
    { id: 'c3', company: 'Sin cotizar' },
  ], fromQuotes, { ownerEmail: 'brenda@grupopoliplast.com.ar' });
  assert.deepEqual(out.map((opp) => opp.id), ['cotice:c2']);
  const [won] = buildPipeline({ opportunities: out, comprobantes: [sale({ cuit: '20999999990' })], today: TODAY });
  assert.equal(won.stage, 'ganada'); // sin monto: cualquier venta en 60 días la gana
});

test('cambio a mano: perdida exige motivo; fecha inválida no se guarda', () => {
  assert.equal(manualRow({ id: 'a', stage: 'perdida' }).error, 'Elegí por qué se perdió.');
  assert.equal(manualRow({ id: 'a', stage: 'otra' }).error, 'Etapa desconocida.');
  const { row } = manualRow({ id: 'a', stage: 'perdida', lossReason: 'precio', expectedClose: 'ayer' }, 'u1');
  assert.equal(row.loss_reason, 'precio');
  assert.equal(row.expected_close, null);
  assert.equal(row.owner_id, 'u1');
});
