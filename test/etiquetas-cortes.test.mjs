import test from 'node:test';
import assert from 'node:assert/strict';
import { cortesPorLlegada } from '../src/logistica/tableroCortes.mjs';

const ar = (hhmm, dia = '2026-12-01') => new Date(`${dia}T${hhmm}:00-03:00`);
const esc = (envio, hhmm, qty = 1) => ({ envio, creado: ar(hhmm).toISOString(), estado: 'preparado', lineas: [{ qty }] });

test('Cortes por hora de llegada (regla de Felipe): lo que llegó hasta las 8 es del corte de las 8 y se prepara de 8 a 10', () => {
  const llegadas = new Map([['A', ar('06:30', '2026-11-30').toISOString()], ['B', ar('07:50').toISOString()], ['C', ar('09:15').toISOString()]]);
  const escaneos = [esc('A', '08:05', 2), esc('B', '08:20'), esc('C', '10:30'), esc('X', '08:40', 3)]; // X sin hora de llegada: franja de las 8
  const pendientes = [{ id: 'P1', date_created: ar('07:59').toISOString(), lines: [{ qty: 4 }] }, { id: 'P2', date_created: ar('11:00').toISOString(), lines: [{ qty: 1 }] }, { id: 'P3', date_created: ar('13:00').toISOString(), lines: [] }];
  const r = cortesPorLlegada(escaneos, [8, 10, 12], ar('09:00'), pendientes, llegadas);
  const [c8, c10, c12] = r.tarjetas;
  assert.deepEqual([c8.envios, c8.unidades, c8.escaneadas, c8.pendientes, c8.estado], [4, 10, 3, 1, 'preparacion']);
  assert.deepEqual([c10.envios, c10.escaneadas, c10.estado], [1, 1, 'pendiente']); // C llegó 9:15 → corte 10 (se escaneó 10:30)
  assert.deepEqual([c12.envios, c12.pendientes, c12.estado], [1, 1, 'pendiente']);
  assert.equal(r.despues.envios, 1); // P3 llegó 13:00 → después del último corte
});

test('Cortes: cerrado al pasar su franja o cuando se escaneó todo', () => {
  const llegadas = new Map([['A', ar('07:00').toISOString()]]);
  const r = cortesPorLlegada([esc('A', '08:10')], [8, 10, 12], ar('08:30'), [], llegadas);
  assert.equal(r.tarjetas[0].estado, 'cerrado'); // todo escaneado
  assert.equal(r.tarjetas[0].completo, true);
  const r2 = cortesPorLlegada([], [8, 10, 12], ar('10:05'), [{ id: 'P', date_created: ar('07:00').toISOString(), lines: [] }], new Map());
  assert.deepEqual([r2.tarjetas[0].estado, r2.tarjetas[0].pendientes], ['cerrado', 1]); // pasó la franja con 1 sin escanear
  assert.equal(r2.tarjetas[1].estado, 'preparacion');
});
