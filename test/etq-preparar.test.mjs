import test from 'node:test';
import assert from 'node:assert/strict';
import { conFamilias, conUbicacionSku, csvPreparar, ordenar, porPreparador, queFaltaPreparar, ubicacionDe, ubicacionesDe , esAtrasada, arrastreDesde } from '../src/logistica/preparar.mjs';

const ubic = ubicacionesDe({
  skus: { '3m-6001-1': { prep: 'jere', zona: 'p', pasillo: '1' }, 'SP-PU-750-1': { prep: 'FACU', zona: 'A', pasillo: '2' }, 'KT-PS-810ML-1': { prep: 'FACU' } },
  familias: [{ prefijo: 'KT-PS-', prep: 'JERE', zona: 'A', pasillo: '2' }, { prefijo: 'PG-', prep: 'NEYEN' }],
});

test('ubicación: el SKU manda sobre la familia, y lo que falta lo completa la familia', () => {
  assert.deepEqual(ubicacionDe('3M-6001-1', ubic), { prep: 'Jeremías', zona: 'P', pasillo: '1' });
  assert.deepEqual(ubicacionDe('KT-PS-810ML-1', ubic), { prep: 'Facundo', zona: 'A', pasillo: '2' }, 'preparador propio, zona y pasillo de la familia');
  assert.deepEqual(ubicacionDe('KT-PS-810ML-3', ubic), { prep: 'Jeremías', zona: 'A', pasillo: '2' });
  assert.deepEqual(ubicacionDe('PG-PM-PLATA-5G', ubic), { prep: 'Neyen', zona: '', pasillo: '' });
  assert.deepEqual(ubicacionDe('BLNE-20-1', ubic), { prep: '', zona: '', pasillo: '' });
});

test('qué falta preparar: hoy y atrasadas por SKU, sin lo escaneado, Full ni cancelado', () => {
  const envios = [
    { id: '1', date_created: '2026-12-01T09:00:00Z', lines: [{ sku: 'sp-pu-750-1', qty: 1, description: 'Espuma Fischer' }] },
    { id: '2', date_created: '2026-11-28T09:00:00Z', lines: [{ sku: 'SP-PU-750-1', qty: 22 }] },
    { id: '3', date_created: '2026-12-01T10:00:00Z', lines: [{ sku: '3M-6001-1', qty: 3, description: 'Cartucho 3M' }] },
    { id: '4', date_created: '2026-12-01T10:00:00Z', full: true, lines: [{ sku: '3M-6001-1', qty: 9 }] },
    { id: '5', date_created: '2026-12-01T10:00:00Z', lines: [{ sku: '3M-6001-1', qty: 5 }] },
    { id: '6', date_created: '2026-11-30T10:00:00Z', lines: [{ sku: '', item_id: 'MLA1', qty: 1 }] },
  ];
  const filas = queFaltaPreparar(envios, { hechos: new Set(['5']), hoy: '2026-12-01', ubic });
  assert.deepEqual(filas.map((f) => [f.sku, f.hoy, f.atrasadas, f.total, f.prep]), [
    ['3M-6001-1', 3, 0, 3, 'Jeremías'], ['SP-PU-750-1', 1, 22, 23, 'Facundo'], ['SIN SKU (MLA1)', 0, 1, 1, ''],
  ]);
  assert.equal(filas[1].producto, 'Espuma Fischer');
});

test('orden por zona y pasillo (sin ubicación al final) y grupos por preparador', () => {
  const filas = [
    { sku: 'A', zona: 'P', pasillo: '1', prep: 'JERE', total: 1 },
    { sku: 'B', zona: '', pasillo: '', prep: '', total: 9 },
    { sku: 'C', zona: 'A', pasillo: '10', prep: 'FACU', total: 2 },
    { sku: 'D', zona: 'A', pasillo: '2', prep: 'JERE', total: 3 },
  ];
  assert.deepEqual(ordenar(filas, 'ubicacion').map((f) => f.sku), ['D', 'C', 'A', 'B']);
  assert.equal(ordenar(filas, 'hoy'), filas);
  assert.deepEqual(porPreparador(filas).map((g) => [g.prep, g.total]), [['FACU', 2], ['JERE', 4], ['', 9]]);
});

test('CSV con las columnas de la planilla de Diego', () => {
  const csv = csvPreparar([{ sku: 'KT-1', producto: 'Kit; con "pistola"', hoy: 1, atrasadas: 2, total: 3, prep: 'JERE', zona: 'A', pasillo: '2' }]);
  const [cab, fila] = csv.replace('﻿', '').split('\n');
  assert.equal(cab, 'SKU;Producto;Hoy;Atrasadas;Total;PREPARADOR;ZONA;PASILLO');
  assert.equal(fila, 'KT-1;"Kit; con ""pistola""";1;2;3;JERE;A;2');
});

test('editar: guardar y borrar la ubicación de un SKU, y las familias', () => {
  let v = conUbicacionSku({}, 'bl-20lst-4-ne', { prep: 'juan', zona: '', pasillo: '' });
  assert.deepEqual(v.skus, { 'BL-20LST-4-NE': { prep: 'Juan', zona: '', pasillo: '' } }, 'JUAN = Juan Manuel = Juan (lista de operarios)');
  v = conUbicacionSku(v, 'BL-20LST-4-NE', { prep: '', zona: '', pasillo: '' });
  assert.deepEqual(v.skus, {});
  v = conFamilias(v, [{ prefijo: 'pg-', prep: 'neyen' }, { prefijo: '', prep: 'X' }]);
  assert.deepEqual(v.familias, [{ prefijo: 'PG-', prep: 'Neyen', zona: '', pasillo: '' }]);
});

test('orden de Diego: preparador → zona → pasillo (numérico, A-2 antes que A-10), lo que falta al final', () => {
  const filas = [
    { sku: 'S1', prep: 'NEYEN', zona: 'B', pasillo: '1', total: 1 },
    { sku: 'S2', prep: 'FACUNDO', zona: 'A', pasillo: '10', total: 1 },
    { sku: 'S3', prep: 'FACUNDO', zona: 'A', pasillo: '2', total: 1 },
    { sku: 'S4', prep: '', zona: 'A', pasillo: '1', total: 9 },
    { sku: 'S5', prep: 'FACUNDO', zona: '', pasillo: '', total: 5 },
    { sku: 'S6', prep: 'FACUNDO', zona: 'P', pasillo: '1', total: 1 },
  ];
  assert.deepEqual(ordenar(filas).map((f) => f.sku), ['S3', 'S2', 'S6', 'S5', 'S1', 'S4']);
  assert.equal(ubicacionesDe({ familias: [{ prefijo: 'bl', prep: 'juan' }] }).familias[0].prep, 'Juan');
});

test('2/12: los filtros de Qué falta preparar filtran de verdad (preparador, zona, texto) y ordenan', async () => {
  const { filtrarPreparar, opcionesFiltro, buscarPendientes } = await import('../src/logistica/preparar.mjs');
  const filas = [
    { sku: 'BLNE-20-1', producto: 'Balde negro 20 L', hoy: 2, atrasadas: 0, total: 2, prep: 'JEREMÍAS', zona: 'A', pasillo: '2' },
    { sku: 'SP-PU-750-1', producto: 'Espuma poliuretano', hoy: 1, atrasadas: 3, total: 4, prep: 'FACUNDO', zona: 'B', pasillo: '1' },
    { sku: 'PG-1', producto: 'Piso goma', hoy: 5, atrasadas: 0, total: 5, prep: '', zona: '', pasillo: '' },
  ];
  assert.deepEqual(filtrarPreparar(filas, { prep: 'FACUNDO' }).map((f) => f.sku), ['SP-PU-750-1']);
  assert.deepEqual(filtrarPreparar(filas, { prep: '-' }).map((f) => f.sku), ['PG-1']);
  assert.deepEqual(filtrarPreparar(filas, { zona: 'A' }).map((f) => f.sku), ['BLNE-20-1']);
  assert.deepEqual(filtrarPreparar(filas, { q: 'poliuretano' }).map((f) => f.sku), ['SP-PU-750-1']);
  assert.deepEqual(filtrarPreparar(filas, { q: 'blne' }).map((f) => f.sku), ['BLNE-20-1']);
  assert.deepEqual(opcionesFiltro(filas, 'prep'), { vals: ['FACUNDO', 'JEREMÍAS'], sinAsignar: true });
  assert.deepEqual(ordenar(filas, 'total').map((f) => f.sku), ['PG-1', 'SP-PU-750-1', 'BLNE-20-1']);
  assert.deepEqual(ordenar(filas, 'atrasadas')[0].sku, 'SP-PU-750-1');
  assert.deepEqual(ordenar(filas, 'sku').map((f) => f.sku), ['BLNE-20-1', 'PG-1', 'SP-PU-750-1']);
  const envios = [
    { id: '45000000001', account: 'POLIPLAST', lines: [{ sku: 'BLNE-20-1', qty: 1, item_id: 'MLA1' }] },
    { id: '45000000002', account: 'FOAM', lines: [{ sku: 'SP-PU-750-1', qty: 2 }] },
  ];
  const descs = { '45000000001': [{ sku: 'BLNE-20-1', qty: 1, description: 'Balde Plástico Negro 20 Litros' }] };
  assert.deepEqual(buscarPendientes(envios, 'balde plastico', descs).map((s) => s.id), ['45000000001']);
  assert.deepEqual(buscarPendientes(envios, 'sp-pu').map((s) => s.id), ['45000000002']);
  assert.deepEqual(buscarPendientes(envios, '0002').map((s) => s.id), ['45000000002']);
  assert.equal(buscarPendientes(envios, '  ').length, 2);
});

test('atrasada: lo que entró después del último corte del día hábil anterior es de hoy; con fecha límite manda ML', () => {
  const hoy = '2026-12-04'; // viernes
  assert.equal(esAtrasada({ date_created: '2026-12-03T22:53:00-03:00' }, hoy), false); // después de las 14 del jueves → corte de las 8
  assert.equal(esAtrasada({ date_created: '2026-12-03T14:01:00-03:00' }, hoy), false);
  assert.equal(esAtrasada({ date_created: '2026-12-03T11:13:00-03:00' }, hoy), true);
  assert.equal(esAtrasada({ date_created: '2026-12-03T11:13:00-03:00', dispatch_by: '2026-12-04T12:00:00-03:00' }, hoy), false); // ML da hasta hoy
  assert.equal(esAtrasada({ date_created: '2026-12-03T23:00:00-03:00', dispatch_by: '2026-12-03T21:00:00-03:00' }, hoy), true); // límite ayer
  // lunes: cuenta desde el viernes 14:00
  assert.equal(esAtrasada({ date_created: '2026-12-05T10:00:00-03:00' }, '2026-12-07'), false); // sábado
  assert.equal(esAtrasada({ date_created: '2026-12-04T15:00:00-03:00' }, '2026-12-07'), false); // viernes tarde
  assert.equal(esAtrasada({ date_created: '2026-12-04T09:00:00-03:00' }, '2026-12-07'), true);
  assert.equal(arrastreDesde('2026-12-07'), Date.parse('2026-12-04T14:00:00-03:00'));
});
