// 6/12 · Gerencia → Resumen v5 (Felipe: «feo, no me gusta»): lo vencido de los deudores y el objetivo de la empresa.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { companyGoal, saldosResumen, vencidosResumen } from '../src/gerencia-model.mjs';
import { gerenciaTabsFor } from '../src/gerencia-tabs.mjs';

test('vencidosResumen: solo lo de más de 30 días, en dólares al dólar de cada comprobante, el que más debe primero', () => {
  const rows = [
    { company: 'POLIPLAST', id: 1, tipo: 'FCA', numero: '1', fecha: '2026-09-01', cliente: 'ACME', cliente_id: 1, total: 1000, saldo: 1000, moneda: '12756' },
    { company: 'POLIPLAST', id: 2, tipo: 'FCA', numero: '2', fecha: '2026-11-25', cliente: 'ACME', cliente_id: 1, total: 500, saldo: 500, moneda: '12756' },
    { company: 'POLIPLAST', id: 3, tipo: 'FCA', numero: '3', fecha: '2026-10-01', cliente: 'BETA', cliente_id: 2, total: 3000000, saldo: 3000000, moneda: '12661', tc: '1500' },
    { company: 'POLIPLAST', id: 4, tipo: 'FCA', numero: '4', fecha: '2026-10-01', cliente: 'GAMA', cliente_id: 3, total: 100000, saldo: 100000, moneda: '12661' },
  ];
  const { deudores } = saldosResumen(rows, '2026-12-02');
  const v = vencidosResumen(deudores, { minDays: 30, top: 5 });
  assert.equal(v.total, 3000, 'ACME 1.000 vencido (los 500 de noviembre no) + BETA 3.000.000 ÷ 1500; GAMA sin tipo de cambio no entra');
  assert.equal(v.clientes, 2);
  assert.deepEqual(v.top.map((row) => [row.name, row.usd]), [['BETA', 2000], ['ACME', 1000]]);
  assert.ok(v.top[1].days > 30);
  assert.deepEqual(vencidosResumen([], {}), { total: 0, clientes: 0, top: [] });
});

test('companyGoal: suma los objetivos TOTALES de cada vendedor de los meses del período (no los parciales)', () => {
  const meses = { '2026-11': { brenda: 1000, 'brenda|rs:poliplast': 400, ezequiel: '500' }, '2026-12': { brenda: 2000 } };
  assert.equal(companyGoal(meses, '2026-12-01', '2026-12-31'), 2000);
  assert.equal(companyGoal(meses, '2026-10-01', '2026-12-31'), 3500);
  assert.equal(companyGoal(meses, '2026-01-01', '2026-01-31'), null);
  assert.equal(companyGoal({}, '2026-12-01', '2026-12-31'), null);
});

test('6/12: Ventas en Gerencia sin «Qué dicen los clientes»', () => {
  const ventas = gerenciaTabsFor({ role: 'gerencia' }).find((tab) => tab.id === 'ventas');
  assert.deepEqual(ventas.parts.map((part) => part.id), ['vendedores', 'ranking', 'mastin-historico']);
});
