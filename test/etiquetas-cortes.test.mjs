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
  assert.equal(r.tramo.envios, 1); // P3 llegó 13:00 → último tramo (hasta la colecta/Flex, sale hoy)
  assert.equal(r.despues.envios, 0);
});

test('Cortes: cerrado al pasar su franja o cuando se escaneó todo', () => {
  const llegadas = new Map([['A', ar('07:00').toISOString()]]);
  const r = cortesPorLlegada([esc('A', '08:10')], [8, 10, 12], ar('08:30'), [], llegadas);
  assert.equal(r.tarjetas[0].estado, 'cerrado'); // todo escaneado
  assert.equal(r.tarjetas[0].completo, true);
  const r2 = cortesPorLlegada([], [8, 10, 12], ar('10:05'), [{ id: 'P', date_created: ar('07:00').toISOString(), lines: [] }], new Map());
  // pasó la franja con 1 sin escanear: 7/12 (Felipe) esa etiqueta pasa al corte abierto (10:00) y el de las 8 lo avisa.
  assert.deepEqual([r2.tarjetas[0].estado, r2.tarjetas[0].pendientes, r2.tarjetas[0].pasaron], ['cerrado', 0, 1]);
  assert.equal(r2.tarjetas[1].estado, 'preparacion');
  assert.deepEqual([r2.tarjetas[1].pendientes, r2.tarjetas[1].arrastradas], [1, 1]);
});

test('Cortes (Diego 30/11): lo que llega entre el corte de las 12 y la Flex es el «último tramo» y sale hoy; después, mañana', async () => {
  const { cortesPorLlegada, historicoCortes, sumaHistorico, tramoDeLlegada } = await import('../src/logistica/tableroCortes.mjs');
  const T = (h) => '2026-11-30T' + h + ':00-03:00';
  const esc = [{ envio: '1', creado: T('08:30'), lineas: [{ qty: 2 }] }, { envio: '2', creado: T('12:40'), lineas: [{ qty: 1 }] }, { envio: '3', creado: T('15:00'), lineas: [{ qty: 1 }] }];
  const ll = new Map([['1', T('07:00')], ['2', T('12:20')], ['3', T('14:30')]]);
  const r = cortesPorLlegada(esc, [8, 10, 12], new Date(T('13:30')), [{ id: '9', date_created: T('13:10'), lines: [{ qty: 3 }] }], ll, { colecta: 13, flex: 14 });
  assert.equal(r.tramo.envios, 2); assert.equal(r.tramo.pendientes, 1); assert.equal(r.tramo.estado, 'preparacion');
  assert.equal(r.total.envios, 3); assert.equal(r.total.unidades, 6);
  assert.equal(r.despues.envios, 1);
  // sábado → primer corte del lunes
  assert.deepEqual(tramoDeLlegada(Date.parse('2026-11-28T10:00:00-03:00'), [8, 10, 12]), { fecha: '2026-11-30', tramo: 0 });
  const h = historicoCortes(esc.map((e) => ({ ...e, llegada: ll.get(e.envio) })), [8, 10, 12], { colecta: 13, flex: 14 }, '', '2026-11-30');
  assert.equal(h.length, 1); assert.equal(h[0].total.envios, 2); assert.equal(h[0].ultimo.envios, 1); assert.deepEqual(h[0].pct, [50, 0, 0]);
  assert.equal(sumaHistorico(h, [8, 10, 12]).total.unidades, 3);
});
