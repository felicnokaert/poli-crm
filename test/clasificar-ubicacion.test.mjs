import test from 'node:test';
import assert from 'node:assert/strict';
import { conUbicacion, ubicacionSku, zonasYPasillos } from '../src/logistica/ubicaciones-sku.mjs';
import { filtrarMas } from '../src/stock-clasificar.mjs';
import { ubicacionDe, ubicacionesDe } from '../src/logistica/preparar.mjs';

const VALOR = { skus: { 'PU-46': { prep: 'Neyen', zona: 'A', pasillo: '2' } }, familias: [{ prefijo: 'BL', zona: 'B', pasillo: '10' }, { prefijo: 'RE-', zona: 'A', pasillo: '1' }] };

test('Clasificar 2/12: zona/pasillo por SKU sobre la MISMA ubicación de Etiquetas y el 3D (el SKU pisa a la familia)', () => {
  assert.deepEqual(ubicacionSku('BLRO-10-1', VALOR), { zona: 'B', pasillo: '10', prep: '', propia: { zona: '', pasillo: '', prep: '' }, deFamilia: { zona: 'B', pasillo: '10', prep: '' } });
  const v2 = conUbicacion(VALOR, ['blro-10-1'], { zona: 'c', pasillo: '3' });
  assert.deepEqual(v2.skus['BLRO-10-1'], { zona: 'C', pasillo: '3' });
  assert.deepEqual(v2.familias, VALOR.familias, 'las familias no se tocan');
  assert.deepEqual(ubicacionDe('BLRO-10-1', ubicacionesDe(v2)), { prep: '', zona: 'C', pasillo: '3' }, 'Etiquetas y el 3D leen lo nuevo');
  const v3 = conUbicacion(v2, ['BLRO-10-1'], { zona: '', pasillo: '' });
  assert.equal(v3.skus['BLRO-10-1'], undefined, 'vacío = vuelve a valer la familia');
  const v4 = conUbicacion(VALOR, ['PU-46'], { zona: '', pasillo: '' });
  assert.deepEqual(v4.skus['PU-46'], { prep: 'Neyen' }, 'el preparador se conserva');
  assert.deepEqual(zonasYPasillos(VALOR), { zonas: ['A', 'B'], pasillos: { A: ['1', '2'], B: ['10'] } });
});

test('Clasificar 2/12: filtros por tipo, zona/pasillo, sin zona, unidad y tildes', () => {
  const rows = [{ sku: 'PU-46', tipo: 'producto' }, { sku: 'KT-1', tipo: 'combo' }, { sku: 'BLRO-10-1', tipo: 'producto' }, { sku: 'ZZ-1', tipo: 'producto' }];
  const config = new Map([['PU-46', { um: 'Lata', conteo: true }], ['BLRO-10-1', { um: 'Balde', tambor_maquina: false }]]);
  const u = (sku) => ubicacionSku(sku, VALOR);
  const skus = (f) => filtrarMas(rows, config, f, u).map((r) => r.sku);
  assert.deepEqual(skus({ tipo: 'combo' }), ['KT-1']);
  assert.deepEqual(skus({ zona: 'A' }), ['PU-46']);
  assert.deepEqual(skus({ zona: 'B', pasillo: '10' }), ['BLRO-10-1']);
  assert.deepEqual(skus({ zona: '-' }), ['KT-1', 'ZZ-1']);
  assert.deepEqual(skus({ um: '-' }), ['KT-1', 'ZZ-1']);
  assert.deepEqual(skus({ um: 'Balde' }), ['BLRO-10-1']);
  assert.deepEqual(skus({ conteo: 'si' }), ['PU-46']);
  assert.deepEqual(skus({ tambor_maquina: 'no' }), ['BLRO-10-1']);
  assert.deepEqual(skus({ conteo: 'sin' }), ['KT-1', 'BLRO-10-1', 'ZZ-1']);
});
