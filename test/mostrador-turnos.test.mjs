// 11/12: turnos de Imperpur en Mostrador (mismos trabajos de Producción), trabajos viejos y «lapicito».
import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeConfig, planSchedule } from '../src/produccion.mjs';
import {
  filterTurnos, imperpurJobs, jobLines, jobText, monthWeeks, shiftMonth, turnoDates, turnoFromObra, turnoOf, turnoRow, turnosFrom, turnosOn, weekOf,
} from '../src/mostrador-turnos.mjs';
import { newLine } from '../src/obra-quote.mjs';
import { addToCart, asPriced, cartFromOrder, manualDiff, orderLines, pricedCart, setManualPrice } from '../src/mostrador.mjs';

const config = mergeConfig(null);
const TODAY = '2026-12-14'; // lunes

const job = (extra) => ({ id: 'a', numero: 7, tipo: 'carrozado', cliente: 'Lácteos Sur', vehiculo: 'Renault Kangoo', frio: 'fresco', estado: 'espera', prioridad: 'normal', created_at: '2026-12-01T10:00:00Z', ...extra });

test('turno: va desde que recibe la camioneta hasta que termina, con su estado', () => {
  const t = turnoOf(job({ fecha_ingreso: '2026-12-16', fecha_prometida: '2026-12-28' }), null, config, TODAY);
  assert.equal(t.start, '2026-12-16');
  assert.equal(t.end, '2026-12-28');
  assert.equal(t.estado, 'enFecha');
  assert.match(t.paso, /Recibe la camioneta el 16\/12/);
  const late = turnoOf(job({ fecha_ingreso: '2026-12-01', fecha_prometida: '2026-12-10', estado: 'en_curso', etapa: 'corte' }), null, config, TODAY);
  assert.equal(late.estado, 'atrasado');
  assert.match(late.paso, /En producción/);
  const done = turnoOf(job({ fecha_ingreso: '2026-12-01', fecha_prometida: '2026-12-10', estado: 'terminado', entregado_at: '2026-12-09T15:00:00Z' }), null, config, TODAY);
  assert.equal(done.estado, 'terminado');
  assert.equal(done.end, '2026-12-09');
  const sinFin = turnoOf(job({ fecha_ingreso: '2026-12-15' }), null, config, TODAY);
  assert.equal(sinFin.estado, 'sinFecha');
  assert.ok(sinFin.end >= sinFin.start, 'nunca termina antes de empezar');
});

test('turno: el plan de Producción avisa si el taller no llega a la fecha', () => {
  const ordenes = [job({ id: 'b', fecha_ingreso: TODAY, fecha_prometida: '2026-12-15' })];
  const plan = planSchedule(ordenes, config, TODAY);
  const [t] = turnosFrom(ordenes, plan, config, TODAY);
  assert.equal(t.estado, 'atrasado');
  assert.equal(t.atrasoPlan, true);
});

test('filtros y días del calendario', () => {
  const ordenes = [
    job({ id: '1', fecha_ingreso: '2026-12-15', fecha_prometida: '2026-12-18' }),
    job({ id: '2', tipo: 'aplicacion', cliente: 'Galpón Ruiz', vehiculo: null, m2: 300, fecha_ingreso: '2026-12-17', fecha_prometida: '2026-12-18' }),
    job({ id: '3', estado: 'terminado', fecha_ingreso: '2026-12-01', fecha_prometida: '2026-12-05', entregado_at: '2026-12-05' }),
    job({ id: '4', estado: 'cancelado', fecha_ingreso: '2026-12-15' }),
  ];
  const all = turnosFrom(ordenes, [], config, TODAY);
  assert.deepEqual(filterTurnos(all).map((t) => t.id).sort(), ['1', '2']);
  assert.deepEqual(filterTurnos(all, { estado: 'terminado' }).map((t) => t.id), ['3']);
  assert.deepEqual(filterTurnos(all, { estado: 'todos', tipo: 'aplicacion' }).map((t) => t.id), ['2']);
  assert.deepEqual(filterTurnos(all, { texto: 'galpon' }).map((t) => t.id), ['2']);
  assert.deepEqual(turnosOn(filterTurnos(all), '2026-12-17').map((t) => t.id).sort(), ['1', '2']);
});

test('calendario: semanas de lunes a domingo y cambio de mes', () => {
  const weeks = monthWeeks('2026-12');
  assert.equal(weeks[0][0], '2026-11-30');
  assert.ok(weeks.every((week) => week.length === 7));
  assert.ok(weeks.at(-1).includes('2026-12-31'));
  assert.equal(weekOf('2026-12-17')[0], '2026-12-14');
  assert.equal(shiftMonth('2026-12', 1), '2027-01');
  assert.equal(shiftMonth('2026-01', -1), '2025-12');
});

test('cargar turno: mismas reglas que Producción y fechas coherentes', () => {
  assert.match(turnoDates({ inicio: '2026-12-20', fin: '2026-12-18' }).error, /antes/);
  assert.match(turnoDates({}).error, /Falta/);
  const ok = turnoRow({ tipo: 'carrozado', cliente: 'Lácteos Sur', vehiculo: 'Renault Kangoo', frio: 'fresco', fecha_ingreso: '2026-12-16', fecha_prometida: '2026-12-30', origen: 'Presupuesto de obra P-1' }, config, { email: 'ezequiel@grupopoliplast.com.ar', now: '2026-12-14T12:00:00Z' });
  assert.ok(ok.row, ok.error);
  assert.equal(ok.row.estado, 'espera');
  assert.equal(ok.row.fecha_ingreso, '2026-12-16');
  assert.equal(ok.row.fecha_prometida, '2026-12-30');
  assert.equal(ok.row.tamano, 'chico', 'el vehículo de la lista da el tamaño');
  assert.match(ok.row.notas, /P-1/);
  assert.match(turnoRow({ tipo: 'carrozado', cliente: 'X', fecha_ingreso: '2026-12-16' }, config).error, /vehículo/);
  assert.match(turnoRow({ tipo: 'aplicacion', cliente: 'X', fecha_ingreso: '2026-12-16' }, config).error, /m²/);
});

test('del presupuesto de obra al turno: sin consumos, con monto sin IVA', () => {
  const draft = turnoFromObra({ tipo: 'carrozado', client: 'Lácteos Sur', cuit: '30-71234567-8', input: { frio: 'congelado' }, vehiculoLabel: 'Renault Kangoo', net: 5123.456, number: 'P-9' });
  assert.equal(draft.tipo, 'carrozado');
  assert.equal(draft.cliente_cuit, '30712345678');
  assert.equal(draft.frio, 'congelado');
  assert.equal(draft.monto, '5123.46');
  assert.equal(turnoFromObra({ tipo: 'espuma', input: { m2: 200 } }).tipo, 'aplicacion');
  assert.equal(turnoFromObra({ tipo: 'poliurea' }), null);
});

test('trabajos viejos: Imperpur 0010 o renglones de obra; repetir los pasa al presupuesto', () => {
  const invoices = [
    { id: 1, tipo: 'FCA', numero: '0011-1', pv: '0011', fecha: '2026-11-01', company: 'POLIPLAST', lines: [{ code: 'R-11', name: 'Resina R-11', qty: 5, usd: 50, unitUsd: 10 }] },
    { id: 2, tipo: 'FCA', numero: '0010-5', pv: '0010', fecha: '2026-06-01', company: 'FOAMFACTORY', lines: [{ code: 'CARR', name: 'Carrozado Kangoo fresco', qty: 1, usd: 4000, unitUsd: 4000 }] },
    { id: 3, tipo: 'FCB', numero: '0006-9', pv: '0006', fecha: '2026-09-01', company: 'POLIPLAST', lines: [{ code: '', name: 'Aplicación de poliurea 120 m2', qty: 1, usd: 2000, unitUsd: 2000 }, { code: 'X', name: 'Flete', qty: 1, usd: 10, unitUsd: 10 }] },
  ];
  const jobs = imperpurJobs(invoices);
  assert.deepEqual(jobs.map((j) => j.id), [3, 2], 'sin la de Resinplast, la más nueva primero');
  assert.equal(jobs[0].obra.length, 1, 'solo los renglones de obra');
  assert.match(jobText(jobs[1]), /Carrozado Kangoo/);
  const lines = jobLines(jobs[1], newLine);
  assert.equal(lines[0].base, 4000);
  assert.equal(lines[0].currency, 'USD');
  assert.match(lines[0].note, /revisalo/);
});

test('lapicito: precio cambiado queda marcado con el de lista y vuelve al de lista', () => {
  const rows = [{ list: 'minorista', wholesale: false, from: 1, to: null, gross: 121, net: 100, vat: 21, currency: 'USD' }];
  let cart = addToCart([], { key: 'v1', variant_id: 'v1', sku: 'R-11', name: 'Resina', rows }, 2);
  cart = setManualPrice(cart, 'v1', '108,90');
  const [line] = pricedCart(cart, 'minorista');
  assert.equal(line.row.gross, 108.9);
  assert.equal(Math.round(line.row.net * 100) / 100, 90);
  assert.equal(line.row.manual, true);
  assert.equal(line.row.listGross, 121);
  assert.equal(manualDiff(line.row), -10);
  const [saved] = orderLines([line]);
  assert.equal(saved.manual, true);
  assert.equal(saved.list_gross, 121);
  assert.equal(asPriced([saved])[0].row.manual, true);
  const [restored] = pricedCart(cartFromOrder({ lineas: [saved] }), 'minorista');
  assert.equal(restored.row.gross, 108.9, 'al editar el pedido se conserva el precio cambiado');
  const [back] = pricedCart(setManualPrice(cart, 'v1', ''), 'minorista');
  assert.equal(back.row.gross, 121);
  assert.equal(back.row.manual, undefined);
  assert.equal(orderLines([back])[0].manual, undefined, 'sin precio a mano no agrega campos');
});
