import test from 'node:test';
import assert from 'node:assert/strict';
import { etiquetasTabs } from '../src/logistica/etiquetas-tabs.mjs';

test('Etiquetas (01/12, corrección): Expedición SÍ ve «Pendientes»; «Qué falta preparar» solo administradores y depósito', () => {
  assert.ok(etiquetasTabs({ role: 'expedicion' }).includes('pendientes'));
  assert.ok(etiquetasTabs({ role: 'expedicion' }).includes('escanear'));
  assert.ok(!etiquetasTabs({ role: 'expedicion' }).includes('preparar'));
  assert.ok(!etiquetasTabs({ role: 'expedicion', overrides: { etiquetas: true } }).includes('preparar'), 'aunque tenga el permiso tildado');
  assert.ok(etiquetasTabs({ role: 'admin' }).includes('preparar'));
  assert.ok(etiquetasTabs(null).includes('preparar'), 'sin perfil (cuentas de antes) como siempre');
  assert.deepEqual(etiquetasTabs({ role: 'admin' }).slice(0, 3), ['escanear', 'pendientes', 'preparar']);
});

test('Histórico (01/12 16:15): lo ven administradores y depósito, nunca Expedición', () => {
  assert.ok(etiquetasTabs({ role: 'admin' }).includes('historico'));
  assert.ok(etiquetasTabs({ role: 'deposito' }).includes('historico'));
  assert.ok(!etiquetasTabs({ role: 'expedicion', overrides: { etiquetas: true, 'etiquetas.historico': true } }).includes('historico'));
});

test('Histórico: atajos, desde/hasta y totales', async () => {
  const { rangoHist, rangoValido, totalesHist } = await import('../src/logistica/historico-rango.mjs');
  const hoy = '2026-12-01'; // martes
  assert.deepEqual(rangoHist('hoy', hoy), [hoy, hoy]);
  assert.deepEqual(rangoHist('ayer', hoy), ['2026-11-30', '2026-11-30']);
  assert.deepEqual(rangoHist('semana', hoy), ['2026-11-30', hoy]);
  assert.deepEqual(rangoHist('pasada', hoy), ['2026-11-23', '2026-11-29']);
  assert.deepEqual(rangoHist('mes', hoy), ['2026-12-01', hoy]);
  assert.deepEqual(rangoHist('mespasado', hoy), ['2026-11-01', '2026-11-30']);
  assert.deepEqual(rangoHist('3meses', hoy), ['2026-09-02', hoy]);
  assert.deepEqual(rangoValido('2026-11-20', '2026-11-10', hoy), { desde: '2026-11-10', hasta: '2026-11-20', recortado: false }, 'se ordenan');
  assert.equal(rangoValido('2026-11-20', '2027-01-01', hoy).hasta, hoy, 'nunca después de hoy');
  assert.equal(rangoValido('2025-01-01', hoy, hoy).recortado, true);
  assert.deepEqual(totalesHist([{ total: { envios: 10, unidades: 15 } }, { total: { envios: 0, unidades: 0 } }, { total: { envios: 5, unidades: 6 } }]), { etiquetas: 15, unidades: 21, dias: 2, promedio: 7.5 });
});
