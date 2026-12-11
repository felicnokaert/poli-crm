// 4/12 (Felipe): Ventas con Resumen (ventas contra objetivos), Deudores solo en dólares, Objetivos y la tarjeta de Inicio
// «mercadería sin retirar» por comercial.
import test from 'node:test';
import assert from 'node:assert/strict';
import { goalVsSalesBars, salesSeries } from '../src/sales-history.mjs';
import { SALES_TABS } from '../src/screen-tabs.mjs';
import { SUBMODULES } from '../src/poliplast-app-plan.mjs';
import { clientBalances } from '../src/client-balances.mjs';
import { favorInUsd, itemUsd, sellerDebtors } from '../src/seller-balances.mjs';
import { clientesParaInicio } from '../src/entregas-parciales.mjs';

test('Ventas: Resumen primero, sin Mostrador ni Comisiones; «Ajustes de ventas» se llama Objetivos (misma clave de permiso)', () => {
  assert.deepEqual(SALES_TABS.map((tab) => tab.id), ['mias', 'embudo', 'resumen', 'deudores', 'ajustes', 'ventas0003']);
  const ajustes = SALES_TABS.find((tab) => tab.id === 'ajustes');
  assert.equal(ajustes.label, 'Objetivos');
  // 06/12: «Qué ve» usa el mismo nombre que la pantalla; la clave guardada no cambia.
  assert.equal(ajustes.que, 'Objetivos');
  assert.equal(ajustes.key, 'ajustes-de-ventas', 'la clave sales.ajustes-de-ventas no cambia');
  assert.deepEqual(SUBMODULES.sales, ['Mis ventas', 'Embudo', 'Resumen', 'Deudores', 'Objetivos', 'Ventas 0003']);
});

test('Resumen: barras de objetivo y vendido por mes, % cumplido solo con los meses que tienen objetivo', () => {
  const sales = [
    { date: '2026-01-10', currency: 'ARS', netAmount: 100 },
    { date: '2026-02-03', currency: 'ARS', netAmount: 300 },
    { date: '2026-03-03', currency: 'ARS', netAmount: 50 },
  ];
  const goals = [
    { metric: 'netArs', periodType: 'month', period: '2026-01', target: 200 },
    { metric: 'netArs', periodType: 'month', period: '2026-02', target: 200 },
  ];
  const series = salesSeries(sales, goals, { year: '2026', metric: 'netArs' });
  const chart = goalVsSalesBars(series);
  assert.equal(chart.bars.length, 12);
  assert.equal(chart.max, 300);
  assert.equal(chart.total, 450);
  assert.equal(chart.targetTotal, 400);
  assert.equal(chart.pct, 100, '(100 + 300) / 400; marzo sin objetivo no cuenta');
  assert.equal(chart.monthsWithTarget, 2);
  assert.equal(chart.monthsReached, 1);
  const [ene, feb, mar, abr] = chart.bars;
  assert.equal(feb.valuePct, 100);
  assert.equal(ene.targetPct, 66.7);
  assert.equal(ene.reached, false);
  assert.equal(feb.reached, true);
  assert.equal(mar.reached, null);
  assert.equal(abr.valuePct, 0);
  // sin nada: no divide por cero
  const empty = goalVsSalesBars(salesSeries([], [], { year: '2026', metric: 'netArs' }));
  assert.equal(empty.max, 0); assert.equal(empty.targetTotal, null); assert.equal(empty.pct, null);
});

test('Deudores: todo en dólares, cada comprobante en pesos al dólar de ese comprobante', () => {
  const row = (extra) => ({ company: 'POLIPLAST', synced_at: '2026-12-03T10:00:00Z', asociado: '0', cliente_id: '10', cliente: 'ACME SA', vendedor: '25011', ...extra });
  const rows = [
    row({ id: '1', tipo: 'FCA', numero: '0006-1', fecha: '2026-11-01', total: 1000, saldo: 1000, moneda: '12756', tc: '1500' }),
    row({ id: '2', tipo: 'FCA', numero: '0006-2', fecha: '2026-11-20', total: 300000, saldo: 300000, moneda: '12661', tc: '1500' }),
    row({ id: '3', tipo: 'FCA', numero: '0006-3', fecha: '2026-11-25', total: 50000, saldo: 50000, moneda: '12661', tc: '0' }),
  ];
  const { clients } = clientBalances(rows, { today: '2026-12-03' });
  const { list, totals } = sellerDebtors(clients, null);
  const [acme] = list;
  assert.equal(acme.usdEq, 1200, '1000 USD + 300.000 / 1500');
  assert.equal(acme.usdEqPartial, true, 'la factura en pesos sin dólar no se inventa');
  assert.equal(acme.totalUsd, 1200);
  assert.equal(totals.usdEq, 1200);
  const byNumber = Object.fromEntries(acme.items.map((item) => [item.numero, itemUsd(item)]));
  assert.deepEqual(byNumber, { '0006-1': 1000, '0006-2': 200, '0006-3': null });
  assert.equal(favorInUsd({ items: [{ credit: true, pendiente: 3000, currency: 'ARS', tc: 1500 }, { credit: true, pendiente: 10, currency: 'USD' }, { credit: false, pendiente: 99, currency: 'USD' }] }), 12);
});

test('Inicio, mercadería sin retirar: cada comercial ve solo SUS clientes; administradores y gerencia, todos', () => {
  const dir = { names: { 34829: 'Brenda', 40001: 'Juan' }, emails: { 34829: 'brenda@grupopoliplast.com.ar', 40001: 'juan@grupopoliplast.com.ar' } };
  const porCliente = new Map([['cuit:30111111118', ['34829']]]);
  const clientes = [
    { clave: 'a', cliente: 'De Brenda por factura', facturas: [{ vendedorId: '34829', company: 'POLIPLAST', clienteId: 1 }], remitos: [] },
    { clave: 'b', cliente: 'De Juan', facturas: [{ vendedorId: '40001', company: 'POLIPLAST', clienteId: 2 }], remitos: [] },
    { clave: 'c', cliente: 'De Brenda por la ficha', cuit: '30111111118', facturas: [{ vendedorId: '18003', company: 'POLIOCHO', clienteId: 3 }], remitos: [] },
    { clave: 'd', cliente: 'Remito que subió Brenda', facturas: [], remitos: [{ vendedor: 'brenda@grupopoliplast.com.ar' }] },
  ];
  const names = (list) => list.map((c) => c.clave);
  assert.deepEqual(names(clientesParaInicio(clientes, { email: 'brenda@grupopoliplast.com.ar', dir, porCliente })), ['a', 'c', 'd']);
  assert.deepEqual(names(clientesParaInicio(clientes, { email: 'juan@grupopoliplast.com.ar', dir, porCliente })), ['b']);
  assert.deepEqual(names(clientesParaInicio(clientes, { email: 'felipe@grupopoliplast.com.ar', todos: true, dir, porCliente })), ['a', 'b', 'c', 'd']);
  assert.deepEqual(names(clientesParaInicio(clientes, { email: '', dir, porCliente })), [], 'sin mail no muestra nada ajeno');
});

import { gerenciaTabsFor as tabsFor0412 } from '../src/gerencia-tabs.mjs';
test('Comisiones vive solo en Gerencia → Ventas y solo para quien puede verlas', () => {
  const access = { role: 'admin' };
  const partsOf = (opts) => (tabsFor0412(access, null, opts).find((t) => t.id === 'ventas')?.parts || []).map((p) => p.id);
  // 10/12 (Felipe): Comisiones escondida para todos (src/comisiones-flag.mjs).
  assert.ok(!partsOf({ canComisiones: true }).includes('comisiones'));
  assert.ok(!partsOf({ canComisiones: false }).includes('comisiones'));
});
