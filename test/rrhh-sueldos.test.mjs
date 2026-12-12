// 07/12 · RRHH → Sueldos: estimado por persona (escala del CCT 797/22, paritarias, antigüedad, último recibo, cargas),
// totales por empresa sin exponer a nadie, primer día hábil y aguinaldo para la proyección de caja, y la pantalla.
import "./setup-dom.mjs"; // arma el DOM (jsdom) también si se corre este archivo solo: node --test <archivo>
import { test } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { render, waitFor, cleanup, fireEvent } from '@testing-library/react';
import { loadJsxModule } from './helpers/load-jsx.mjs';
import {
  agruparChicas, ajustePorRecibo, aniosAntiguedad, baseDelMes, cerradosDe, cleanConfig, cleanDatosLegajo, estimarLegajo, eventosSueldos,
  factorParitaria, habilHasta, mesAnterior, nominaDelMes, parseNumero, primerDiaHabil, resumenParaCaja, CONFIG_VACIA, hayConQueCalcular,
} from '../src/rrhh-sueldos.mjs';
import { readSueldos, sueldosParaCaja } from '../lib/rrhh-sueldos.mjs';

const CONFIG = cleanConfig({
  escala: [{ categoria: 'A', remunerativo: '1.000.000', noRemunerativo: '100.000' }, { categoria: 'B', remunerativo: 2000000, noRemunerativo: 0 }, { categoria: 'a', remunerativo: 5 }],
  escalaDesde: '2026-09',
  paritarias: [{ mes: '2026-09', pct: 50 }, { mes: '2026-10', pct: 10, aplica: 'ambos' }, { mes: '2026-11', pct: '5', aplica: 'remunerativo' }, { mes: 'mal', pct: 3 }],
  cargasPct: '25', antiguedadPct: 1,
});

test('números argentinos y configuración validada', () => {
  assert.equal(parseNumero('1.250.000,50'), 1250000.5);
  assert.equal(parseNumero('25%'), 25);
  assert.equal(parseNumero(''), null);
  assert.equal(parseNumero('-3'), null);
  assert.equal(CONFIG.escala.length, 2, 'categorías repetidas (sin importar mayúsculas) se descartan');
  assert.equal(CONFIG.escala[0].remunerativo, 1000000);
  assert.equal(CONFIG.paritarias.length, 3);
  assert.equal(CONFIG.aportesPct, 17);
  assert.equal(cleanConfig({}).cargasPct, null, 'sin valores inventados');
  assert.deepEqual(cleanConfig({}).escala, []);
  assert.equal(cleanDatosLegajo({ legajo_id: 'x', ultimo_periodo: '2026-13' }).ultimo_periodo, '');
});

test('paritarias acumuladas por parte, desde el mes de la escala', () => {
  // La de septiembre (= mes de la escala) ya está en los montos: no se suma.
  assert.equal(factorParitaria(CONFIG.paritarias, '2026-09', '2026-09', 'remunerativo'), 1);
  assert.ok(Math.abs(factorParitaria(CONFIG.paritarias, '2026-09', '2026-11', 'remunerativo') - 1.1 * 1.05) < 1e-9);
  assert.ok(Math.abs(factorParitaria(CONFIG.paritarias, '2026-09', '2026-11', 'no_remunerativo') - 1.1) < 1e-9);
});

test('antigüedad por años cumplidos al cierre del mes', () => {
  assert.equal(aniosAntiguedad({ ingreso_recibo: '2020-11-15' }, '2026-11'), 6);
  assert.equal(aniosAntiguedad({ ingreso_recibo: '2020-12-15' }, '2026-11'), 5);
  assert.equal(aniosAntiguedad({ ingreso_real: '2025-01-01' }, '2026-11'), 1);
  assert.equal(aniosAntiguedad({}, '2026-11'), 0);
});

test('estimado por persona: remunerativo y no remunerativo separados, cargas solo sobre lo remunerativo', () => {
  const legajo = { id: 'p1', nombre: 'Uno', razon_social: 'Poliocho Arg. SA', ingreso_recibo: '2024-01-10' };
  const fila = estimarLegajo(legajo, { categoria: 'A' }, CONFIG, '2026-11');
  assert.equal(fila.rem, 1155000); // 1.000.000 × 1,10 × 1,05
  assert.equal(fila.noRem, 110000); // 100.000 × 1,10
  assert.equal(fila.antig, 23100); // 2 años × 1 % del remunerativo
  assert.equal(fila.cargas, 294525); // 25 % de (1.155.000 + 23.100)
  assert.equal(fila.total, 1155000 + 110000 + 23100 + 294525);
  assert.equal(estimarLegajo(legajo, {}, CONFIG, '2026-11').falta, 'sin categoría ni sueldo a mano');
  assert.equal(estimarLegajo(legajo, { categoria: 'Z' }, CONFIG, '2026-11').falta, 'su categoría no tiene montos en la escala');
  const manual = estimarLegajo(legajo, { remunerativo_manual: 3000000 }, CONFIG, '2026-11');
  assert.equal(manual.fuente, 'manual');
  assert.equal(manual.total, 3750000, 'fuera de convenio: lo que cobra hoy + cargas, sin paritaria ni antigüedad');
});

test('aprende del último recibo: bruto o neto real contra lo estimado para ese mes', () => {
  const legajo = { id: 'p1', ingreso_recibo: '2026-01-01' };
  const base = baseDelMes(legajo, { categoria: 'B' }, CONFIG, '2026-10');
  assert.equal(base.rem, 2200000);
  const conBruto = ajustePorRecibo(legajo, { categoria: 'B' }, CONFIG, [{ periodo: '2026-10', tipo: 'mensual', bruto: 2420000 }]);
  assert.equal(Math.round(conBruto.factor * 100) / 100, 1.1);
  assert.equal(conBruto.ref.origen, 'recibo');
  // Solo neto, anotado a mano: neto estimado = 2.200.000 × 0,83 = 1.826.000.
  const conNeto = ajustePorRecibo(legajo, { categoria: 'B', ultimo_neto: 1826000, ultimo_periodo: '2026-10' }, CONFIG, []);
  assert.equal(Math.round(conNeto.factor * 1000) / 1000, 1);
  // Lo más nuevo manda (a mano de noviembre contra recibo de octubre).
  const nuevo = ajustePorRecibo(legajo, { categoria: 'B', ultimo_bruto: 1, ultimo_periodo: '2026-11' }, CONFIG, [{ periodo: '2026-10', bruto: 2420000 }]);
  assert.equal(nuevo.ref.origen, 'a mano');
  assert.equal(nuevo.raro, true, 'un ajuste absurdo se avisa');
  assert.equal(nuevo.factor, 0.5, 'y se topea');
});

test('nómina por empresa y grupos chicos juntos (fuera de RRHH ningún total es de una persona)', () => {
  const legajos = [
    { id: '1', razon_social: 'Grande SA' }, { id: '2', razon_social: 'Grande SA' }, { id: '3', razon_social: 'Grande SA' },
    { id: '4', razon_social: 'Chica SRL' }, { id: '5', razon_social: '' }, { id: '6', razon_social: 'Grande SA', estado: 'baja', baja_fecha: '2026-08-01' },
    { id: '7', razon_social: 'Grande SA', ingreso_recibo: '2027-01-01' },
  ];
  const datosLista = legajos.map((l) => ({ legajo_id: l.id, categoria: 'B' }));
  const nomina = nominaDelMes({ legajos, datosLista, config: CONFIG, mes: '2026-11' });
  assert.equal(nomina.total.personas, 5, 'sin la baja ni el que todavía no ingresó');
  assert.deepEqual(nomina.empresas.map((e) => [e.empresa, e.personas]), [['Grande SA', 3], ['Chica SRL', 1], ['Sin razón social', 1]]);
  const grupos = agruparChicas(nomina.empresas);
  assert.deepEqual(grupos.map((e) => [e.empresa, e.personas]), [['Grande SA y otras', 5]]);
  assert.equal(grupos[0].total, nomina.total.total);
  assert.deepEqual(agruparChicas([{ empresa: 'A', personas: 3, total: 1 }, { empresa: 'B', personas: 2, total: 1 }, { empresa: 'C', personas: 1, total: 1 }]).map((e) => e.empresa), ['A', 'Otras empresas']);
});

test('primer día hábil (sin fines de semana ni feriados) y aguinaldo hasta el 30/6 y el 18/12', () => {
  const cerrados = cerradosDe([{ fecha: '2027-01-01', tipo: 'inamovible' }, { fecha: '2026-12-07', tipo: 'puente' }]);
  assert.equal(primerDiaHabil('2027-01', cerrados), '2027-01-04');
  assert.equal(primerDiaHabil('2026-12', cerrados), '2026-12-01');
  assert.equal(primerDiaHabil('2027-02', cerrados), '2027-02-01');
  assert.equal(habilHasta('2027-06-30', cerrados), '2027-06-30');
  assert.equal(habilHasta('2027-12-18', cerrados), '2027-12-17', 'el 18/12/2027 es sábado');
  assert.equal(mesAnterior('2027-01'), '2026-12');
});

test('eventos para la caja: total por empresa el primer día hábil (sueldo del mes anterior) y el aguinaldo', () => {
  const legajos = [1, 2, 3].map((i) => ({ id: String(i), razon_social: 'Grande SA', ingreso_recibo: '2026-06-01' }));
  const datosLista = legajos.map((l) => ({ legajo_id: l.id, categoria: 'B' }));
  const { eventos, proximo, nominas } = eventosSueldos({ legajos, datosLista, config: CONFIG, today: '2026-12-09', hasta: '2027-03-07', feriados: [{ fecha: '2027-01-01', tipo: 'inamovible' }] });
  const fechas = eventos.map((e) => e.fecha);
  assert.deepEqual(fechas, ['2026-12-18', '2027-01-04', '2027-02-01', '2027-03-01']);
  assert.ok(eventos.every((e) => e.origen === 'sueldos' && e.moneda === 'ARS' && !('legajo_id' in e)));
  assert.match(eventos[1].texto, /Sueldos de diciembre 2026 · Grande SA \(3 personas\)/);
  const sac = eventos[0];
  assert.match(sac.texto, /Aguinaldo/);
  // SAC = mitad de lo remunerativo (2.200.000 × 1,05 = 2.310.000 → 1.155.000) + 25 % de cargas, por 3.
  assert.equal(sac.monto, Math.round(1155000 * 1.25 * 3 * 100) / 100);
  assert.equal(proximo.fecha, '2027-01-04');
  assert.equal(nominas.length, 3);
  const resumen = resumenParaCaja({ eventos, proximo, nominas }, { configurada: true, legajos: 3 });
  assert.equal(resumen.proximo.empresas[0].empresa, 'Grande SA');
  assert.ok(!JSON.stringify(resumen).includes('legajo_id'));
  // Sin aguinaldo.
  assert.equal(eventosSueldos({ legajos, datosLista, config: { ...CONFIG, sac: false }, today: '2026-12-09', hasta: '2027-03-07' }).eventos.length, 3);
  assert.equal(hayConQueCalcular(CONFIG_VACIA, []), false);
  assert.equal(hayConQueCalcular(CONFIG_VACIA, [{ remunerativo_manual: 1 }]), true);
});

// --- Servidor ---
const jsonResponse = (body, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => body, text: async () => JSON.stringify(body), headers: { get: () => null } });

test('servidor: sin la tabla avisa; con datos devuelve solo totales por empresa', async () => {
  const missingStore = { select: async () => { throw new Error('{"code":"PGRST205","message":"Could not find the table"}'); } };
  assert.deepEqual(await readSueldos(missingStore), { missing: true });
  const none = await sueldosParaCaja(missingStore, async () => jsonResponse([]), { today: '2026-12-09', hasta: '2027-03-07' });
  assert.equal(none.resumen.missing, true);
  assert.deepEqual(none.eventos, []);

  const rows = {
    rrhh_sueldos_config: [{ id: 'principal', datos: { escala: [{ categoria: 'B', remunerativo: 1000, noRemunerativo: 0 }], cargasPct: 20 } }],
    rrhh_sueldo_legajo: ['1', '2', '3'].map((id) => ({ legajo_id: id, categoria: 'B' })),
    rrhh_legajos: ['1', '2', '3'].map((id) => ({ id, razon_social: 'Grande SA', estado: 'activo' })),
    rrhh_recibos: [],
  };
  const store = { select: async (path) => rows[path.split('?')[0]] || [] };
  const out = await sueldosParaCaja(store, async () => jsonResponse([]), { today: '2026-12-09', hasta: '2027-03-07' });
  const enero = out.eventos.find((e) => e.fecha.startsWith('2027-01'));
  assert.equal(enero.monto, 3600);
  assert.ok(out.eventos.every((e) => !String(e.texto).includes('Uno')));
  assert.equal(out.resumen.configurada, true);
});

// --- Pantalla ---
const { RrhhSueldos } = await loadJsxModule('src/RrhhSueldos.jsx');

test('pantalla: sin la tabla avisa y permite ver un ejemplo marcado «ejemplo»', async () => {
  const legajos = [{ id: 'a', nombre: 'Ana', razon_social: 'Grande SA', estado: 'activo' }, { id: 'b', nombre: 'Beto', razon_social: 'Grande SA', estado: 'activo' }];
  const view = render(React.createElement(RrhhSueldos, { supabase: null, legajos, hoy: '2026-12-09', feriadosLista: [] }));
  assert.ok(view.container.textContent.includes('20261207_rrhh_sueldos.sql'));
  const boton = [...view.container.querySelectorAll('button')].find((b) => b.textContent === 'Ver un ejemplo');
  fireEvent.click(boton);
  await waitFor(() => assert.ok(view.container.querySelector('.rrhh-sueldos-tag')));
  assert.ok(view.container.textContent.includes('Ana'));
  assert.ok(view.container.textContent.includes('Costo empresa'));
  assert.ok(view.container.textContent.includes('ejemplo'));
  cleanup();
});

test('6/12 Felipe: en Sueldos solo los activos (un dado de baja no cobra, ni con fecha de baja este mes)', async () => {
  const { cobraEnMes } = await import('../src/rrhh-sueldos.mjs');
  assert.equal(cobraEnMes({ estado: 'baja', baja_fecha: '2026-12-05' }, '2026-12'), false);
  assert.equal(cobraEnMes({ estado: 'activo' }, '2026-12'), true);
});
