import { test } from 'node:test';
import assert from 'node:assert/strict';
import { skuProblems, filterSkuProblems, skuProblemsCsv } from '../src/ml-sku-view.mjs';
import { fullStockRows, fullByAccount, hasFullData, coverText } from '../src/ml-full.mjs';
import { shopifyOrderNews } from '../src/notification-prefs.mjs';
import { economicsView, filterEconomics, economicsTotals } from '../src/ml-economics-view.mjs';
import { catalogView, catalogOffers, itemLink, shopifyLinks } from '../src/ml-catalog-view.mjs';
import { itemRow } from '../lib/mercadolibre.mjs';

const item = (id, extra = {}) => ({ id, seller_id: 'A', status: 'active', title: `Producto ${id}`, permalink: `https://ml/${id}`, sold_quantity: 1, ...extra });

test('SKU: una sola lista con sin SKU, SKU sin producto y repetido en la MISMA cuenta (en otra cuenta es normal)', () => {
  const items = [
    item('M1', { sku: 'RE-1', sold_quantity: 9 }),
    item('M2', { sku: 'RE-1', sold_quantity: 3 }), // misma cuenta → repetido
    item('M3', { sku: 'RE-1', seller_id: 'B' }), // otra cuenta → no es problema
    item('M4', { sku: 'XX-9' }), // no está en el catálogo
    item('M5', { sku: '', title: 'Cosa sin sku' }),
    item('M6', { sku: '', variation_skus: [{ id: 1, sku: 'RE-1' }] }), // SKU por variación: no es «sin SKU»
    item('M7', { sku: 'ZZ', status: 'paused' }), // pausada: no cuenta
  ];
  const result = skuProblems({ items, catalogSkus: ['RE-1'], nickname: { A: 'POLIPLAST SRL', B: 'PURMAC' } });
  assert.equal(result.counts['sin-sku'], 1);
  assert.equal(result.counts['sin-producto'], 1);
  assert.equal(result.counts.repetido, 1);
  const repeated = result.rows.find((row) => row.problem === 'repetido');
  assert.deepEqual(repeated.items.map((entry) => entry.id).sort(), ['M1', 'M2', 'M6']);
  assert.equal(filterSkuProblems(result.rows, { problem: 'sin-sku' }).length, 1);
  assert.equal(filterSkuProblems(result.rows, { query: 'xx-9' }).length, 1);
  const csv = skuProblemsCsv(result.rows);
  assert.match(csv, /SKU repetido en la misma cuenta/);
  assert.match(csv, /https:\/\/ml\/M5/);
});

test('Full: filas por publicación con cobertura; sin logistic_type no hay Full', () => {
  assert.equal(hasFullData([item('M1')]), false);
  const items = [
    item('F1', { logistic_type: 'fulfillment', available_quantity: 0, sku: 'A-1' }),
    item('F2', { logistic_type: 'fulfillment', available_quantity: 30, sku: 'A-2' }),
    item('F3', { logistic_type: 'fulfillment', available_quantity: 5, sku: 'A-3' }),
    item('N1', { logistic_type: 'cross_docking', available_quantity: 99 }),
  ];
  assert.equal(hasFullData(items), true);
  const rows = fullStockRows({ items, economics: [{ id: 'F1', units_30d: 6 }, { id: 'F2', units_30d: 30 }], nickname: { A: 'POLIPLAST SRL' } });
  assert.deepEqual(rows.map((row) => row.id), ['F1', 'F2', 'F3']);
  assert.equal(rows[0].state, 'sin-stock');
  assert.equal(coverText(rows[0]), 'sin stock');
  assert.equal(rows[1].days, 30);
  assert.equal(coverText(rows[2]), 'sin ventas');
  const [account] = fullByAccount(rows);
  assert.deepEqual({ items: account.items, units: account.units, empty: account.empty }, { items: 3, units: 35, empty: 1 });
});

test('itemRow guarda logistic_type e inventory_id (Full) para la migración 20261202_ml_items_full', () => {
  const row = itemRow({ id: 'MLA1', shipping: { logistic_type: 'fulfillment' }, inventory_id: 'INV1' }, 's1');
  assert.equal(row.logistic_type, 'fulfillment');
  assert.equal(row.inventory_id, 'INV1');
  assert.equal(itemRow({ id: 'MLA2' }, 's1').logistic_type, null);
});

test('campanita: pedidos de Shopify despachados/retirados/cancelados de los últimos 3 días', () => {
  const now = Date.parse('2026-12-02T15:00:00Z');
  const news = shopifyOrderNews([
    { id: 'o1:despachado', name: '#1201', kind: 'despachado', delivery: 'SHIPPING', at: '2026-12-02T14:20:12Z' },
    { id: 'o2:retirado', name: '#1190', kind: 'retirado', delivery: 'PICK_UP', at: '2026-11-20T10:00:00Z' },
    { id: 'o3:raro', name: '#1', kind: 'otra-cosa', at: '2026-12-02T10:00:00Z' },
  ], now);
  assert.equal(news.length, 1);
  assert.equal(news[0].title, 'Shopify #1201: se despachó');
  assert.equal(news[0].group, 'Alertas');
  assert.equal(news[0].view, 'shopify');
});

test('Ganancia ML: todas las publicaciones (también sin ventas), filtros y totales', () => {
  const items = [item('M1', { price: 1000, sku: 'S1' }), item('M2', { price: 500, status: 'paused' }), item('M3', { price: 200, seller_id: 'B' })];
  const economics = [{ id: 'M1', units_30d: 2, revenue_30d: 2000, fees_30d: 300, shipping_per_unit: 100 }];
  const onlyActive = economicsView({ items, economics });
  assert.equal(onlyActive.rows.length, 2, 'por defecto solo activas');
  const view = economicsView({ items, economics, statuses: null });
  assert.equal(view.rows.length, 3);
  assert.equal(filterEconomics(view.rows, { ventas: 'sin' }).length, 2);
  assert.equal(filterEconomics(view.rows, { seller: 'B' }).length, 1);
  assert.equal(filterEconomics(view.rows, { estado: 'paused' }).length, 1);
  assert.equal(filterEconomics(view.rows, { query: 's1' }).length, 1);
  const totals = economicsTotals(view.rows);
  assert.deepEqual({ revenue: totals.revenue, fees: totals.fees, shipping: totals.shipping, net: totals.net, selling: totals.selling, total: totals.total }, { revenue: 2000, fees: 300, shipping: 200, net: 1500, selling: 1, total: 3 });
});

test('Catálogo: el link de arriba va a NUESTRA publicación, cada oferta con su link y la tienda por SKU', () => {
  assert.equal(itemLink('MLA123'), 'https://articulo.mercadolibre.com.ar/MLA-123');
  const shopify = shopifyLinks([{ id: 'p1', handle: 'resina-epoxi', status: 'ACTIVE' }, { id: 'p2', handle: 'borrador', status: 'DRAFT' }], [{ product_id: 'p1', sku: 're-1' }, { product_id: 'p2', sku: 'X' }]);
  assert.deepEqual(shopify, { 'RE-1': 'https://poliplaststore.com/products/resina-epoxi' });
  const rows = [{ item_id: 'MLA1', seller_id: 'A', product_id: 'P1', product_name: 'Resina', status: 'competing', our_price: 100, permalink: 'https://www.mercadolibre.com.ar/p/P1' }];
  const items = [{ id: 'MLA1', seller_id: 'A', status: 'active', sku: 'RE-1', permalink: 'https://articulo.mercadolibre.com.ar/MLA-1-resina' }];
  const view = catalogView(rows, { items, shopify });
  assert.equal(view.rows[0].ourLink, 'https://articulo.mercadolibre.com.ar/MLA-1-resina');
  assert.equal(view.rows[0].shopifyLink, 'https://poliplaststore.com/products/resina-epoxi');
  const { offers } = catalogOffers(view.rows[0], view.rows, [{ id: 'MLA9', our_item_id: 'MLA1', added_by: 'catalogo', price: 90, permalink: 'https://ml/otro' }], { items });
  assert.equal(offers.find((offer) => offer.ours).permalink, 'https://articulo.mercadolibre.com.ar/MLA-1-resina');
  assert.equal(offers.find((offer) => !offer.ours).permalink, 'https://ml/otro');
});
