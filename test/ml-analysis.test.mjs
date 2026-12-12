// 6/12: Mercado Libre → Resumen → Análisis (src/ml-analysis.mjs, src/MlAnalysis.jsx).
import "./setup-dom.mjs"; // arma el DOM (jsdom) también si se corre este archivo solo: node --test <archivo>
import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { render, cleanup, waitFor } from '@testing-library/react';
import { loadJsxModule } from './helpers/load-jsx.mjs';
import { mlAnalysis, analysisCsv, pareto } from '../src/ml-analysis.mjs';

const items = [
  { id: 'MLA1', seller_id: '1', status: 'active', title: 'Balde', price: 100, listing_type: 'gold_pro', logistic_type: 'fulfillment', shipping: { free_shipping: true }, category_id: 'MLA9' },
  { id: 'MLA2', seller_id: '1', status: 'active', title: 'Espuma; PU', price: 50, listing_type: 'gold_special', shipping: { free_shipping: false, logistic_type: 'cross_docking' }, category_id: 'MLA8' },
  { id: 'MLA3', seller_id: '1', status: 'active', title: 'Tapa', price: 10, listing_type: 'gold_special', category_id: 'MLA8' },
  { id: 'MLA4', seller_id: '2', status: 'active', title: 'Otra cuenta', price: 10, listing_type: 'gold_pro' },
  { id: 'MLA5', seller_id: '1', status: 'paused', title: 'Pausada' },
];
const economics = [{ id: 'MLA1', revenue_30d: 8000, units_30d: 80 }, { id: 'MLA2', revenue_30d: 2000, units_30d: 40 }, { id: 'MLA4', revenue_30d: 999, units_30d: 1 }];

test('análisis: reparto por logística, envío gratis, exposición, categoría y regla 80/20; descuento sin dato', () => {
  const a = mlAnalysis({ items, economics, seller: '1', categories: { MLA9: 'Baldes' } });
  assert.equal(a.totals.active, 3);
  assert.equal(a.totals.revenue, 10000);
  assert.equal(a.totals.withSales, 2);
  assert.deepEqual(a.logistic.slices.map((s) => [s.label, s.share]), [['Full', 0.8], ['Colecta', 0.2]]);
  assert.deepEqual(a.listing.slices.map((s) => s.label), ['Premium', 'Clásica']);
  assert.deepEqual(a.free.slices.map((s) => s.label), ['Sí', 'No']);
  assert.equal(a.category.slices[0].label, 'Baldes');
  assert.equal(a.category.slices[1].label, 'Categoría MLA8');
  assert.equal(a.pareto.top, 1, 'una publicación (de 3 activas) hace el 80 %');
  assert.equal(a.rows.find((r) => r.id === 'MLA3').freeLabel, 'Sin dato');
  assert.match(analysisCsv(a.rows, { 1: 'POLIPLAST SRL' }), /"Espuma; PU"/);
  assert.equal(pareto([]).top, 0);
  assert.equal(mlAnalysis({ items, economics }).totals.active, 4, 'sin cuenta elegida: todas');
});

test('análisis: más de 6 categorías se juntan en «Otras»', () => {
  const many = mlAnalysis({ items: Array.from({ length: 8 }, (_, i) => ({ id: `M${i}`, seller_id: '1', status: 'active', category_id: `C${i}` })), economics: Array.from({ length: 8 }, (_, i) => ({ id: `M${i}`, revenue_30d: 10 + i })) });
  assert.equal(many.category.slices.length, 6);
  assert.equal(many.category.slices.at(-1).label, 'Otras');
});

test('pantalla: donas, tarjeta «Con descuento» sin dato y tabla paginada', async () => {
  const { MlAnalysis } = await loadJsxModule('src/MlAnalysis.jsx');
  const query = (rows) => {
    const chain = { select: () => chain, eq: () => chain, order: () => chain, limit: () => Promise.resolve({ data: rows, error: null }), range: () => Promise.resolve({ data: rows, error: null }) };
    return chain;
  };
  const supabase = { from: (table) => query(table === 'ml_items' ? items : table === 'ml_item_economics' ? economics : [{ category_id: 'MLA9', category_name: 'Baldes' }]) };
  try {
    render(React.createElement(MlAnalysis, { supabase, seller: '1', nickname: { 1: 'POLIPLAST SRL' } }));
    await waitFor(() => assert.equal(document.querySelectorAll('.ml-an-donut svg').length, 4));
    assert.match(document.querySelector('.ml-an-nodata').textContent, /Sin dato/);
    assert.equal(document.querySelectorAll('.ml-an-table tbody tr').length, 2, 'solo las que vendieron');
  } finally { cleanup(); }
});
