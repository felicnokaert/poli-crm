// 11/12 (Felipe): un comercial no ve las ventas de otros; asignar el vendedor real de lo facturado por POLIOCHO 0003.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { canAssignSales, canSeeAllSales, filterRows, itemsOf, normalizeRows, pairedCredit, planBySuggestion, sellerChoices, sellerName, summarize } from '../src/ventas-0003.mjs';
import { factoryChildAllows, OPT_IN } from '../src/poliplast-app-plan.mjs';
import { SALES_TABS } from '../src/screen-tabs.mjs';

test('solo administradores, Gerencia y Jefe de ventas ven las ventas de todos', () => {
  for (const role of ['admin', 'gerencia', 'jefe_ventas']) assert.equal(canSeeAllSales(role), true, role);
  for (const role of ['comercial', 'administrativo', 'deposito', 'expedicion', '', undefined]) assert.equal(canSeeAllSales(role), false, String(role));
});

test('asignan administradores, Gerencia, Jefe de ventas y Administrativo; nunca un comercial', () => {
  for (const role of ['admin', 'gerencia', 'jefe_ventas', 'administrativo']) assert.equal(canAssignSales(role), true, role);
  for (const role of ['comercial', 'deposito', 'expedicion', '']) assert.equal(canAssignSales(role), false, role);
});

test('la pestaña «Ventas 0003» existe y un comercial no la trae de fábrica', () => {
  assert.ok(SALES_TABS.some((tab) => tab.id === 'ventas0003' && tab.que === 'Ventas 0003 sin vendedor'));
  assert.ok(OPT_IN.has('sales.ventas-0003-sin-vendedor'));
  assert.equal(factoryChildAllows('comercial', 'sales.ventas-0003-sin-vendedor'), false);
  assert.equal(factoryChildAllows('jefe_ventas', 'sales.ventas-0003-sin-vendedor'), true);
  assert.equal(factoryChildAllows('administrativo', 'sales.ventas-0003-sin-vendedor'), true);
});

test('App decide «ver todos» con una sola regla (sin listas de perfiles sueltas)', () => {
  const app = readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8');
  assert.equal(app.includes('seeAll={["admin", "gerencia", "jefe_ventas"]'), false);
  assert.ok((app.match(/seeAll=\{canSeeAllSales\(previewAccess\?\.role\)\}/g) || []).length >= 3);
  assert.ok(app.includes('ventas0003={canAssignSales(previewAccess?.role)'));
});

const RAW = [
  { company: 'POLIOCHO', id: '1', numero: '0003-00000010', fecha: '2026-11-30', tipo: 'FCA', cliente: 'Aislaciones Sur', cliente_key: 'cuit:30111111111', usd: 1000, original: '18003', vendedor: '18003', asignado: false, sugerido: '20594', sugerido_por: 'historial' },
  { company: 'POLIOCHO', id: '2', numero: '0003-00000002', fecha: '2026-11-30', tipo: 'NCA', cliente: 'Aislaciones Sur', cliente_key: 'cuit:30111111111', usd: -1000, original: '18003', vendedor: '18003', asignado: false, sugerido: '20594', sugerido_por: 'historial' },
  { company: 'POLIOCHO', id: '3', numero: '0003-00000011', fecha: '2026-11-20', tipo: 'FCB', cliente: 'Ñandú Frío', cliente_key: 'ficha:POLIOCHO:9', usd: 250.5, original: '0', vendedor: '25011', asignado: true, asignado_por: 'yuliani@grupopoliplast.com.ar', sugerido: '25011', sugerido_por: 'ficha' },
  { company: 'POLIOCHO', id: '4', numero: '0003-00000012', fecha: '2026-11-10', tipo: 'COT', cliente: 'Otro', cliente_key: 'ficha:POLIOCHO:7', usd: 80, original: '27102', vendedor: '27102', asignado: false, sugerido: '', sugerido_por: '' },
];

test('normaliza, filtra y resume', () => {
  const rows = normalizeRows(RAW);
  assert.equal(rows[0].key, 'POLIOCHO|1');
  assert.equal(filterRows(rows, { estado: 'sin' }).length, 3);
  assert.equal(filterRows(rows, { estado: 'asignadas' }).length, 1);
  assert.equal(filterRows(rows, { estado: 'todas', texto: 'nandu' }).length, 1, 'busca sin acentos');
  assert.equal(filterRows(rows, { estado: 'todas', texto: '00000012' }).length, 1, 'busca por número');
  const totals = summarize(rows);
  assert.equal(totals.sinAsignar, 3);
  assert.equal(totals.asignadas, 1);
  assert.equal(totals.sinAsignarUsd, 80);
  assert.equal(totals.conSugerencia, 2);
});

test('la sugerida en lote agrupa por comercial y saltea lo que ya tiene ese vendedor', () => {
  const rows = normalizeRows(RAW);
  const plan = planBySuggestion(rows, new Set(['POLIOCHO|1', 'POLIOCHO|2', 'POLIOCHO|3', 'POLIOCHO|4']));
  assert.deepEqual(plan, [{ vendedor: '20594', items: [{ company: 'POLIOCHO', id: '1' }, { company: 'POLIOCHO', id: '2' }] }]);
  assert.deepEqual(itemsOf(rows, new Set(['POLIOCHO|4'])), [{ company: 'POLIOCHO', id: '4' }]);
});

test('una nota de crédito avisa qué factura anula', () => {
  const rows = normalizeRows(RAW);
  assert.equal(pairedCredit(rows, rows[1])?.numero, '0003-00000010');
  assert.equal(pairedCredit(rows, rows[0]), null);
});

test('solo se asigna a comerciales con mail', () => {
  const choices = sellerChoices({ names: { 18003: 'Nicolás', 20594: 'Juan', 25011: 'Brenda' }, emails: { 20594: 'juan@grupopoliplast.com.ar', 25011: 'brenda@grupopoliplast.com.ar', 27102: '' } });
  assert.deepEqual(choices.map((c) => c.name), ['Brenda', 'Juan']);
  assert.equal(sellerName('0', {}), 'Sin vendedor');
  assert.equal(sellerName('18003', { 18003: 'Nicolás' }), 'Nicolás');
});
