// Producción (7/12): lógica pura de src/produccion.mjs (tiempos, kit, plan por capacidad, receta y costos).
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_CONFIG, advance, boxFaces, canStart, clientMessage, computeRecipe, costUsdOf, demoData, dueTone, estimateAplicacion,
  isWorkday, kitStatus, layoutFace, mergeConfig, metrics, ordenRow, planSchedule, promiseDate, recipeSkus, simulateUrgent,
  stageDays, stagesOf, startPatch, totalDays, workdayAt, workdaysBetween,
} from '../src/produccion.mjs';

const config = mergeConfig(null);
const MONDAY = '2026-12-14';

test('días hábiles: saltea fines de semana y feriados de fecha fija', () => {
  assert.equal(isWorkday('2026-12-12'), false, 'sábado');
  assert.equal(isWorkday('2026-12-25'), false, 'Navidad');
  assert.equal(isWorkday(MONDAY), true);
  assert.equal(workdayAt(MONDAY, 4), '2026-12-18');
  assert.equal(workdayAt(MONDAY, 5), '2026-12-21');
  assert.equal(workdaysBetween(MONDAY, '2026-12-21'), 5);
});

test('config: lo guardado manda y lo inválido no rompe', () => {
  const merged = mergeConfig({ limiteParalelo: '5', recetas: { congelado: { espesorMm: '80' } }, placa: { largo: '2,4' }, politicas: [{ id: 'x', si: 'A', hacemos: 'B' }], basura: 1 });
  assert.equal(merged.limiteParalelo, 5);
  assert.equal(merged.recetas.congelado.espesorMm, 80);
  assert.equal(merged.recetas.fresco.espesorMm, 50, 'lo no tocado queda de fábrica');
  assert.equal(merged.placa.largo, 2.4);
  assert.equal(merged.politicas.length, 1);
  assert.ok(merged.vehiculos.length >= 8, 'presets de vehículos de fábrica');
  assert.equal(mergeConfig('roto').limiteParalelo, DEFAULT_CONFIG.limiteParalelo);
});

test('tiempos: congelado tarda más, el equipo de frío suma etapa solo si lo lleva', () => {
  const fresco = { tipo: 'carrozado', tamano: 'chico', frio: 'fresco' };
  const congelado = { ...fresco, frio: 'congelado' };
  assert.ok(stageDays(config, congelado, 'paneles') > stageDays(config, fresco, 'paneles'));
  assert.ok(!stagesOf(config, fresco).some((stage) => stage.id === 'frio'));
  assert.ok(stagesOf(config, { ...fresco, equipo_frio: true }).some((stage) => stage.id === 'frio'));
  const total = totalDays(config, fresco);
  assert.ok(total >= 7 && total <= 10, `utilitario chico ~7 a 10 días (dio ${total})`);
  assert.ok(totalDays(config, { ...fresco, tamano: 'grande' }) > total * 1.5);
});

test('kit completo: sin kit no arranca; un administrador sí, con motivo', () => {
  const orden = { id: 'a', tipo: 'carrozado', estado: 'espera', kit: { materiales: true, vehiculo: true } };
  assert.equal(kitStatus(orden, config).ok, false);
  assert.equal(canStart(orden, [], config).ok, false);
  assert.equal(canStart(orden, [], config, { isAdmin: true }).ok, false, 'sin motivo no');
  const conMotivo = canStart(orden, [], config, { isAdmin: true, motivo: 'Cliente grande, material llega mañana' });
  assert.equal(conMotivo.ok, true);
  assert.equal(conMotivo.override, true);
  const full = { ...orden, kit: Object.fromEntries(config.kit.carrozado.map((item) => [item.id, true])) };
  assert.equal(canStart(full, [], config).ok, true);
  const llenos = [1, 2, 3].map((n) => ({ id: `x${n}`, tipo: 'carrozado', estado: 'en_curso' }));
  assert.equal(canStart(full, llenos, config).ok, false, 'tope de 3');
  assert.equal(canStart({ ...full, tipo: 'aplicacion', kit: Object.fromEntries(config.kit.aplicacion.map((item) => [item.id, true])) }, llenos, config).ok, true, 'la aplicación usa su cuadrilla');
  const { patch, evento } = startPatch(full, config, { now: `${MONDAY}T12:00:00Z`, quien: 'ana' });
  assert.equal(patch.estado, 'en_curso');
  assert.equal(patch.etapa, 'recepcion');
  assert.equal(evento.tipo, 'arranque');
});

test('avanzar: si la etapa se pasó del estándar pide motivo; la última entrega', () => {
  const orden = { id: 'a', tipo: 'carrozado', tamano: 'chico', frio: 'fresco', estado: 'en_curso', etapa: 'paneles', etapa_desde: `${MONDAY}T11:00:00Z` };
  const late = advance(orden, config, { today: '2026-12-18', now: '2026-12-18T12:00:00Z' });
  assert.equal(late.needsReason, true);
  const ok = advance(orden, config, { today: '2026-12-18', now: '2026-12-18T12:00:00Z', motivo: 'falta-material', quien: 'ana' });
  assert.equal(ok.patch.etapa, 'montaje');
  assert.equal(ok.evento.motivo, 'falta-material');
  const onTime = advance(orden, config, { today: '2026-12-15', now: '2026-12-15T12:00:00Z' });
  assert.equal(onTime.evento.motivo, null);
  const last = advance({ ...orden, etapa: 'entrega' }, config, { today: MONDAY, now: `${MONDAY}T12:00:00Z` });
  assert.equal(last.patch.estado, 'terminado');
  assert.ok(advance({ ...orden, estado: 'espera' }, config).error);
});

test('plan por capacidad: con el tope lleno, el siguiente espera; un urgente muestra a quién atrasa', () => {
  const job = (n, extra = {}) => ({ id: `j${n}`, tipo: 'carrozado', tamano: 'chico', frio: 'fresco', estado: 'espera', created_at: `2026-12-0${n}`, ...extra });
  const ordenes = [job(1), job(2), job(3), job(4, { fecha_prometida: '2026-12-22' })];
  const rows = planSchedule(ordenes, config, MONDAY);
  const byId = Object.fromEntries(rows.map((row) => [row.id, row]));
  assert.equal(byId.j1.inicio, MONDAY);
  assert.equal(byId.j3.inicio, MONDAY);
  assert.ok(byId.j4.inicio > MONDAY, 'el cuarto espera a que se libere un lugar');
  assert.ok(byId.j4.atraso > 0, 'lo prometido para el 22/12 no llega');
  const promise = promiseDate(ordenes, config, MONDAY, { tipo: 'carrozado', tamano: 'chico', frio: 'fresco' });
  assert.ok(promise.fecha >= byId.j4.fin);
  assert.ok(promise.sugerida > promise.fecha, 'la fecha para prometer lleva colchón');
  const sim = simulateUrgent(ordenes, config, MONDAY, { tipo: 'carrozado', tamano: 'chico', frio: 'fresco' });
  assert.ok(sim.atrasa.some((row) => row.id === 'j3'), 'el urgente le saca el lugar al tercero');
  assert.ok(sim.fecha < byId.j4.fin);
  const later = planSchedule([job(1, { fecha_ingreso: '2026-12-21' })], config, MONDAY);
  assert.equal(later[0].inicio, '2026-12-21', 'no arranca antes de que llegue el vehículo');
});

test('semáforo de la fecha prometida', () => {
  assert.equal(dueTone({ estado: 'espera', fecha_prometida: '2026-12-31' }, MONDAY, '2026-12-22', config), 'green');
  assert.equal(dueTone({ estado: 'espera', fecha_prometida: '2026-12-16' }, MONDAY, '', config), 'amber');
  assert.equal(dueTone({ estado: 'espera', fecha_prometida: '2026-12-20' }, MONDAY, '2026-12-22', config), 'red', 'el plan dice que no llega');
  assert.equal(dueTone({ estado: 'espera' }, MONDAY, '', config), 'neutral');
});

test('acomodo de planchas por cara', () => {
  assert.deepEqual(layoutFace(2, 1, { largo: 2, ancho: 1 }), { enteras: 1, cortes: 0, piezas: 1 });
  assert.deepEqual(layoutFace(3, 1.2, { largo: 2, ancho: 1 }), { enteras: 0, cortes: 3, piezas: 3 }, 'mejor parada: 3 tiras de 1 × 1,2');
  const faces = boxFaces({ largo: 1.8, ancho: 1.2, alto: 1.2 });
  assert.equal(faces.length, 6);
  assert.equal(boxFaces({ largo: 1.8, ancho: 1.2, alto: 1.2, puertaLateral: true }).length, 7);
  assert.deepEqual(boxFaces({ largo: 0, ancho: 1, alto: 1 }), []);
});

test('receta: m², planchas, materiales, costos por SKU y a mano, margen', () => {
  const cfg = mergeConfig({ materialSkus: { planchas: 'pl-50', resina: 'RES-1' } });
  assert.deepEqual(recipeSkus(cfg), ['PL-50', 'RES-1']);
  const costs = { 'PL-50': { cost: 20, currency: 'USD' }, 'RES-1': { cost: 8000, currency: 'ARS' } };
  const fresco = computeRecipe({ largo: 1.8, ancho: 1.2, alto: 1.2 }, 'fresco', cfg, { costs, rate: 1000, venta: 2000, horas: 100 });
  assert.equal(fresco.areas.paredes, 5.76);
  assert.equal(fresco.total, 11.52);
  // Área con plancha = paredes + techo + piso + puertas (fresco) = 11,52 m²; con 10 % → 12,67 / 2 = 7 planchas de 2 m².
  assert.equal(fresco.planchas, 7);
  assert.ok(fresco.retazosM2 > 0);
  const byId = Object.fromEntries(fresco.items.map((item) => [item.id, item]));
  assert.equal(byId.planchas.costo, 140);
  assert.equal(byId.resina.unitario, 8, 'pesos ÷ dólar');
  assert.equal(byId.prfv.sinCosto, true);
  assert.ok(!byId.puerta, 'fresco no lleva puerta hermética');
  assert.equal(fresco.margen, round2(2000 - fresco.costo));
  assert.equal(fresco.horas, 100);
  const congelado = computeRecipe({ largo: 1.8, ancho: 1.2, alto: 1.2 }, 'congelado', cfg, { costs, rate: 0 });
  const cong = Object.fromEntries(congelado.items.map((item) => [item.id, item]));
  assert.equal(congelado.espesorMm, 100);
  assert.equal(cong.puerta.cantidad, 1);
  assert.ok(congelado.planchas < fresco.planchas, 'las puertas no llevan plancha en congelado');
  assert.equal(cong.resina.fuente, 'en pesos: falta el dólar');
  assert.ok(cong.fibra.cantidad > byId.fibra.cantidad, 'congelado: dos capas de fibra');
  const manual = computeRecipe({ largo: 1.8, ancho: 1.2, alto: 1.2 }, 'fresco', cfg, { costs, overrides: { cantidades: { planchas: '9' }, costos: { prfv: '12' } } });
  const m = Object.fromEntries(manual.items.map((item) => [item.id, item]));
  assert.equal(m.planchas.cantidad, 9);
  assert.equal(m.planchas.editada, true);
  assert.equal(m.prfv.fuente, 'a mano');
  assert.equal(m.prfv.costo, round2(12 * m.prfv.cantidad));
  assert.equal(computeRecipe({}, 'fresco', cfg), null);
  assert.equal(costUsdOf({ costo: 0, moneda: 'USD' }), null);
});

test('aplicación de espuma: kg y días por cuadrilla', () => {
  const est = estimateAplicacion({ m2: 420, espesorMm: 30 }, config);
  assert.equal(est.kg, Math.ceil(420 * 0.03 * 40 * 1.1));
  assert.ok(est.diasAplicacion >= 1);
  assert.equal(stageDays(config, { tipo: 'aplicacion', m2: 420, espesor_mm: 30 }, 'aplicacion'), est.diasAplicacion);
});

test('nuevo trabajo: valida y no deja prometer antes de lo realista sin motivo', () => {
  assert.match(ordenRow({}, config).error, /cliente/);
  assert.match(ordenRow({ cliente: 'X', tipo: 'carrozado' }, config).error, /vehículo/);
  assert.match(ordenRow({ cliente: 'X', tipo: 'aplicacion' }, config).error, /m²/);
  const base = { cliente: 'Lácteos', tipo: 'carrozado', vehiculo: 'Renault Kangoo', preset: 'kangoo', frio: 'fresco', largo: '1,8', ancho: '1,2', alto: '1,2' };
  assert.match(ordenRow({ ...base, fecha_prometida: '2026-12-15', fecha_calculada: '2026-12-22' }, config).error, /antes de la realista/);
  const { row } = ordenRow({ ...base, fecha_prometida: '2026-12-15', fecha_calculada: '2026-12-22', motivoPromesa: 'Lo pidió gerencia', receta: { cantidades: { planchas: 8 }, costos: {}, resultado: { costo: 100, costoM2: 9, sinCosto: 3, planchas: 8, horas: 50 } } }, config, { email: 'ana@x', now: '2026-12-14T10:00:00Z' });
  assert.equal(row.estado, 'espera');
  assert.equal(row.espesor_mm, 50);
  assert.equal(row.medidas.largo, 1.8);
  assert.equal(row.receta.cantidades.planchas, 8);
  assert.equal(row.receta.resultado.costo, 100);
  assert.match(row.notas, /Lo pidió gerencia/);
});

test('números: a tiempo, días por etapa y Pareto de motivos', () => {
  const { ordenes, eventos } = demoData(MONDAY, config);
  const data = metrics(ordenes, eventos, config);
  assert.equal(data.entregados, 2);
  assert.equal(data.aTiempoPct, 50);
  assert.equal(data.pareto[0].id, 'falta-material');
  assert.equal(data.pareto.at(-1).acumulado, 100);
  assert.ok(data.etapas.some((item) => item.id === 'piso'));
  assert.ok(ordenes.every((orden) => orden.ejemplo && /ejemplo/.test(orden.cliente)), 'los datos de prueba dicen «ejemplo»');
});

test('mensaje para el cliente: estado y fecha reales, avisa si se corre', () => {
  const orden = { tipo: 'carrozado', vehiculo: 'Kangoo', cliente: 'Juan Pérez', estado: 'en_curso', etapa: 'paneles', fecha_prometida: '2026-12-18' };
  const text = clientMessage(orden, config, { fechaCalculada: '2026-12-22', motivo: 'falta-material' });
  assert.match(text, /Hola Juan/);
  assert.match(text, /Paneles/);
  assert.match(text, /se corre del 18\/12\/2026 al 22\/12\/2026/);
  assert.doesNotMatch(clientMessage({ ...orden }, config, { fechaCalculada: '2026-12-16' }), /se corre/);
});

function round2(value) { return Math.round(value * 100) / 100; }
