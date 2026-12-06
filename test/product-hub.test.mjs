import test from 'node:test';
import assert from 'node:assert/strict';
import { buildProductHub, filterHub, findInHub, productHubContext, trendFor, asksProductHub } from '../src/product-hub.mjs';

const base = () => ({
  dollar: 1500,
  variants: [{ id: 'v1', sku: 'RE-608-1', name: 'Resina epoxi 1 kg', product_id: 'p1' }, { id: 'v2', sku: 'RE-608-0.450', name: 'Resina epoxi 450 g', product_id: 'p2' }],
  listPrices: { 'RE-608-1': { gross: 30, currency: 'USD' }, 'RE-608-0.450': { gross: 468.91, currency: 'USD' } },
  photos: { p1: 'https://x/foto.webp' },
  nickname: { 1: 'POLIPLAST SRL', 2: 'FOAMFACTORY' },
  items: [
    { id: 'MLA1', seller_id: 1, status: 'active', title: 'Resina Epoxi Cristal 1 Kg', price: 50000, listing_type: 'gold_special', sku: 'RE-608-1', category_id: 'C1', visits_7d: 60, visits_30d: 100, sold_quantity: 900, available_quantity: 10 },
    { id: 'MLA2', seller_id: 2, status: 'active', title: 'Resina Epoxi Cristal 1 Kg Cuotas', price: 56000, listing_type: 'gold_pro', sku: '', variation_skus: [{ id: 9, sku: 'RE-608-1' }], category_id: 'C1', visits_7d: 5, visits_30d: 50 },
    { id: 'MLA3', seller_id: 1, status: 'active', title: 'Resina 450 g', price: 27000, listing_type: 'gold_special', sku: 'RE-608-0.450' },
    { id: 'MLA4', seller_id: 1, status: 'paused', title: 'Pausada', price: 1, sku: 'RE-608-1' },
    { id: 'MLA5', seller_id: 1, status: 'active', title: 'Timbre wifi', price: 40000, listing_type: 'gold_pro', sku: 'TIM-W-MINI-NG' },
  ],
  economics: {
    MLA1: { units_30d: 20, revenue_30d: 1000000, fees_30d: 130000, shipping_per_unit: 5000 },
    MLA2: { units_30d: 5, revenue_30d: 280000, fees_30d: 56000, shipping_per_unit: 5000 },
  },
  health: { MLA1: { quality_level: 'Básica', px_color: 'green' } },
  catalog: { MLA2: { status: 'competing', winner_is_ours: false, price_to_win: 54000, winner_nickname: 'OTRO' } },
  shopify: [{ sku: 're-608-1', price: 60000, status: 'ACTIVE', title: 'Resina 1 kg' }],
  trends: { C1: [{ keyword: 'resina epoxi cristal', rank: 1 }] },
});

test('junta por SKU cotizador, publicaciones activas (también por SKU de variación) y Shopify', () => {
  const rows = buildProductHub(base());
  const resina = rows.find((row) => row.sku === 'RE-608-1');
  assert.equal(resina.ml.length, 2, 'solo activas; la pausada no cuenta');
  assert.equal(resina.list.ars, 45000);
  assert.equal(resina.units30, 25);
  assert.equal(resina.shopify.length, 1);
  assert.equal(rows[0].sku, 'RE-608-1', 'ordena por ventas de 30 días');
});

test('lo que queda por unidad usa la comisión real y el envío medido, y compara Clásica con Premium', () => {
  const resina = buildProductHub(base()).find((row) => row.sku === 'RE-608-1');
  const classic = resina.channels.find((channel) => channel.key === 'ml-gold_special');
  const premium = resina.channels.find((channel) => channel.key === 'ml-gold_pro');
  assert.equal(classic.net, 50000 - 6500 - 5000);
  assert.equal(premium.net, 56000 - 11200 - 5000);
  assert.equal(resina.best.key, 'shopify');
  assert.ok(resina.advice.some((line) => /Clásica deja \$ 700 más/.test(line)) || resina.advice.some((line) => /Premium/.test(line)));
  assert.ok(resina.advice.some((line) => /tendencia/.test(line)));
  assert.ok(resina.advice.some((line) => /Visitas en alza/.test(line)));
});

test('avisos: precio raro, catálogo perdido, calidad básica, Shopify más caro, no está en el cotizador', () => {
  const rows = buildProductHub(base());
  const chica = rows.find((row) => row.sku === 'RE-608-0.450');
  assert.ok(chica.alerts.some((alert) => alert.key === 'precio-raro' && alert.text.startsWith('⚠ Precio raro')));
  const resina = rows.find((row) => row.sku === 'RE-608-1');
  const keys = resina.alerts.map((alert) => alert.key);
  assert.ok(keys.includes('catalogo') && keys.includes('calidad') && keys.includes('shopify-regla'));
  assert.ok(!keys.includes('precio-raro'));
  assert.ok(rows.find((row) => row.sku === 'TIM-W-MINI-NG').alerts.some((alert) => alert.key === 'no-cotizador'));
});

test('sin dólar no inventa el precio de lista en pesos ni marca precio raro', () => {
  const rows = buildProductHub({ ...base(), dollar: null });
  const chica = rows.find((row) => row.sku === 'RE-608-0.450');
  assert.equal(chica.list.ars, null);
  assert.ok(!chica.alerts.some((alert) => alert.key === 'precio-raro'));
});

test('sin ventas la comisión queda sin medir', () => {
  const timbre = buildProductHub(base()).find((row) => row.sku === 'TIM-W-MINI-NG');
  assert.equal(timbre.channels[0].net, null);
  assert.match(timbre.channels[0].note, /sin medir/);
});

test('filtros, búsqueda y contexto para el asistente', () => {
  const rows = buildProductHub(base());
  assert.deepEqual(filterHub(rows, { filter: 'precio-raro' }).map((row) => row.sku), ['RE-608-0.450']);
  assert.equal(filterHub(rows, { query: 'timbre' }).length, 1);
  assert.equal(filterHub(rows, { filter: 'tendencia' })[0].sku, 'RE-608-1');
  assert.equal(findInHub(rows, '¿dónde conviene vender el RE-608-1?')[0].sku, 'RE-608-1');
  assert.equal(findInHub(rows, 'conviene la resina epoxi en cuotas')[0].sku, 'RE-608-1');
  assert.ok(asksProductHub('¿conviene en cuotas?') && asksProductHub('ficha del RE-608-1') && !asksProductHub('hola'));
  const text = productHubContext(findInHub(rows, 'RE-608-1'));
  assert.match(text, /Mercado Libre Clásica/);
  assert.match(text, /queda \$\s38\.500/);
});

test('tendencia: necesita dos palabras del producto en el título', () => {
  assert.ok(trendFor('Resina Epoxi Cristal 1kg', [{ keyword: 'resina epoxi' }]));
  assert.equal(trendFor('Balde 20 litros', [{ keyword: 'resina epoxi' }]), null);
});

import { parseBnaHtml } from '../lib/bna-dollar.mjs';
test('dólar BNA: lee la venta de billetes y no la de divisas', () => {
  const html = `<div id="billetes"><table><thead><tr><th class="fechaCot">20/11/2026</th></tr></thead><tbody><tr><td class="tit">Dolar U.S.A</td><td>1480,00</td><td>1530,00</td></tr></tbody></table></div><div id="divisas"><table><tr><td class="tit">Dolar U.S.A</td><td>1499</td><td>1508</td></tr></table></div>`;
  assert.deepEqual(parseBnaHtml(html), { rate: 1530, buy: 1480, quotationDate: '20/11/2026' });
  assert.equal(parseBnaHtml('<html></html>'), null);
});

test('con ⚠ precio raro la lista no cuenta como el canal que deja más', () => {
  const chica = buildProductHub(base()).find((row) => row.sku === 'RE-608-0.450');
  assert.ok(chica.rarePrice);
  assert.notEqual(chica.best?.key, 'directo');
  assert.ok(chica.advice.some((line) => /no cierra con Mercado Libre/.test(line)));
});

test('ficha por SKU: precio y costo de Contabilium, combo con lo que trae (sin envases), peso y margen', async () => {
  const { buildProductHub, marginFor, filterHub, attachKits } = await import('../src/product-hub.mjs');
  const rows = attachKits(buildProductHub({
    variants: [{ id: 'v1', sku: 'KT-618-10', name: 'Kit Poliplus 10 kg', product_id: 'p1' }],
    shopify: [{ sku: 'KT-618-10', price: 121000, status: 'ACTIVE', title: 'Kit', url: 'https://tienda.example/kit', weight_grams: 11000 }],
    costs: [{ sku: 'KT-618-10', cost: 50000, currency: 'ARS', source: 'contabilium', detail: { precioFinal: 130000 } }],
    dollar: 1600,
  }), [{ sku: 'KT-618-10', componentes: [{ sku: 'POL-1', descripcion: 'Poliol 618', kg: 4.8 }, { sku: 'ISO-1', descripcion: 'Isocianato', kg: 5.2 }, { sku: 'BAL-1', descripcion: 'Balde 10 L', kg: 1 }] }]);
  const row = rows[0];
  assert.equal(row.kind, 'combo');
  assert.deepEqual(row.components.map((part) => part.name), ['Poliol 618', 'Isocianato']);
  assert.equal(row.weight, 11000);
  assert.equal(row.contabilium.ars, 130000);
  assert.equal(row.shopify[0].url, 'https://tienda.example/kit');
  const margin = marginFor(121000, row, 1600);
  assert.equal(margin.amount, Math.round(121000 / 1.21 - 50000));
  assert.equal(filterHub(rows, { filter: 'combos' }).length, 1);
  assert.equal(marginFor(100, { cost: null }, 1600), null);
  // 01/12: el precio de venta de Contabilium está en PESOS aunque el costo esté en USD (antes salía × dólar: $ 59 millones).
  const usd = buildProductHub({ variants: [{ id: 'v2', sku: 'PS-810ML-1', name: 'Penosil', product_id: 'p2' }], costs: [{ sku: 'PS-810ML-1', cost: 6.7, currency: 'USD', source: 'contabilium', detail: { precioFinal: 36723.2 } }], dollar: 1630 })[0];
  assert.equal(usd.contabilium.ars, 36723);
  assert.equal(usd.contabilium.usd, 22.53, 'regla de Felipe: pesos ÷ dólar BNA, en USD');
});

test('productos: sin foto propia muestra la de Mercado Libre aunque la miniatura venga con http:// (06/12)', () => {
  const rows = buildProductHub({ items: [{ id: 'MLA1', seller_id: 1, title: 'EASYSPRAY', status: 'active', price: 100, sku: 'PS-810ML-1', thumbnail: 'http://http2.mlstatic.com/D_1.jpg', picture_url: '' }] });
  const row = rows.find((r) => r.sku === 'PS-810ML-1');
  assert.equal(row.photo, 'https://http2.mlstatic.com/D_1.jpg');
});
