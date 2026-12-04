import test from 'node:test';
import assert from 'node:assert/strict';
import { avisosKits, stockKits, ventasPorDia } from '../src/logistica/stock-kits.mjs';

const hoy = '2026-12-04';
const lineas = [
  { sku: 'KT-R29-1', descripcion: 'Kit R29', cant: 200, fecha: '2026-11-20' },
  { sku: 'RE-608-1.6', descripcion: 'Resina 608', cant: 10, fecha: '2026-11-30' },
  { sku: 'RE-608-1.6', cant: 5, fecha: '2026-12-02' },
];
const ventas = ventasPorDia({
  ml: [
    { creado: '2026-12-01T12:00:00Z', estado: 'preparado', lineas: [{ sku: 're-608-1.6', qty: 4 }] },
    { creado: '2026-12-03T12:00:00Z', estado: 'preparado', lineas: [{ sku: 'RE-608-1.6', qty: 6 }, { sku: 'KT-R29-1', qty: 2 }] },
    { creado: '2026-12-03T13:00:00Z', estado: 'cancelado', lineas: [{ sku: 'RE-608-1.6', qty: 50 }] },
    { creado: '2026-11-10T12:00:00Z', estado: 'preparado', lineas: [{ sku: 'KT-R29-1', qty: 99 }] }, // antes del primer dosificado
  ],
  directo: [{ codigo: 'RE-608-1.6', cantidad: 4, signo: 1, fecha: '2026-12-02' }, { codigo: 'RE-608-1.6', cantidad: 1, signo: -1, fecha: '2026-12-03' }],
});

test('04/12 stock de kits: dosificado − ventas ML (sin canceladas) − ventas directas (NC suma) + ajustes − mermas', () => {
  const movs = [{ sku: 'KT-R29-1', tipo: 'merma', cantidad: 3 }, { sku: 'KT-R29-1', tipo: 'salida', cantidad: 100 }, { sku: 'KT-R29-1', tipo: 'ajuste', cantidad: 1 }];
  const f = stockKits({ lineas, movs, ventas, hoy });
  const r608 = f.find((x) => x.sku === 'RE-608-1.6');
  assert.equal(r608.dosif, 15); assert.equal(r608.vendidoMl, 10); assert.equal(r608.vendidoDirecto, 3); assert.equal(r608.stock, 2);
  assert.equal(r608.estado, 'preparar', 'quedan 2 y se venden varios por día');
  const r29 = f.find((x) => x.sku === 'KT-R29-1');
  assert.equal(r29.stock, 200 - 2 - 3 + 1, 'la salida manual no se descuenta (sería doble) y lo vendido antes del primer dosificado no cuenta');
  assert.equal(r29.estado, 'sobra');
  assert.equal(f[0].sku, 'RE-608-1.6', 'lo que hay que preparar va primero');
});

test('04/12 avisos: «hay que preparar 608» y «sobra R29» = desbalance', () => {
  const a = avisosKits(stockKits({ lineas, ventas, hoy }));
  assert.match(a.preparar[0], /^Preparar RE-608-1\.6: quedan 2/);
  assert.match(a.sobra[0], /^Sobra KT-R29-1: 198/);
  assert.equal(a.desbalance, true);
});

test('04/12 sin ventas registradas no alarma (salvo que no quede nada)', () => {
  const f = stockKits({ lineas: [{ sku: 'X', cant: 5, fecha: '2026-12-01' }, { sku: 'Y', cant: 0, fecha: '2026-12-01' }], hoy });
  assert.equal(f.find((x) => x.sku === 'X').estado, 'sin-ventas');
  assert.equal(f.find((x) => x.sku === 'Y').estado, 'preparar');
});
