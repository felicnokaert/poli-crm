import test from 'node:test';
import assert from 'node:assert/strict';
import { costMap, familyMap, mlRates, periodProfit } from '../src/profit.mjs';
import { economicsTotals, economicsView } from '../src/ml-economics-view.mjs';

const costs = costMap([
  { sku: 'BL-10-1', costo: 2, moneda: 'USD', fuente: 'contabilium' },
  { sku: 'RE-608-1', costo: 14500, moneda: 'ARS', fuente: 'compra' },
  { sku: 'MO', costo: 15, moneda: 'USD', fuente: 'contabilium' },
]);
const rates = mlRates({
  economics: [{ id: 'MLA1', units_30d: 10, revenue_30d: 1000, fees_30d: 200, shipping_per_unit: 5 }, { id: 'MLA2', units_30d: 2, revenue_30d: 1000, fees_30d: 100, shipping_per_unit: null }],
  items: [{ id: 'MLA1', sku: 'BL-10-1' }, { id: 'MLA2', variation_skus: [{ sku: 'XX-1' }] }],
});

test('mlRates: % real de comisión y envío por SKU y promedio general', () => {
  assert.equal(rates.bySku.get('BL-10-1').fee, 0.2);
  assert.equal(rates.bySku.get('BL-10-1').ship, 0.05);
  assert.equal(rates.bySku.get('XX-1').fee, 0.1);
  assert.equal(rates.bySku.get('XX-1').ship, 0.05); // sin envío medido: el promedio
  assert.equal(rates.overall.fee, 0.15);
});

test('periodProfit: venta − costo − comisión y envío de ML; directa sin comisión; impuesto interno y borradores afuera', () => {
  const comprobantes = [
    { company: 'POLIPLAST', id: 1, tipo: 'FCA', numero: '0006-00000001' },
    { company: 'POLIPLAST', id: 2, tipo: 'FCB', numero: '0005-00000002', canal: 'ml' },
    { company: 'POLIOCHO', id: 3, tipo: 'COT', numero: '0001-00000003' },
    { company: 'POLIPLAST', id: 4, tipo: 'FCA', numero: '0006-00000000' }, // borrador
    { company: 'COMARG', id: 5, tipo: 'FCB', numero: '0002-00000005', origen: 'Shopify' },
  ];
  const items = [
    { company: 'POLIPLAST', comprobante_id: 1, codigo: 'BL-10-1', nombre: 'Balde', signo: 1, cantidad: 10, neto_usd: 50 },
    { company: 'POLIPLAST', comprobante_id: 2, codigo: 'BL-10-1', nombre: 'Balde', signo: 1, cantidad: 10, neto_usd: 100, canal: 'ml' },
    { company: 'POLIOCHO', comprobante_id: 3, codigo: 'RE-608-1', nombre: 'Resina', signo: 1, cantidad: 1, neto_usd: 20 },
    { company: 'POLIOCHO', comprobante_id: 3, codigo: 'IMP.INT', nombre: 'IMPUESTO INTERNO', signo: 1, cantidad: 1, neto_usd: 2 },
    { company: 'POLIPLAST', comprobante_id: 4, codigo: 'BL-10-1', nombre: 'Balde', signo: 1, cantidad: 100, neto_usd: 500 },
    { company: 'COMARG', comprobante_id: 5, codigo: 'SIN-COSTO-1', nombre: 'Algo', signo: 1, cantidad: 1, neto_usd: 30 },
  ];
  const result = periodProfit({ comprobantes, items, costs, rate: 1450, rates, families: familyMap([{ sku: 'BL-10-1', product_id: 'p1' }], [{ id: 'p1', family: 'Baldes' }]) });
  const canal = Object.fromEntries(result.byCanal.map((row) => [row.id, row]));
  assert.equal(canal.directo.venta, 70);
  assert.equal(canal.directo.costo, 30); // 10 × 2 + 14500/1450
  assert.equal(canal.directo.ganancia, 40);
  assert.equal(canal.ml.costo, 20);
  assert.equal(canal.ml.comision, 20); // 20 % del SKU
  assert.equal(canal.ml.envio, 5);
  assert.equal(canal.ml.ganancia, 55);
  assert.equal(canal.shopify.ganancia, 0);
  assert.equal(canal.shopify.sinCosto, 30);
  assert.equal(result.total.venta, 200);
  assert.equal(result.total.ganancia, 95);
  assert.deepEqual(result.productos, { total: 3, conCosto: 2, sinCosto: 1 });
  assert.equal(result.missing[0].sku, 'SIN-COSTO-1');
  assert.equal(result.byFamily.find((row) => row.id === 'Baldes').ganancia, 85);
  assert.equal(result.byCompany.find((row) => row.id === 'POLIOCHO').ganancia, 10);
});

test('periodProfit: la mano de obra es un servicio (03/12): suma en la venta pero no va a revisar ni a la ganancia', () => {
  const result = periodProfit({
    comprobantes: [{ company: 'POLIPLAST', id: 1, tipo: 'FCA', numero: '0006-00000009' }],
    items: [{ company: 'POLIPLAST', comprobante_id: 1, codigo: 'MO', nombre: 'MANO DE OBRA', signo: 1, cantidad: 1000, neto_usd: 2200 }],
    costs, rate: 1450, rates,
  });
  assert.equal(result.review.length, 0);
  assert.equal(result.services.length, 1);
  assert.equal(result.total.ganancia, 0);
  assert.equal(result.total.servicios, 2200);
  assert.equal(result.total.venta, 2200);
});

test('periodProfit: un costo que no cierra va a revisar y no entra en la ganancia', () => {
  const result = periodProfit({
    comprobantes: [{ company: 'POLIPLAST', id: 1, tipo: 'FCA', numero: '0006-00000009' }],
    items: [{ company: 'POLIPLAST', comprobante_id: 1, codigo: 'PU-618-220', nombre: 'Poliol', signo: 1, cantidad: 1000, neto_usd: 2200 }],
    costs: new Map([['PU-618-220', { cost: 100, currency: 'USD' }]]), rate: 1450, rates,
  });
  assert.equal(result.review.length, 1);
  assert.match(result.review[0].motivo, /más alto/);
  assert.equal(result.total.ganancia, 0);
  assert.equal(result.total.revisar, 2200);
});

test('periodProfit: una nota de crédito resta venta y costo', () => {
  const result = periodProfit({
    comprobantes: [{ company: 'POLIPLAST', id: 1, tipo: 'FCA', numero: '0006-00000001' }, { company: 'POLIPLAST', id: 2, tipo: 'NCA', numero: '0006-00000002' }],
    items: [
      { company: 'POLIPLAST', comprobante_id: 1, codigo: 'BL-10-1', signo: 1, cantidad: 10, neto_usd: 50 },
      { company: 'POLIPLAST', comprobante_id: 2, codigo: 'BL-10-1', signo: -1, cantidad: 2, neto_usd: 10 },
    ],
    costs, rate: 1450, rates,
  });
  assert.equal(result.total.venta, 40);
  assert.equal(result.total.costo, 16);
  assert.equal(result.total.ganancia, 24);
});

test('Ganancia ML: totales con ganancia sobre costo y cuántas vendieron sin costo', () => {
  const view = economicsView({
    items: [{ id: 'A', status: 'active' }, { id: 'B', status: 'active' }],
    economics: [{ id: 'A', units_30d: 2, revenue_30d: 24200, fees_30d: 2420, shipping_per_unit: 0 }, { id: 'B', units_30d: 1, revenue_30d: 12100, fees_30d: 1210, shipping_per_unit: 0 }],
    skus: { A: 'X-1' }, productCosts: { 'item:A': { ars: 5000, source: 'contabilium' } }, costStatus: { A: 'ok', B: 'no-en-contabilium' },
  });
  const totals = economicsTotals(view.rows);
  assert.equal(totals.withMargin, 1);
  assert.equal(totals.withoutCost, 1);
  // (12100 − 1210) / 1,21 − 5000 = 4000 por unidad × 2
  assert.equal(Math.round(totals.margin), 8000);
});
