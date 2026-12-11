// 11/12 (Felipe): Cobros más simple. Recibos + Historial + Cruce con el diario en una pestaña, numeración correlativa
// editable, cajas en una tarjeta con sus dos monedas, total de las cajas, relación con el diario y sin Enlaces.
import test from 'node:test';
import assert from 'node:assert/strict';
import { COBROS_LEGADO, COBROS_SOLO_DUENO, COBROS_TABS, agruparCajasPorMoneda, nombreSinMoneda, proximoNumeroRecibo, totalesPorMoneda } from '../src/cobros-logic.mjs';
import { COBROS_GROUPS, RECIBOS_TABS } from '../src/screen-tabs.mjs';
import { SUBMODULES } from '../src/poliplast-app-plan.mjs';
import { cobrosTabGuardada, cobrosTabPermitida } from '../src/cobros-tabs.mjs';
import { pagosParaBuscar, relacionDiario } from '../src/cobros-diario-link.mjs';

test('cobros: una sola pestaña de recibos, sin Enlaces, y Entrenamiento/Diagnóstico fuera de «Qué ve»', () => {
  const ids = COBROS_TABS.map(([id]) => id);
  for (const fuera of ['historial', 'diario', 'enlaces', 'entrenamiento', 'diagnostico']) assert.ok(!ids.includes(fuera), fuera);
  assert.ok(!SUBMODULES.recibos.includes('Entrenamiento') && !SUBMODULES.recibos.includes('Diagnóstico'));
  assert.ok(SUBMODULES.recibos.includes('Recibos y diario'));
  assert.deepEqual(COBROS_SOLO_DUENO.map(([id]) => id), ['entrenamiento', 'diagnostico']);
  // Cada pestaña está en un grupo y ningún grupo apunta a una pestaña que ya no existe.
  const enGrupos = COBROS_GROUPS.flatMap((g) => g.ids);
  for (const t of RECIBOS_TABS) assert.ok(enGrupos.includes(t.id), t.id);
  for (const id of enGrupos) assert.ok(ids.includes(id) || COBROS_SOLO_DUENO.some(([d]) => d === id), id);
  assert.equal(cobrosTabGuardada('historial'), 'recibos');
  assert.equal(cobrosTabGuardada('diario'), 'recibos');
  assert.equal(cobrosTabGuardada('cheques'), 'cheques');
});

test('cobros: quien veía alguna de las 3 pestañas viejas ve «Recibos y diario»', () => {
  const label = 'Recibos y diario';
  assert.deepEqual(COBROS_LEGADO.recibos, ['Recibos emitidos', 'Historial de cobranzas', 'Cruce con el diario']);
  // Sin nada tocado: la ve (como antes veía las 3).
  assert.equal(cobrosTabPermitida({ role: 'administrativo', overrides: {} }, 'recibos', label), true);
  // Le habían sacado las 3 viejas: no la ve.
  const sinLasTres = { role: 'administrativo', overrides: { 'recibos.recibos-emitidos': false, 'recibos.historial-de-cobranzas': false, 'recibos.cruce-con-el-diario': false } };
  assert.equal(cobrosTabPermitida(sinLasTres, 'recibos', label), false);
  // Le habían sacado solo una: la sigue viendo.
  assert.equal(cobrosTabPermitida({ role: 'administrativo', overrides: { 'recibos.recibos-emitidos': false } }, 'recibos', label), true);
  // Si un administrador toca la nueva, manda la nueva.
  assert.equal(cobrosTabPermitida({ ...sinLasTres, overrides: { ...sinLasTres.overrides, 'recibos.recibos-y-diario': true } }, 'recibos', label), true);
  assert.equal(cobrosTabPermitida({ role: 'administrativo', overrides: { 'recibos.recibos-y-diario': false } }, 'recibos', label), false);
  assert.equal(cobrosTabPermitida(null, 'recibos', label), true);
});

test('cobros: el número de recibo que sigue es el mayor usado + 1 en el punto de venta del último', () => {
  assert.equal(proximoNumeroRecibo(['0006-00001234', '0006-00001240', '0006-00001239']), '0006-00001241');
  // Un recibo hecho a mano con número más alto: la numeración sigue desde ese.
  assert.equal(proximoNumeroRecibo(['0006-00001241', '0006-00001300', '0006-00001240']), '0006-00001301');
  // Otro punto de venta viejo no cuenta.
  assert.equal(proximoNumeroRecibo(['0007-00000010', '0006-00009999']), '0007-00000011');
  assert.equal(proximoNumeroRecibo(['6069', '6070']), '6071');
  assert.equal(proximoNumeroRecibo(['', null, 'sin número']), '');
});

test('cobros: cajas de efectivo en una tarjeta con sus dos monedas; pesos y dólares nunca se suman', () => {
  const cajas = [
    { id: 'r-ars', nombre: 'Caja Resinplast MdP (pesos)', tipo: 'caja', moneda: 'ARS', unidad_id: 'P', saldo: 100 },
    { id: 'i-ars', nombre: 'Caja Imperpur MdP', tipo: 'caja', moneda: 'ARS', unidad_id: 'F', saldo: 50 },
    { id: 'r-usd', nombre: 'Caja Resinplast MdP (dólares)', tipo: 'caja', moneda: 'USD', unidad_id: 'P', saldo: 20 },
    { id: 'b', nombre: 'Banco Galicia (pesos)', tipo: 'banco', moneda: 'ARS', unidad_id: 'P', saldo: 1000 },
  ];
  const g = agruparCajasPorMoneda(cajas);
  assert.deepEqual(g.map((x) => [x.nombre, x.cajas.map((c) => c.id)]), [['Caja Resinplast MdP', ['r-ars', 'r-usd']], ['Caja Imperpur MdP', ['i-ars']], ['Banco Galicia (pesos)', ['b']]]);
  assert.equal(nombreSinMoneda('Caja X (USD)'), 'Caja X');
  const t = totalesPorMoneda(cajas.filter((c) => c.tipo === 'caja'));
  assert.deepEqual(t, { ARS: 150, USD: 20, hayUsd: true });
});

test('cobros: relación de cada pago con el diario', () => {
  const pago = { id: 'p1', referencia: '3410', importe: 1000, cheques: [] };
  assert.equal(relacionDiario(pago, [], { leido: false }).estado, 'sin-leer');
  assert.equal(relacionDiario(pago, []).estado, 'no-esta');
  assert.equal(relacionDiario({ id: 'p2', referencia: '', cheques: [] }, []).estado, 'sin-nro');
  const hit = { fuente: 'real', fila: 5501, fecha: '2026-10-16', recibo: '6069' };
  const esta = relacionDiario(pago, [hit], { nroRecibo: '0006-00006069' });
  assert.equal(esta.estado, 'esta');
  assert.match(esta.texto, /fila 5501 del 16\/10, recibo 6069/);
  assert.equal(relacionDiario(pago, [hit], { nroRecibo: '0006-00006070' }).estado, 'otro-recibo');
  // Al servidor solo viaja lo justo para buscar (sin datos del cliente).
  assert.deepEqual(pagosParaBuscar([{ id: 'x', referencia: '1', importe: 5, moneda: 'USD', importe_ars: 7000, cliente: { razon_social: 'Y' }, cheques: [{ nro: '9', importe: 1, banco: 'z' }] }]), [{ id: 'x', referencia: '1', importe: 7000, cheques: [{ nro: '9', importe: 1 }] }]);
});
