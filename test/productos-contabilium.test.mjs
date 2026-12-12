// 11/12: Contabilium como cuarta fuente de Productos y la Comparativa de SKU (src/sku-compare.mjs).
import "./setup-dom.mjs"; // arma el DOM (jsdom) también si se corre este archivo solo: node --test <archivo>
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadJsxModule } from './helpers/load-jsx.mjs';
import { buildSkuComparison, comparisonCounts, comparisonCsv, contabiliumBySku, filterComparison, isJunkCode, nameSimilarity, nearIndex } from '../src/sku-compare.mjs';
import { PRODUCT_TABS } from '../src/screen-tabs.mjs';

const precios = [
  { sku: 'RE-608-0.750', company: 'POLIPLAST', nombre: 'RESINA EPOXI 750 G' },
  { sku: 'BL-20L-1', company: 'POLIPLAST', nombre: 'BALDE PLASTICO 20 L' },
  { sku: 'BL-20L-1', company: 'FOAMFACTORY', nombre: 'BALDE 20 LITROS BLANCO' },
  { sku: 'SP-618', company: 'POLIOCHO', nombre: 'POLIOL 618 SP' },
  { sku: 'NC', company: 'POLIPLAST', nombre: 'NOTA DE CREDITO' },
  { sku: 'FL-1', company: 'POLIPLAST', nombre: 'FLETE' },
  { sku: 'GU-NIT-M', company: 'POLIPLAST', nombre: 'MAMELUCO DESCARTABLE' },
];
const stockDetail = { companies: {
  POLIPLAST: { at: '2026-12-11T19:25:00Z', items: { 'BL-20L-1': { d: { gen: 12 }, n: 'BALDE PLASTICO 20 L' }, 'RE-608-0.750': { d: { gen: 0 } } } },
  FOAMFACTORY: { at: '2026-12-11T19:56:00Z', items: { 'BL-20L-1': { d: { vd: 5, mdq: 2 } }, 'PIG-ROJO-30': { d: { vd: 4 }, n: 'PIGMENTO ROJO 30 G' } } },
  POLIOCHO: { items: { 'SP-618': { d: { vd: -100, mdq: 0 } } } },
} };
const sales = [
  { codigo: 'BL-20L-1', nombre: 'BALDE PLASTICO 20 L', unidades_1m: 30, unidades_3m: 80, empresas: ['POLIPLAST', 'FOAMFACTORY'] },
  { codigo: 'SP-618', nombre: 'POLIOL 618 SP', unidades_1m: 0, unidades_3m: 440, empresas: ['POLIOCHO'] },
];
const hub = (sku, { name = '', ml = 0, shopify = 0, quoter = false, title = '' } = {}) => ({
  sku, name: name || title || sku, inQuoter: quoter, units30: ml * 3,
  ml: Array.from({ length: ml }, () => ({ title: title || name })), shopify: Array.from({ length: shopify }, () => ({ title: title || name })),
});

test('contabiliumBySku junta catálogo, stock por empresa y depósito y ventas; saca lo que no es producto', () => {
  const map = contabiliumBySku({ precios, stockDetail, sales });
  const balde = map.get('BL-20L-1');
  assert.deepEqual(balde.companies, ['FOAMFACTORY', 'POLIPLAST']);
  assert.equal(balde.stock.total, 19);
  assert.equal(balde.stock.vd, 5);
  assert.equal(balde.stock.mdq, 2);
  assert.equal(balde.stock.gen, 12);
  assert.deepEqual(balde.stock.byCompany.FOAMFACTORY, { vd: 5, mdq: 2, gen: null, total: 7 });
  assert.equal(balde.u30, 30);
  assert.equal(balde.u90, 80);
  assert.equal(balde.names.FOAMFACTORY, 'BALDE 20 LITROS BLANCO');
  assert.equal(map.get('PIG-ROJO-30').name, 'PIGMENTO ROJO 30 G', 'lo que solo está en el stock también cuenta');
  assert.equal(map.has('NC'), false, 'notas de crédito y códigos de 2 letras afuera');
  assert.equal(map.has('FL-1'), false, 'fletes afuera');
  assert.ok(isJunkCode('..'));
  assert.ok(!isJunkCode('RE-608-1', 'RESINA'));
});

test('SKU casi igual: 0.750 = 750 y una letra de diferencia, pero no otra presentación (-1 / -2)', () => {
  const index = nearIndex(['RE-608-0.750', 'GU-NIT-M', 'RE-608-1']);
  assert.deepEqual(index.find('RE-608-750'), ['RE-608-0.750']);
  assert.deepEqual(index.find('GU-NTI-M'), ['GU-NIT-M'], 'dos letras dadas vuelta (error de tipeo)');
  assert.deepEqual(index.find('ZZ-ABC-Q'), []);
  assert.deepEqual(index.find('GU-NIT-MM'), ['GU-NIT-M'], 'una letra de más');
  assert.deepEqual(index.find('RE-608-2'), [], 'otro número = otra presentación');
  const real = nearIndex(['FV-300-1M2', 'PVC-100X1.5X50-VEOP-1', 'PS-PU47P-1', 'PS-PU49-1']);
  assert.deepEqual(real.find('FV-300-10M2'), [], 'otro pack (10 m²), no un error');
  assert.deepEqual(real.find('PVC-100X1.5X50-NEOP-1'), ['PVC-100X1.5X50-VEOP-1'], 'una letra cambiada');
  assert.deepEqual(real.find('PS-PU47-1'), ['PS-PU47P-1'], 'falta una letra; PU49 es otro producto');
});

test('nameSimilarity: mismo producto con otras palabras vs. otro producto', () => {
  assert.ok(nameSimilarity('BALDE PLASTICO 20 L', 'Balde plástico 20 litros blanco') >= 0.5);
  assert.ok(nameSimilarity('MAMELUCO DESCARTABLE', 'Guantes de nitrilo talle M') < 0.34);
  assert.equal(nameSimilarity('', 'algo'), null);
});

test('buildSkuComparison marca falta, solo, nombre distinto, casi igual y todo coincide', () => {
  const cb = contabiliumBySku({ precios, stockDetail, sales });
  const rows = buildSkuComparison([
    hub('RE-608-750', { title: 'Resina epoxi 750 g', ml: 2 }),
    hub('BL-20L-1', { name: 'Balde plástico 20 L', quoter: true, ml: 1, shopify: 1 }),
    hub('GU-NIT-M', { name: 'Guantes de nitrilo talle M', quoter: true, shopify: 1 }),
    hub('KIT-NUEVO', { title: 'Kit nuevo', shopify: 1 }),
  ], cb);
  const by = Object.fromEntries(rows.map((row) => [row.sku, row]));
  assert.ok(by['RE-608-750'].flags.has('falta-cb'));
  assert.ok(by['RE-608-750'].flags.has('casi'));
  assert.deepEqual(by['RE-608-750'].near, ['RE-608-0.750']);
  assert.ok(by['KIT-NUEVO'].flags.has('falta-cb') && !by['KIT-NUEVO'].flags.has('casi'));
  assert.ok(by['BL-20L-1'].flags.has('ok'));
  assert.ok(by['BL-20L-1'].in.contabilium && by['BL-20L-1'].in.ml && by['BL-20L-1'].in.shopify && by['BL-20L-1'].in.cotizador);
  assert.ok(by['GU-NIT-M'].flags.has('nombre'));
  assert.ok(!by['GU-NIT-M'].flags.has('ok'));
  assert.ok(by['SP-618'].flags.has('solo-cb'), 'vende en Contabilium y no está en ML ni Shopify');
  assert.ok(by['PIG-ROJO-30'].flags.has('solo-cb'), 'tiene stock y no está en los canales');
  assert.ok(!by['RE-608-0.750'].flags.has('solo-cb'), 'sin ventas ni stock no es «solo en Contabilium»');
  assert.equal(rows[0].flags.has('falta-cb'), true, 'primero lo que falta en Contabilium');
  const counts = comparisonCounts(rows);
  assert.equal(counts.todos, rows.length);
  assert.equal(counts['falta-cb'], 2);
  assert.equal(counts['solo-cb'], 2);
  assert.equal(counts.ok, 1);
  assert.equal(filterComparison(rows, { filter: 'todos', query: 'balde' }).length, 1);
  assert.equal(filterComparison(rows, { filter: 'casi' }).length, 1);
  const csv = comparisonCsv(rows).split('\n');
  assert.match(csv[0], /^SKU;Nombre;Cotizador;Mercado Libre;Shopify;Contabilium/);
  assert.equal(csv.length, rows.length + 1);
  assert.match(csv.find((line) => line.startsWith('BL-20L-1;')), /;SI;SI;SI;SI;/);
});

test('buildHubData suma Contabilium a cada ficha y deja el mapa para la comparativa', async () => {
  const { buildHubData } = await loadJsxModule('src/product-hub-data.js');
  const base = { rawCosts: [], skuCosts: null, items: [{ id: 'MLA1', status: 'active', sku: 'BL-20L-1', title: 'Balde', price: 1000, sold_quantity: 1, available_quantity: 1 }], economics: [], shopVariants: [], shopProducts: [], variants: [], photos: [], products: [], prices: [], lists: [], dollar: null };
  const sinCb = buildHubData(base);
  assert.equal(sinCb.rows[0].cb, undefined, 'antes de leer Contabilium la ficha no dice nada');
  const map = contabiliumBySku({ precios, stockDetail, sales });
  const data = buildHubData({ ...base, items: [...base.items, { id: 'MLA2', status: 'active', sku: 'XX-999-1', title: 'Otro' }] }, { cb: { map, ok: true, stockAt: '' } });
  const balde = data.rows.find((row) => row.sku === 'BL-20L-1');
  assert.equal(balde.cb.stock.total, 19);
  assert.equal(data.rows.find((row) => row.sku === 'XX-999-1').cb, null, 'no está en Contabilium');
  assert.equal(data.contabilium.map, map);
});

test('loadContabiliumSku lee las tres fuentes en paralelo y sigue si una falla', async () => {
  const { loadContabiliumSku } = await loadJsxModule('src/product-hub-data.js');
  const tables = { contabilium_precios: precios, contabilium_ventas_por_codigo: sales };
  const asked = [];
  const supabase = { from: (name) => {
    asked.push(name);
    const chain = { select: () => chain, order: () => chain, eq: () => chain,
      maybeSingle: async () => ({ data: { detail: stockDetail }, error: null }),
      range: async (from) => (name === 'contabilium_ventas_por_codigo' ? { data: null, error: new Error('vista caída') } : { data: from === 0 ? tables[name] || [] : [], error: null }) };
    return chain;
  } };
  const result = await loadContabiliumSku(supabase);
  assert.ok(result.ok);
  assert.equal(result.stockAt, '2026-12-11T19:56:00Z');
  assert.equal(result.map.get('BL-20L-1').u30, 0, 'sin la vista, sin ventas pero con catálogo y stock');
  assert.ok(asked.includes('contabilium_ventas_por_codigo'));
  assert.ok(!asked.includes('contabilium_items'), 'nunca baja los renglones');
});

test('la pestaña Comparativa de SKU existe y está explicada', () => {
  assert.ok(PRODUCT_TABS.some((tab) => tab.id === 'comparativa' && tab.label === 'Comparativa de SKU'));
  assert.match(readFileSync(new URL('../src/screen-help.mjs', import.meta.url), 'utf8'), /'Comparativa de SKU': T\(/);
  assert.match(readFileSync(new URL('../src/ProductHub.jsx', import.meta.url), 'utf8'), /<SkuComparison supabase=\{supabase\} \/>/);
});

test('la pantalla Comparativa de SKU se dibuja con datos de mentira y filtra', async () => {
  const React = (await import('react')).default;
  const { render, waitFor, cleanup, fireEvent } = await import('@testing-library/react');
  const { SkuComparison } = await loadJsxModule('src/SkuComparison.jsx');
  const tables = {
    contabilium_precios: precios, contabilium_ventas_por_codigo: sales,
    ml_items: [{ id: 'MLA1', status: 'active', sku: 'RE-608-750', title: 'Resina epoxi 750 g', price: 1000, sold_quantity: 3, available_quantity: 2 }],
  };
  const supabase = {
    from: (name) => { const chain = { select: () => chain, order: () => chain, eq: () => chain, in: () => chain, like: () => chain,
      maybeSingle: async () => ({ data: name === 'crm_system_status' ? { detail: stockDetail } : null, error: null }),
      range: async (from) => ({ data: from === 0 ? tables[name] || [] : [], error: null }),
      then: (ok) => Promise.resolve({ data: [], error: null }).then(ok) }; return chain; },
    rpc: () => { const chain = { order: () => chain, range: async () => ({ data: [], error: null }), then: (ok) => Promise.resolve({ data: [], error: null }).then(ok) }; return chain; },
  };
  const view = render(React.createElement(SkuComparison, { supabase }));
  await waitFor(() => assert.ok(view.container.querySelector('.skc-table')));
  assert.match(view.container.textContent, /RE-608-750/);
  assert.match(view.container.textContent, /RE-608-0\.750/, 'propone el SKU parecido de Contabilium');
  const solo = [...view.container.querySelectorAll('.ph-chip-f')].find((button) => /Solo en Contabilium/.test(button.textContent));
  fireEvent.click(solo);
  await waitFor(() => assert.match(view.container.textContent, /SP-618/));
  cleanup();
});
