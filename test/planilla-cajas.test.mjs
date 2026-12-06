import test from 'node:test';
import assert from 'node:assert/strict';
import { acotarRango, armarPlanilla, diasDelRango, filasPlanilla, rangoDeMes, totalesPlanilla, MAX_DIAS } from '../src/planilla-cajas.mjs';
import { armarRendicion } from '../src/cierre-mostrador.mjs';

const cajas = [
  { id: 'r', nombre: 'Caja Resinplast MdP (pesos)', tipo: 'caja', moneda: 'ARS', activa: true },
  { id: 'i', nombre: 'Caja Imperpur', tipo: 'caja', moneda: 'ARS', activa: true },
  { id: 'd', nombre: 'Caja Resinplast MdP (dólares)', tipo: 'caja', moneda: 'USD', activa: true },
  { id: 'x', nombre: 'Banco', tipo: 'banco', moneda: 'ARS', activa: true },
];
const cierre = (caja_id, fecha, sistema, contado, extra = {}) => ({ caja_id, fecha, saldo_sistema: sistema, saldo_contado: contado, diferencia: contado - sistema, cerrado_por: 'u1', ...extra });

test('rangos: mes, tope de 31 días y fines de semana', () => {
  assert.deepEqual(rangoDeMes('2026-12'), { desde: '2026-12-01', hasta: '2026-12-31' });
  const a = acotarRango('2026-01-01', '2026-12-31', '2026-12-06');
  assert.equal(a.recortado, true);
  assert.equal(a.hasta, '2026-12-06');
  assert.equal(Math.round((Date.parse(a.hasta) - Date.parse(a.desde)) / 86400000) + 1, MAX_DIAS);
  assert.deepEqual(diasDelRango('2026-12-04', '2026-12-08'), ['2026-12-04', '2026-12-07', '2026-12-08']);
  assert.ok(diasDelRango('2026-12-04', '2026-12-08', new Set(['2026-12-05'])).includes('2026-12-05'));
});

test('una fila por día con las mismas cuentas que la rendición', () => {
  const cierres = [cierre('r', '2026-12-04', 1000, 1000), cierre('i', '2026-12-04', 500, 450), cierre('r', '2026-12-07', 200, 200)];
  const saldosPorDia = { '2026-12-07': [{ caja_id: 'i', apertura: 0, entradas: 80, salidas: 0, cierre: 80 }] };
  const p = armarPlanilla({ desde: '2026-12-04', hasta: '2026-12-07', cajas, cierres, saldosPorDia });
  assert.deepEqual(p.dias.map((d) => [d.fecha, d.estado]), [['2026-12-04', 'cerrado'], ['2026-12-07', 'parcial']]);
  const d4 = p.dias[0];
  const rend = armarRendicion({ fecha: '2026-12-04', cajas, saldos: [], cierres: cierres.slice(0, 2) });
  assert.equal(d4.sistema, rend.pesos.totalSistema);
  assert.equal(d4.fisico, 1450);
  assert.equal(d4.diferencia, -50);
  assert.equal(d4.resinplast, 1000);
  assert.equal(d4.imperpur, 500);
  assert.equal(p.dias[1].imperpur, 80); // sin cerrar: va el saldo del sistema
});

test('dólares aparte y totales sin mezclar monedas', () => {
  const cierres = [cierre('r', '2026-12-04', 1000, 1000), cierre('i', '2026-12-04', 0, 0), cierre('d', '2026-12-04', 100, 90)];
  const p = armarPlanilla({ desde: '2026-12-04', hasta: '2026-12-04', cajas, cierres });
  const t = p.totales;
  assert.equal(t.pesos.sistema, 1000);
  assert.equal(t.dolares.fisico, 90);
  assert.equal(t.dolares.diferencia, -10);
  assert.equal(t.pesos.diferencia, 0);
  assert.equal(t.cerrados, 1);
});

test('días sin cierre ni movimiento se ocultan; fin de semana con cierre aparece', () => {
  const p = armarPlanilla({ desde: '2026-12-04', hasta: '2026-12-08', cajas, cierres: [cierre('r', '2026-12-05', 10, 10), cierre('i', '2026-12-05', 0, 0)] });
  assert.deepEqual(p.dias.map((d) => d.fecha), ['2026-12-05']);
  assert.deepEqual(totalesPlanilla([]).pesos, { fisico: 0, sistema: 0, diferencia: 0, resinplast: 0, imperpur: 0 });
});

test('Excel: un bloque por día, sin título repetido', () => {
  const p = armarPlanilla({ desde: '2026-12-04', hasta: '2026-12-07', cajas, cierres: [cierre('r', '2026-12-04', 1, 1), cierre('i', '2026-12-04', 1, 1), cierre('r', '2026-12-07', 2, 2), cierre('i', '2026-12-07', 2, 2)] });
  const filas = filasPlanilla(p.dias, { desde: '2026-12-04', hasta: '2026-12-07' });
  assert.equal(filas.filter((f) => f.estilo === 'titulo').length, 1);
  assert.equal(filas.filter((f) => f.estilo === 'dia').length, 2);
  assert.ok(filas.some((f) => f.celdas[0] === 'Total sistema'));
});
