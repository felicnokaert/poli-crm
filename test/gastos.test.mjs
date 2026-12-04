import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { comprobantePath, gananciaNeta, gastoRow, gastoUsd, gastosTablero, parseAmount } from '../src/gastos.mjs';
import { expenseReadAdmin, parseExpense } from '../lib/expense-reader.mjs';
import { roleAllows } from '../src/poliplast-app-plan.mjs';
import { accessAllows } from '../src/team-access.mjs';
import { GERENCIA_TABS, gerenciaTabsFor } from '../src/gerencia-tabs.mjs';

test('parseAmount: formato argentino y con punto', () => {
  assert.equal(parseAmount('1.234,56'), 1234.56);
  assert.equal(parseAmount('$ 12.000'), 12000);
  assert.equal(parseAmount('12.5'), 12.5);
  assert.equal(parseAmount(''), null);
});

test('gastoRow: valida y arma la fila; sin comprobante se puede', () => {
  assert.match(gastoRow({}).error, /fecha/);
  assert.match(gastoRow({ fecha: '2026-11-03', empresa: 'POLIPLAST', categoria: 'luz', total: '' }).error, /total/);
  assert.match(gastoRow({ fecha: '2026-11-03', empresa: 'POLIPLAST', categoria: 'luz', total: '100', iva: '200' }).error, /IVA/);
  const { row } = gastoRow({ fecha: '2026-11-03', empresa: 'POLIPLAST', categoria: 'luz', total: '12.100,00', iva: '2.100', cuit: '30-71576484-5', deposito: 'Mar del Plata' }, { email: 'Ana@grupopoliplast.com.ar', tc: 1450 });
  assert.equal(row.total, 12100);
  assert.equal(row.iva, 2100);
  assert.equal(row.cuit, '30715764845');
  assert.equal(row.comprobante_path, null);
  assert.equal(row.comprobante_tipo, null);
  assert.equal(row.cargado_por, 'ana@grupopoliplast.com.ar');
  assert.equal(row.tc, 1450);
});

test('gastoUsd: neto sin IVA en USD con el dólar del día de carga', () => {
  assert.equal(gastoUsd({ total: 12100, iva: 2100, moneda: 'ARS', tc: 1000 }), 10);
  assert.equal(gastoUsd({ total: 50, moneda: 'USD' }), 50);
  assert.equal(gastoUsd({ total: 100, moneda: 'ARS' }), null);
  assert.equal(gastoUsd({ total: 100, moneda: 'ARS' }, 100), 1);
});

test('tablero: por categoría y empresa contra el mes anterior; anulados afuera; sin comprobante contado', () => {
  const gastos = [
    { fecha: '2026-11-03', empresa: 'POLIPLAST', categoria: 'luz', total: 2000, moneda: 'ARS', tc: 1000, comprobante_path: 'x.jpg' },
    { fecha: '2026-11-10', empresa: 'COMARG', categoria: 'combustible', total: 1000, moneda: 'ARS', tc: 1000 },
    { fecha: '2026-11-11', empresa: 'COMARG', categoria: 'combustible', total: 9000, moneda: 'ARS', tc: 1000, anulado: true },
    { fecha: '2026-10-05', empresa: 'POLIPLAST', categoria: 'luz', total: 1000, moneda: 'ARS', tc: 1000, comprobante_path: 'y.pdf' },
  ];
  const tablero = gastosTablero(gastos, '2026-11');
  assert.equal(tablero.total, 3);
  assert.equal(tablero.antes, 1);
  assert.equal(tablero.cambio, 200);
  assert.equal(tablero.sinComprobante, 1);
  assert.equal(tablero.porCategoria[0].id, 'luz');
  assert.equal(tablero.porCategoria[0].cambio, 100);
  assert.equal(tablero.meses.at(-1).mes, '2026-11');
  assert.equal(tablero.meses.length, 6);
});

test('ganancia neta por empresa = bruta − gastos del mes', () => {
  const neta = gananciaNeta([{ id: 'POLIPLAST', venta: 1000, ganancia: 300, cobertura: 95 }], [
    { fecha: '2026-11-03', empresa: 'POLIPLAST', total: 100000, iva: 0, moneda: 'ARS', tc: 1000 },
    { fecha: '2026-10-03', empresa: 'POLIPLAST', total: 999000, moneda: 'ARS', tc: 1000 },
    { fecha: '2026-11-03', empresa: 'POLIOCHO', total: 20, moneda: 'USD' },
  ], '2026-11');
  const by = Object.fromEntries(neta.filas.map((row) => [row.id, row]));
  assert.equal(by.POLIPLAST.neta, 200);
  assert.equal(by.POLIOCHO.neta, -20);
  assert.equal(neta.total.neta, 180);
});

test('comprobantePath: carpeta del mes y sin nombres', () => {
  assert.match(comprobantePath('2026-11-03', { type: 'application/pdf', name: 'Factura Juan Perez.pdf' }, () => 'abc'), /^2026-11\/[a-z0-9]+-abc\.pdf$/);
});

test('lector de tickets: limpia la respuesta de la IA', () => {
  const reading = parseExpense('Acá va: {"tipo":"factura","proveedor":"YPF","cuit":"30-54668997-9","fecha":"2026-11-03","moneda":"ARS","total":"45.000,00","iva":"7.809,92","categoria":"combustible","detalle":"nafta"}');
  assert.equal(reading.total, 45000);
  assert.equal(reading.iva, 7809.92);
  assert.equal(reading.cuit, '30546689979');
  assert.equal(reading.category, 'combustible');
  assert.equal(parseExpense('{"categoria":"inventada","total":10,"iva":20}').category, 'varios');
  assert.equal(parseExpense('{"total":10,"iva":20}').iva, null);
  assert.equal(parseExpense('sin json'), null);
});

test('lector de tickets: pide el módulo Gastos (comercial no, administrativo sí)', async () => {
  const request = { body: { mime: 'image/jpeg', file: 'aGVsbG8=' } };
  const authenticate = async () => ({ id: 'u', email: 'x@grupopoliplast.com.ar' });
  const comercial = await expenseReadAdmin(request, {}, fetch, { authenticate, scope: async () => ({ admin: false, role: 'comercial', denied: new Set(), granted: new Set(), known: true }) });
  assert.equal(comercial.status, 403);
  const adm = await expenseReadAdmin(request, {}, fetch, { authenticate, scope: async () => ({ admin: false, role: 'administrativo', denied: new Set(), granted: new Set(), known: true }) });
  assert.equal(adm.status, 503); // pasa el permiso; acá falta la clave de la IA
});

test('permisos: Gastos lo ven administrativo y gerencia, no comerciales ni expedición', () => {
  assert.equal(roleAllows('administrativo', 'gastos'), true);
  assert.equal(roleAllows('gerencia', 'gastos'), true);
  for (const role of ['comercial', 'jefe_ventas', 'expedicion', 'deposito']) assert.equal(accessAllows({ role }, 'gastos'), false, role);
  assert.equal(accessAllows({}, 'gastos'), false); // cuenta sin perfil
});

test('Gerencia → Ganancia: la ve el perfil Gerencia; la neta pide Gastos', () => {
  assert.ok(GERENCIA_TABS.some((tab) => tab.id === 'ganancia'));
  const tabs = gerenciaTabsFor({ role: 'gerencia' });
  const ganancia = tabs.find((tab) => tab.id === 'ganancia');
  assert.deepEqual(ganancia.parts.map((part) => part.id), ['ganancia-bruta', 'ganancia-neta']);
  assert.equal(gerenciaTabsFor({ role: 'deposito' }).some((tab) => tab.id === 'ganancia'), false);
});

test('migración de gastos: RLS estricta, bucket privado y sin expedición', () => {
  const sql = readFileSync(new URL('../supabase/migrations/20261202_gastos.sql', import.meta.url), 'utf8');
  assert.match(sql, /alter table public\.gastos enable row level security/);
  assert.match(sql, /alter table public\.gasto_categorias enable row level security/);
  assert.match(sql, /'gastos', 'gastos', false/);
  assert.match(sql, /<> 'expedicion@grupopoliplast\.com\.ar'/);
  assert.match(sql, /r\.role in \('gerencia', 'administrativo'\)/);
  assert.doesNotMatch(sql, /to anon/);
});

test('4/12: Berazategui ya no es depósito; la caja sugerida del mostrador es la de Mar del Plata', async () => {
  const { DEPOSITOS: dep, gastoRow: row } = await import('../src/gastos.mjs');
  const { CAJAS_SUGERIDAS } = await import('../src/cobros-logic.mjs');
  assert.deepEqual(dep, ['Villa Domínico', 'Mar del Plata']);
  assert.match(row({ fecha: '2026-11-03', empresa: 'POLIPLAST', categoria: 'luz', total: '100', deposito: 'Berazategui' }).error, /Depósito/);
  assert.ok(CAJAS_SUGERIDAS.some((c) => c.nombre === 'Mostrador Mar del Plata'));
  assert.ok(!CAJAS_SUGERIDAS.some((c) => /beraz/i.test(c.nombre)));
});
