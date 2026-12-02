import test from 'node:test';
import assert from 'node:assert/strict';
import { acomodar, bultosDe, colorTambor, sinMedidas, COLOR_ISO, COLOR_POLIOL, COLOR_TAMBOR } from '../src/logistica/deposito3d-carga.mjs';
import { filaParaGuardar, medidasCaja } from '../src/stock-clasificar.mjs';

test('stock real: tambores de 200 L a escala, isocianato rojo, poliol azul, contados en kilos o en unidades', () => {
  const iso = bultosDe({ nombre: 'Isocianato MDI', sku: 'IF-1517', cantidad: 440, unidad: 'kg', unidadConteo: 'Tambor' }, { presentacion: '220 kg' });
  assert.deepEqual([iso.forma, iso.n, iso.w, iso.h, iso.color], ['tambor', 2, 0.585, 0.88, COLOR_ISO], '440 kg en tambores de 220 kg = 2 tambores rojos');
  assert.equal(bultosDe({ nombre: 'Poliol', cantidad: 3, unidad: 'tambor' }, { um: 'Tambor' }).n, 3);
  assert.equal(colorTambor({ nombre: 'Poliol rígido' }), COLOR_POLIOL);
  assert.equal(colorTambor({ nombre: 'Solvente' }), COLOR_TAMBOR);
  const { items, extra } = acomodar(bultosDe({ nombre: 'Isocianato', cantidad: 5, unidad: 'tambor' }, { um: 'Tambor' }), { ancho: 0.95, largo: 1.2, altoMax: 1.0 });
  assert.deepEqual([items.length, extra], [4, 1], '4 por pallet (como en las fotos); el que sobra se avisa');
});

test('stock real: cajas = stock ÷ unidades por caja (201 latas en cajas de 12 = 17 cajas; si quedan 1, se ve 1)', () => {
  const propias = bultosDe({ nombre: 'Espuma Penosil', sku: 'PS-810ML-1', cantidad: 201 }, { caja_alto_cm: 26, caja_ancho_cm: 33, caja_largo_cm: 25, unidades_por_caja: 12 });
  assert.deepEqual([propias.forma, propias.n, propias.h, propias.sinMedidas], ['caja', 17, 0.26, false]);
  assert.equal(bultosDe({ cantidad: 1 }, { um: 'Lata' }).n, 1, 'si hay 201 y se van 200, se ve 1 cajita');
  assert.equal(bultosDe({ cantidad: 0 }, { um: 'Lata' }).n, 0);
  const generica = bultosDe({ sku: 'X', cantidad: 3 }, {});
  assert.equal(generica.sinMedidas, true, 'sin medidas: caja genérica marcada');
  assert.deepEqual(sinMedidas([{ sku: 'X', cantidad: 3 }, { sku: 'Y', cantidad: 1 }], (s) => (s === 'Y' ? { um: 'Balde' } : {})).map((p) => p.sku), ['X']);
  const { items } = acomodar(propias, { ancho: 0.95, largo: 1.2, altoMax: 1.2 });
  assert.equal(items.length, 17);
  assert.ok(items.every((it) => Math.abs(it.x) + it.w / 2 <= 0.5 + 1e-9 && Math.abs(it.z) + it.d / 2 <= 0.6 + 1e-9), 'todo sobre el pallet');
  assert.ok(Math.max(...items.map((it) => it.y + it.h)) <= 1.2 + 1e-9, 'sin pasarse del alto del nivel');
});

test('Clasificar: medidas de la caja saneadas y solo se mandan si vienen (sin la migración, nada cambia)', () => {
  assert.deepEqual(medidasCaja({ caja_alto_cm: '26,5', caja_ancho_cm: '33', caja_largo_cm: 'x', unidades_por_caja: '12' }), { caja_alto_cm: 26.5, caja_ancho_cm: 33, caja_largo_cm: null, unidades_por_caja: 12 });
  assert.ok(!('caja_alto_cm' in filaParaGuardar('A', { um: 'Lata' })), 'sin medidas no se manda la columna');
  assert.equal(filaParaGuardar('A', { um: 'Lata', unidades_por_caja: 12 }).unidades_por_caja, 12);
});

test('3D: cada pallet lleva su carga real (y la escena cuenta tambores y cajas de verdad)', async () => {
  const { maquetaPlano, planoBase } = await import('../src/logistica/deposito3d-plano.mjs');
  const { medidasDe } = await import('../src/logistica/deposito3d-config.mjs');
  const m = medidasDe('mdq');
  const dep = { zonas: [{ zona: 'A', pasillos: [{ id: 'A-1', num: '1', productos: [{ sku: 'ISO-1', nombre: 'Isocianato tambor', familia: 'Químicos', cantidad: 2, unidad: 'tambor' }, { sku: 'PS-1', nombre: 'Espuma Penosil', familia: 'Penosil', cantidad: 30, unidad: 'unidad' }] }] }], sinUbicar: [] };
  const cfg = { 'ISO-1': { um: 'Tambor' }, 'PS-1': { um: 'Lata' } };
  const d = maquetaPlano(dep, m, planoBase('mdq', m, null), { configDe: (s) => cfg[s] });
  const cajas = d.racks.find((r) => r.id === 'A-1').cajas;
  const iso = cajas.find((c) => c.sku === 'ISO-1'); const ps = cajas.find((c) => c.sku === 'PS-1');
  assert.deepEqual([iso.carga.length, iso.carga[0].forma, iso.carga[0].color], [2, 'tambor', COLOR_ISO]);
  assert.deepEqual([ps.carga.length, ps.carga[0].forma, ps.bultos], [3, 'caja', 3], '30 latas en cajas de 12 = 3 cajas');
  const sin = maquetaPlano(dep, m, planoBase('mdq', m, null));
  assert.equal(sin.racks.find((r) => r.id === 'A-1').cajas[0].carga, undefined, 'sin datos de clasificación, como antes');
});
