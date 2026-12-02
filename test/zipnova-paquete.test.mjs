// 02/12 (Felipe): Zipnova = medidas del PAQUETE de envío (con peso), aparte de la caja de N.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CAMPOS_PAQUETE, completarPaquete, filaParaGuardar, medidasPaquete } from '../src/stock-clasificar.mjs';
import { conRespaldoZipnova } from '../src/zipnova.mjs';

const zip = { alto_cm: 10, ancho_cm: 20, largo_cm: 30, peso_kg: 0.5 };

test('el botón de Zipnova completa SOLO el paquete y sin pisar lo cargado', () => {
  assert.deepEqual(completarPaquete({}, zip), { paquete_alto_cm: 10, paquete_ancho_cm: 20, paquete_largo_cm: 30, paquete_peso_kg: 0.5 });
  assert.deepEqual(completarPaquete({ paquete_alto_cm: 12, caja_alto_cm: 40 }, zip), { paquete_ancho_cm: 20, paquete_largo_cm: 30, paquete_peso_kg: 0.5 }, 'lo cargado queda');
  assert.deepEqual(completarPaquete({ paquete_alto_cm: 1, paquete_ancho_cm: 1, paquete_largo_cm: 1, paquete_peso_kg: 1 }, zip), {});
  assert.deepEqual(completarPaquete({}, null), {});
  for (const k of Object.keys(completarPaquete({}, zip))) assert.ok(CAMPOS_PAQUETE.includes(k), 'nunca toca la caja de N');
});

test('se guarda saneado y aparte de la caja', () => {
  assert.deepEqual(medidasPaquete({ paquete_alto_cm: '10,5', paquete_ancho_cm: '0', paquete_largo_cm: '', paquete_peso_kg: '0,25' }), { paquete_alto_cm: 10.5, paquete_ancho_cm: null, paquete_largo_cm: null, paquete_peso_kg: 0.25 });
  const g = filaParaGuardar('ab-1', { paquete_peso_kg: 2 });
  assert.equal(g.paquete_peso_kg, 2);
  assert.ok(!('caja_alto_cm' in g), 'sin tocar la caja si no vino');
  assert.ok(!('paquete_alto_cm' in filaParaGuardar('ab-1', { um: 'Caja' })), 'sin columnas nuevas si no vienen (antes de la migración)');
});

test('3D: sin medidas de caja usa el paquete guardado y, si no, el CSV; con caja, la caja', () => {
  assert.equal(conRespaldoZipnova({ caja_alto_cm: 5, caja_ancho_cm: 5, caja_largo_cm: 5 }, zip).caja_alto_cm, 5);
  const p = conRespaldoZipnova({ paquete_alto_cm: 11, paquete_ancho_cm: 22, paquete_largo_cm: 33 }, zip);
  assert.deepEqual([p.caja_alto_cm, p.caja_ancho_cm, p.caja_largo_cm, p.unidades_por_caja, p.desdePaquete], [11, 22, 33, 1, true]);
  assert.equal(conRespaldoZipnova({}, zip).desdeZipnova, true);
  assert.deepEqual(conRespaldoZipnova({ um: 'Lata' }, null), { um: 'Lata' });
});

test('fuera de rango (lo que la base rechaza) se saltea y se cuenta, sin frenar lo demás', async () => {
  const { revisarPaquete } = await import('../src/stock-clasificar.mjs');
  assert.deepEqual(revisarPaquete({}, { alto_cm: 0.5, ancho_cm: 350, largo_cm: 30, peso_kg: 0 }), { cambio: { paquete_largo_cm: 30 }, salteados: 3 });
  assert.deepEqual(revisarPaquete({}, { alto_cm: 1, ancho_cm: 300, largo_cm: 30, peso_kg: 2000 }).salteados, 0);
  assert.deepEqual(revisarPaquete({ paquete_peso_kg: 3 }, { alto_cm: 10, ancho_cm: 10, largo_cm: 10, peso_kg: 9999 }), { cambio: { paquete_alto_cm: 10, paquete_ancho_cm: 10, paquete_largo_cm: 10 }, salteados: 0 }, 'lo ya cargado no cuenta');
});
