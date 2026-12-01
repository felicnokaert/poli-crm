import test from 'node:test';
import assert from 'node:assert/strict';
import { alertasDePrecios, controlPrecios, csvControl } from '../src/precio-control.mjs';

const lista = [
  { sku: 'RE-608-0.750', nombre: 'Resina 750 g', precio_final_usd: 28.45 },
  { sku: 'PS-810ML-1', nombre: 'Penosil 810', precio_final_usd: 24.32 },
  { sku: 'BL-1', nombre: 'Balde', precio_final_usd: 10 },
  { sku: 'OK-1', nombre: 'Todo bien', precio_final_usd: 10 },
];
const contabilium = [
  { sku: 're-608-0.750', company: 'FOAMFACTORY', precio_final: 28566 },
  { sku: 'PS-810ML-1', company: 'POLIPLAST', precio_final: 39600 },
  { sku: 'PS-810ML-1', company: 'FOAMFACTORY', precio_final: 36723 },
  { sku: 'BL-1', company: 'POLIPLAST', precio_final: 60000 },
  { sku: 'OK-1', company: 'POLIPLAST', precio_final: 16300 },
  { sku: 'SOLO-CB', company: 'COMARG', precio_final: 1000 },
];

test('mismo SKU, mismo precio: Contabilium contra la app, entre empresas, precio raro y canales', () => {
  const { filas, resumen } = controlPrecios({ lista, contabilium, ml: [{ sku: 'OK-1', price: 14000, status: 'active' }, { sku: 'OK-1', price: 9000, status: 'paused' }], shopify: [], rate: 1630 });
  const de = (sku) => filas.find((f) => f.sku === sku);
  assert.deepEqual(de('RE-608-0.750').problemas.map((p) => p.tipo), ['contabilium'], '28.566 contra 46.374: no coincide (−38 %)');
  assert.deepEqual(de('PS-810ML-1').problemas.map((p) => p.tipo).sort(), ['contabilium', 'empresas'], 'FOAMFACTORY −7 % y distinto entre empresas; POLIPLAST coincide');
  assert.equal(de('BL-1').problemas[0].tipo, 'raro', '60.000 contra 16.300: más de 2,5 veces');
  assert.deepEqual(de('OK-1').problemas.map((p) => [p.tipo, p.nivel]), [['canal', 'baja']], 'coincide con Contabilium; más cara que ML activa (la pausada no cuenta)');
  assert.equal(de('SOLO-CB').problemas[0].tipo, 'sin-lista');
  assert.equal(filas[0].sku, 'BL-1', 'lo más grave primero');
  assert.deepEqual(resumen, { raro: 1, contabilium: 2, empresas: 1, canal: 1, sinLista: 1 });
  const alertas = alertasDePrecios({ filas, resumen });
  assert.deepEqual(alertas.map((a) => [a.type, a.severity]), [['precio-raro-contabilium', 'alta'], ['precio-contabilium-distinto', 'media'], ['precio-entre-empresas', 'media'], ['precio-app-mas-cara', 'baja']]);
  assert.match(csvControl(filas).split('\n')[0], /SKU;Producto;App/);
});

test('textos en USD (pesos ÷ dólar BNA)', () => {
  const { filas } = controlPrecios({ lista, contabilium, rate: 1630 });
  assert.match(filas.find((f) => f.sku === 'RE-608-0.750').problemas[0].texto, /USD 17,53 contra USD 28,45/);
});

test('sin dólar no compara contra la app (no inventa)', () => {
  const { filas } = controlPrecios({ lista, contabilium, rate: 0 });
  assert.ok(filas.every((f) => f.problemas.every((p) => p.tipo === 'empresas' || p.tipo === 'sin-lista')));
});

test('Contabilium: precio de venta por empresa desde el concepto', async () => {
  const { priceFromConcept } = await import('../lib/contabilium.mjs');
  assert.deepEqual({ ...priceFromConcept({ Codigo: ' re-608-0.750 ', Nombre: 'Resina', Precio: 23608.85, PrecioFinal: 28566.18 }, 'FOAMFACTORY'), updated_at: 'x' }, { sku: 'RE-608-0.750', company: 'FOAMFACTORY', nombre: 'Resina', precio: 23608.85, precio_final: 28566.18, updated_at: 'x' });
  assert.equal(priceFromConcept({ Codigo: 'X', PrecioFinal: 0 }, 'POLIPLAST'), null);
});
