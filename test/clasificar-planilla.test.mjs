import test from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import { compararPlanilla, excelPlanilla, filasPlanilla, gruposUbicacion, leerCsv, leerExcel } from '../src/clasificar-planilla.mjs';

// 10/12 (Diego): clasificar en masa con una planilla que se baja, se completa y se sube.
const rows = [{ sku: 'BL-20L', name: 'Balde 20 L' }, { sku: 'R-29', name: 'Resina R29' }];
const config = new Map([['BL-20L', { um: 'Balde', presentacion: '20 L', conteo: true, stock_minimo: 5 }]]);
const ubicDe = (sku) => (sku === 'BL-20L' ? { zona: 'A', pasillo: '1', prep: '' } : {});

test('planilla: baja lo cargado y al subirla solo cambia lo distinto (vacío no borra)', async () => {
  const m = filasPlanilla(rows, config, ubicDe);
  assert.equal(m[0][0], 'SKU');
  assert.deepEqual(m[1].slice(0, 4), ['BL-20L', 'Balde 20 L', 'Balde', '20 L']);
  const buf = await excelPlanilla(m, ExcelJS);
  const leida = await leerExcel(buf, ExcelJS);
  assert.equal(leida.length, 3);
  // Diego completa: R-29 en Bidón 1 kg, dosificado sí, zona B; BL-20L queda igual salvo el mínimo.
  const t = leida[0];
  const fila = (sku, cambios) => t.map((titulo, i) => (titulo in cambios ? cambios[titulo] : (sku === 'BL-20L' ? leida[1][i] : i === 0 ? sku : '')));
  const subida = [t, fila('BL-20L', { 'Stock mínimo': '8' }), fila('R-29', { Unidad: 'bidon', Presentación: '1 kg', 'Se dosifica': 'si', Zona: 'B' })];
  const r = compararPlanilla(subida, rows, config, ubicDe);
  assert.equal(r.errores.length, 0);
  assert.equal(r.cambios.length, 2);
  assert.deepEqual(r.cambios[0].cambio, { stock_minimo: 8 });
  assert.deepEqual(r.cambios[1].cambio, { um: 'Bidón', presentacion: '1 kg', dosificado: true });
  assert.deepEqual(r.cambios[1].ubic, { zona: 'B' });
  assert.deepEqual(gruposUbicacion(r.cambios), [{ skus: ['R-29'], cambio: { zona: 'B' } }]);
});

test('planilla: avisa lo que no entiende y no toca SKU que no están', () => {
  const csv = 'SKU;Unidad;Conteo;Stock mínimo\nBL-20L;Barril;quizás;x\nOTRO;Balde;Sí;1\n';
  const r = compararPlanilla(leerCsv(csv), rows, config, ubicDe);
  assert.equal(r.cambios.length, 0);
  assert.equal(r.errores.length, 3);
  assert.deepEqual(r.noEstan, ['OTRO']);
  assert.equal(compararPlanilla([['Producto'], ['x']], rows, config, ubicDe).errores.length, 1);
});

test('planilla de depósito: solo unidad, se cuenta, se dosifica, preparador, zona y pasillo', () => {
  const m = filasPlanilla(rows, config, ubicDe, { deposito: true });
  assert.deepEqual(m[0], ['SKU', 'Producto', 'Unidad', 'Se cuenta', 'Se dosifica', 'Preparador', 'Zona', 'Pasillo']);
  assert.deepEqual(m[1], ['BL-20L', 'Balde 20 L', 'Balde', 'Sí', '', '', 'A', '1']);
});
