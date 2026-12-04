import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cobradoPct, defaultSchemes, isCommercialScheme, liquidate, liquidationCsv, mergeSchemes, normalizeScheme, paidKeys, paymentState, payrollCsv, frozenLines, historyRows } from '../src/commissions.mjs';
import { GERENCIA_TABS } from '../src/gerencia-tabs.mjs';
import { SALES_TABS } from '../src/screen-tabs.mjs';
import { SUBMODULES } from '../src/poliplast-app-plan.mjs';

const NOW = Date.parse('2026-12-03T12:00:00Z');
const fresh = '2026-12-02T12:00:00Z';
const old = '2026-11-20T12:00:00Z';
const scheme = { persona: 'brenda@grupopoliplast.com.ar', nombre: 'Brenda', tipo: 'ventas', vendedores: ['25011'], pct: 2, desde: '2026-10' };
const comp = (id, fecha, extra = {}) => ({ company: 'POLIPLAST', id, tipo: 'FCA', numero: `0006-${id}`, fecha, cliente: 'Cliente', total: 1210, saldo: 0, synced_at: fresh, vendedor: '25011', ...extra });
const item = (id, usd, extra = {}) => ({ company: 'POLIPLAST', comprobante_id: id, codigo: 'X', nombre: 'Espuma', signo: 1, neto_usd: usd, canal: 'directo', ...extra });

test('se paga lo cobrado del mes; lo no cobrado queda pendiente', () => {
  const r = liquidate({ scheme, period: '2026-11', now: NOW,
    comprobantes: [comp('1', '2026-11-05'), comp('2', '2026-11-10', { saldo: 1210, synced_at: old })],
    items: [item('1', 1000), item('2', 500)] });
  assert.equal(r.totals.facturado, 1500);
  assert.equal(r.totals.cobradoMes, 1000);
  assert.equal(r.totals.pendienteMes, 500);
  assert.equal(r.totals.comisionMes, 20);
  assert.equal(r.totals.comisionPendiente, 10);
  assert.equal(r.totals.aPagar, 20);
  assert.equal(r.pending[0].stale, true, 'saldo no releído hace más de 3 días');
  assert.equal(r.totals.stale, 1);
});

test('arrastre: factura de un mes anterior cobrada ahora se paga, salvo que ya se haya pagado', () => {
  const comprobantes = [comp('9', '2026-10-20'), comp('1', '2026-11-05')];
  const items = [item('9', 300), item('1', 100)];
  const r = liquidate({ scheme, period: '2026-11', comprobantes, items, now: NOW });
  assert.equal(r.totals.arrastre, 300);
  assert.equal(r.totals.comisionArrastre, 6);
  assert.equal(r.totals.facturado, 100, 'el facturado es solo del mes');
  const liq = [{ id: 'a', persona: scheme.persona, periodo: '2026-10', estado: 'aprobada' }];
  const lines = [{ liquidacion_id: 'a', company: 'POLIPLAST', comprobante_id: '9', estado: 'paga' }];
  const r2 = liquidate({ scheme, period: '2026-11', comprobantes, items, paid: paidKeys(lines, liq, scheme.persona, '2026-11'), now: NOW });
  assert.equal(r2.totals.arrastre, 0, 'no se paga dos veces');
  const annulled = paidKeys(lines, [{ ...liq[0], estado: 'anulada' }], scheme.persona, '2026-11');
  assert.equal(annulled.size, 0, 'una liquidación anulada no cuenta');
});

test('antes de «desde» no hay arrastre', () => {
  const r = liquidate({ scheme: { ...scheme, desde: '2026-11' }, period: '2026-11', comprobantes: [comp('9', '2026-10-20')], items: [item('9', 300)], now: NOW });
  assert.equal(r.totals.arrastre, 0);
});

test('NC resta; sin aplicar queda pendiente junto con su factura; impuesto interno y flete no cuentan', () => {
  const r = liquidate({ scheme, period: '2026-11', now: NOW,
    comprobantes: [comp('1', '2026-11-05', { saldo: 1000 }), comp('2', '2026-11-06', { tipo: 'NCA', total: -1000, saldo: 1000 }), comp('3', '2026-11-07', { tipo: 'COT' })],
    items: [item('1', 800), item('2', 800, { signo: -1 }), item('3', 200), item('3', 21, { codigo: 'IMP.INT', nombre: 'IMPUESTO INTERNO' }), item('3', 50, { codigo: 'FL', nombre: 'Flete' })] });
  assert.equal(r.totals.facturado, 200);
  assert.equal(r.totals.cobradoMes, 200);
  assert.equal(r.totals.pendienteMes, 0, 'factura y NC sin aplicar se compensan');
});

test('otro vendedor, borradores y canal excluido no cuentan', () => {
  const r = liquidate({ scheme: { ...scheme, excluir_canales: ['shopify'] }, period: '2026-11', now: NOW,
    comprobantes: [comp('1', '2026-11-05', { vendedor: '34829' }), comp('2', '2026-11-05', { numero: '0006-00000000' }), comp('3', '2026-11-05', { origen: 'Shopify' }), comp('4', '2026-11-05')],
    items: [item('1', 100), item('2', 100), item('3', 100), item('4', 100)] });
  assert.equal(r.totals.facturado, 100);
});

test('reglas por empresa o familia y piso', () => {
  const s = { ...scheme, reglas: [{ campo: 'empresa', valor: 'poliocho', pct: 5 }], piso_usd: 0 };
  const r = liquidate({ scheme: s, period: '2026-11', now: NOW, comprobantes: [comp('1', '2026-11-05', { company: 'POLIOCHO' }), comp('2', '2026-11-05')], items: [item('1', 100, { company: 'POLIOCHO' }), item('2', 100)] });
  assert.equal(r.totals.comisionMes, 7);
  const r2 = liquidate({ scheme: { ...s, piso_usd: 500 }, period: '2026-11', now: NOW, comprobantes: [comp('2', '2026-11-05')], items: [item('2', 100)] });
  assert.equal(r2.totals.aPagar, 0, 'bajo el piso no comisiona');
  assert.equal(r2.floorMonths['2026-11'].alcanzado, false);
});

test('saldo: tolerancia, parcial y sin dato', () => {
  assert.equal(paymentState({ total: 722585, saldo: 85 }).state, 'cobrado');
  assert.equal(paymentState({ total: 544.5, saldo: 6.24 }).state, 'parcial');
  assert.equal(paymentState({ total: 100, saldo: null }).noSaldo, true);
  assert.equal(paymentState({ total: -155939.96, saldo: 155939.96 }).state, 'pendiente');
});

test('fijo y productividad', () => {
  const r = liquidate({ scheme: { persona: 'x@grupopoliplast.com.ar', tipo: 'productividad', monto_fijo_usd: 100 }, period: '2026-11', productividad: 50 });
  assert.equal(r.totals.aPagar, 150);
});

test('esquemas de partida y exportaciones', () => {
  const defaults = defaultSchemes({ 25011: 'Brenda', 34829: 'Ezequiel', 0: 'x' }, { 25011: 'brenda@grupopoliplast.com.ar' });
  assert.deepEqual(defaults.map((s) => s.persona), ['brenda@grupopoliplast.com.ar', 'cb:34829']);
  const merged = mergeSchemes([{ persona: 'cb:34829', nombre: 'Ezequiel', pct: 3, vendedores: ['34829'] }], defaults);
  assert.equal(merged.find((s) => s.persona === 'cb:34829').pct, 3);
  assert.equal(normalizeScheme({ pct: '150' }).pct, 100);
  const r = liquidate({ scheme, period: '2026-11', now: NOW, comprobantes: [comp('1', '2026-11-05'), comp('2', '2026-11-06', { saldo: 10 })], items: [item('1', 1000), item('2', 10)] });
  const csv = liquidationCsv(r, 'Brenda');
  assert.match(csv, /TOTAL A PAGAR;;;;;;;;20/);
  assert.match(csv, /No \(queda pendiente\)/);
  assert.match(payrollCsv([{ ...r, nombre: 'Brenda', tipo: 'ventas' }], '2026-11'), /Brenda;ventas;1010;1000;0;10;20;0,2/);
  assert.equal(frozenLines(r, scheme.persona).length, 2);
  assert.equal(historyRows([{ id: 1, periodo: '2026-11', persona: 'a', estado: 'anulada' }]).length, 0);
});

test('4/12: Comisiones salió de Ventas (y Gerencia no la tiene); sin Nahuel ni Francisco, con el % cobrado', () => {
  assert.ok(!GERENCIA_TABS.some((tab) => tab.id === 'comisiones'));
  assert.deepEqual(SUBMODULES.gerencia, GERENCIA_TABS.map((tab) => tab.label));
  assert.ok(!SALES_TABS.some((tab) => tab.id === 'comisiones'));
  assert.ok(!SUBMODULES.sales.includes('Comisiones'));
  assert.equal(isCommercialScheme({ tipo: 'ventas', vendedores: ['27102'] }), false, 'Nahuel');
  assert.equal(isCommercialScheme({ tipo: 'ventas', vendedores: ['18003'] }), false, 'Francisco');
  assert.equal(isCommercialScheme({ tipo: 'ventas', vendedores: ['20594'] }), true, 'Juan');
  assert.equal(isCommercialScheme({ tipo: 'fijo', vendedores: ['27102'] }), true, 'un monto fijo se sigue mostrando');
  assert.equal(cobradoPct({ facturado: 1000, cobradoMes: 250 }), 25);
  assert.equal(cobradoPct({ facturado: 0, cobradoMes: 0 }), null);
  assert.equal(cobradoPct({ facturado: 100, cobradoMes: 130 }), 100);
});

test('migración: RLS en las tres tablas y lo aprobado congelado', () => {
  const sql = readFileSync(new URL('../supabase/migrations/20261203_comisiones.sql', import.meta.url), 'utf8');
  for (const table of ['comision_esquemas', 'comision_liquidaciones', 'comision_lineas']) assert.match(sql, new RegExp(`alter table public\\.${table} enable row level security`));
  assert.match(sql, /comision_liq_guard/);
  assert.doesNotMatch(sql, /for delete/i);
});

test('mano de obra cuenta salvo excluir_servicios; flete y envío nunca; clientes excluidos', async () => {
  const { isNotSaleLine, isServiceLine } = await import('../src/commissions.mjs');
  assert.equal(isNotSaleLine({ codigo: '1001-ENVIO', nombre: 'ENVIOS' }), true);
  assert.equal(isNotSaleLine({ codigo: 'FLETE', nombre: 'FLETE' }), true);
  assert.equal(isServiceLine({ codigo: 'MO', nombre: 'MANO DE OBRA X KG APLICADO' }), true);
  const comprobantes = [comp('1', '2026-11-05', { cliente: 'MAS TIN SOCIEDAD ANONIMA' }), comp('2', '2026-11-05')];
  const items = [item('1', 100), item('2', 100, { codigo: 'MO', nombre: 'MANO DE OBRA' })];
  assert.equal(liquidate({ scheme, period: '2026-11', comprobantes, items, now: NOW }).totals.facturado, 200);
  assert.equal(liquidate({ scheme: { ...scheme, excluir_servicios: true, excluir_clientes: 'más tin' }, period: '2026-11', comprobantes, items, now: NOW }).totals.facturado, 0);
});
