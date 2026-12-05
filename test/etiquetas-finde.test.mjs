// 5/12 (Felipe, sábado): los cortes son de lunes a viernes; lo que llega el fin de semana o un feriado va al primer corte
// del próximo día hábil. Antes un sábado mostraba los cortes de 8/10/12 «Cerrado con faltantes».
import test from 'node:test';
import assert from 'node:assert/strict';
import { cortesPorLlegada, diaDeCorte, proximoDiaDeCorte, diaDeCorteAnterior, tramoDeLlegada, historicoCortes, textoSinCorte, textoProximoCorte } from '../src/logistica/tableroCortes.mjs';

const T = (fecha, hhmm) => `${fecha}T${hhmm}:00-03:00`;
const D = (fecha, hhmm) => new Date(T(fecha, hhmm));
const CORTES = [8, 10, 12];
const DESP = { colecta: 13, flex: 14 };
const pend = (id, fecha, hhmm, qty = 1) => ({ id, date_created: T(fecha, hhmm), lines: [{ qty }] });
const esc = (envio, fecha, hhmm, qty = 1) => ({ envio, creado: D(fecha, hhmm).toISOString(), estado: 'preparado', lineas: [{ qty }] });

test('días con corte: lunes a viernes, menos feriados y lo que marca Diego', () => {
  assert.equal(diaDeCorte('2026-12-04'), true); // viernes
  assert.equal(diaDeCorte('2026-12-05'), false); // sábado
  assert.equal(diaDeCorte('2026-12-06'), false); // domingo
  assert.equal(diaDeCorte('2026-11-23', { feriados: ['2026-11-23'] }), false);
  assert.equal(diaDeCorte('2026-12-07', { feriados: [{ fecha: '2026-12-07', tipo: 'puente' }] }), true); // puente: hay corte salvo que Diego lo marque
  assert.equal(diaDeCorte('2026-12-08', { feriados: [{ fecha: '2026-12-08', tipo: 'inamovible' }] }), false);
  assert.equal(diaDeCorte('2026-12-09', { calendario: { '2026-12-09': 'sin' } }), false);
  assert.equal(diaDeCorte('2026-12-05', { calendario: { '2026-12-05': 'con' } }), true); // sábado con corte a pedido
  assert.equal(diaDeCorte('2026-11-23', { feriados: ['2026-11-23'], calendario: { '2026-11-23': 'con' } }), true);
  assert.equal(proximoDiaDeCorte('2026-12-05'), '2026-12-07');
  assert.equal(proximoDiaDeCorte('2026-11-20', { feriados: ['2026-11-23'] }), '2026-11-24');
  assert.equal(diaDeCorteAnterior('2026-12-07'), '2026-12-04');
});

test('sábado: sin tarjetas de corte, todo va al de las 08:00 del lunes', () => {
  const ahora = D('2026-12-05', '11:00');
  const pendientes = [
    pend('V1', '2026-12-04', '15:30', 2), // viernes después de la Flex
    pend('S1', '2026-12-05', '09:10', 3), // sábado
    pend('A1', '2026-12-04', '09:00', 1), // del viernes a la mañana, atrasada
  ];
  const escaneos = [esc('S2', '2026-12-05', '10:00', 4), esc('V0', '2026-12-04', '09:00')]; // V0 salió el viernes
  const llegadas = new Map([['S2', T('2026-12-05', '08:30')], ['V0', T('2026-12-04', '07:00')]]);
  const r = cortesPorLlegada(escaneos, CORTES, ahora, pendientes, llegadas, DESP);
  assert.deepEqual(r.tarjetas, []);
  assert.equal(r.tramo, null);
  assert.ok(r.sinCorte);
  assert.equal(r.sinCorte.motivo, 'sábado');
  assert.deepEqual([r.sinCorte.proximo.fecha, r.sinCorte.proximo.hora], ['2026-12-07', 8]);
  assert.deepEqual([r.sinCorte.envios, r.sinCorte.unidades, r.sinCorte.escaneadas, r.sinCorte.pendientes, r.sinCorte.atrasadas], [4, 10, 1, 3, 1]);
  assert.equal(r.sinCorte.texto.titulo, 'Hoy no hay cortes (sábado)');
  assert.equal(r.sinCorte.texto.detalle, 'Lo que llega hoy y mañana va al corte de las 08:00 del lunes 07/12.');
});

test('domingo: «lo que llega hoy» va al lunes 08:00', () => {
  const r = cortesPorLlegada([], CORTES, D('2026-12-06', '18:00'), [pend('D1', '2026-12-06', '17:00')], new Map(), DESP);
  assert.equal(r.sinCorte.motivo, 'domingo');
  assert.equal(r.sinCorte.envios, 1);
  assert.equal(r.sinCorte.texto.detalle, 'Lo que llega hoy va al corte de las 08:00 del lunes 07/12.');
});

test('lunes 08:00 junta lo del viernes después de la Flex y todo el fin de semana', () => {
  const ahora = D('2026-12-07', '08:30');
  const llegadas = new Map([['V2', T('2026-12-04', '16:00')], ['S3', T('2026-12-05', '12:00')], ['V9', T('2026-12-04', '11:00')]]);
  const escaneos = [
    esc('V2', '2026-12-04', '17:00'), // llegó viernes 16:00, preparado el viernes: es del lunes
    esc('S3', '2026-12-05', '12:30', 2), // preparado el sábado
    esc('V9', '2026-12-04', '11:30'), // salió el viernes: no cuenta
  ];
  const pendientes = [pend('D2', '2026-12-06', '20:00', 5), pend('L1', '2026-12-07', '07:50'), pend('L2', '2026-12-07', '09:00')];
  const r = cortesPorLlegada(escaneos, CORTES, ahora, pendientes, llegadas, DESP);
  assert.equal(r.sinCorte, null);
  const [c8, c10] = r.tarjetas;
  assert.deepEqual([c8.envios, c8.unidades, c8.escaneadas, c8.pendientes, c8.estado], [4, 9, 2, 2, 'preparacion']);
  assert.equal(c10.envios, 1);
});

test('feriado lunes: el viernes después de la Flex va al martes; el lunes muestra el aviso de feriado', () => {
  const dias = { feriados: ['2026-11-23'] };
  assert.deepEqual(tramoDeLlegada(Date.parse(T('2026-11-20', '15:00')), CORTES, DESP, dias), { fecha: '2026-11-24', tramo: 0 });
  assert.deepEqual(tramoDeLlegada(Date.parse(T('2026-11-23', '10:00')), CORTES, DESP, dias), { fecha: '2026-11-24', tramo: 0 });
  const lun = cortesPorLlegada([], CORTES, D('2026-11-23', '10:00'), [pend('X', '2026-11-23', '09:00')], new Map(), DESP, dias);
  assert.equal(lun.sinCorte.motivo, 'feriado');
  assert.equal(lun.sinCorte.texto.detalle, 'Lo que llega hoy va al corte de las 08:00 del martes 24/11.');
  // sábado 21/11 con feriado el lunes: el texto abarca tres días
  assert.equal(textoSinCorte('2026-11-21', dias, CORTES).detalle, 'Lo que llega desde hoy hasta el lunes 23/11 va al corte de las 08:00 del martes 24/11.');
  // martes: el corte de las 8 junta viernes tarde, fin de semana y feriado
  const mar = cortesPorLlegada([], CORTES, D('2026-11-24', '07:00'), [pend('A', '2026-11-20', '15:00'), pend('B', '2026-11-22', '10:00'), pend('C', '2026-11-23', '18:00')], new Map(), DESP, dias);
  assert.equal(mar.tarjetas[0].envios, 3);
  assert.equal(mar.tarjetas[0].estado, 'pendiente');
});

test('viernes después de la Flex: «van al primer corte del lunes»', () => {
  const r = cortesPorLlegada([], CORTES, D('2026-12-04', '16:00'), [pend('F', '2026-12-04', '15:00', 2)], new Map(), DESP);
  assert.deepEqual([r.despues.envios, r.despues.unidades], [1, 2]);
  assert.deepEqual([r.proximo.fecha, r.proximo.hora], ['2026-12-07', 8]);
  assert.equal(textoProximoCorte(r.proximo), 'el corte de las 08:00 del lunes 07/12');
  // con el lunes marcado sin corte por Diego, va al martes
  const r2 = cortesPorLlegada([], CORTES, D('2026-12-04', '16:00'), [], new Map(), DESP, { calendario: { '2026-12-07': 'sin' } });
  assert.equal(textoProximoCorte(r2.proximo), 'el corte de las 08:00 del martes 08/12');
});

test('sábado marcado «Con corte»: hay tarjetas como un día hábil', () => {
  const r = cortesPorLlegada([], CORTES, D('2026-12-05', '09:00'), [pend('S', '2026-12-05', '07:00')], new Map(), DESP, { calendario: { '2026-12-05': 'con' } });
  assert.equal(r.sinCorte, null);
  assert.equal(r.tarjetas[0].envios, 1);
});

test('histórico: lo del fin de semana y del feriado cuenta para el próximo día con corte', () => {
  const escaneos = [
    { envio: '1', creado: T('2026-11-21', '10:00'), llegada: T('2026-11-21', '09:00'), lineas: [{ qty: 1 }] },
    { envio: '2', creado: T('2026-11-23', '10:00'), lineas: [{ qty: 1 }] }, // sin hora de llegada, escaneado el feriado
  ];
  const h = historicoCortes(escaneos, CORTES, DESP, '', '', { feriados: ['2026-11-23'] });
  assert.equal(h.length, 1);
  assert.equal(h[0].fecha, '2026-11-24');
  assert.equal(h[0].cortes[0].envios, 2);
});
