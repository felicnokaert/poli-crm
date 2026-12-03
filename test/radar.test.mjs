// RADAR unificado (03/12, Felipe: «un solo RADAR de Mercado Libre, Shopify y venta directa, con filtros»).
import test from 'node:test';
import assert from 'node:assert/strict';
import { CANAL_IDS, RADAR_CANALES, RADAR_TIPOS, directRadar, filterRadarRows, radarCounts, radarJunto, shopifyRadar, tiposDe } from '../src/radar.mjs';
import { mlRadar } from '../src/ml-radar.mjs';
import { RADAR_TABS } from '../src/screen-tabs.mjs';
import { accessAllows, childKey } from '../src/team-access.mjs';
import { OPT_IN, SUBMODULES } from '../src/poliplast-app-plan.mjs';

const products = [
  { id: 1, title: 'Balde Plástico 20 L', status: 'ACTIVE' },
  { id: 2, title: 'Resina Epoxi 1 kg', status: 'ACTIVE' },
  { id: 3, title: 'Borrador viejo', status: 'ARCHIVED' },
];
const variants = [
  { id: 11, product_id: 1, sku: 'BL-20', price: 6000, inventory_quantity: 10, title: 'Default Title' },
  { id: 21, product_id: 2, sku: 'RE-1', price: 9000, inventory_quantity: 0, inventory_policy: 'DENY', title: 'Default Title' },
];
const mlItems = [
  { id: 'MLA1', seller_id: '1', sku: 'BL-20', title: 'Balde Plástico 20 L Con Tapa', price: 5000, status: 'active', available_quantity: 0, sold_quantity: 100, permalink: 'https://ml/1' },
  { id: 'MLA2', seller_id: '1', sku: 'RE-1', title: 'Resina Epoxi Cristal 1 Kg', price: 10000, status: 'active', available_quantity: 5, sold_quantity: 50, permalink: 'https://ml/2' },
  { id: 'MLA3', seller_id: '1', sku: 'PG-30', title: 'Pigmento En Pasta 30 g Negro', price: 3000, status: 'active', available_quantity: 20, sold_quantity: 40, visits_30d: 900, pictures_count: 4, permalink: 'https://ml/3' },
  { id: 'MLA4', seller_id: '1', sku: 'XX-9', title: 'Algo Sin Ventas', price: 1000, status: 'active', available_quantity: 1, sold_quantity: 0 },
];

test('RADAR Shopify: reusa Faltan en Shopify, la regla ML − 10 % y el cruce de stock', () => {
  const rows = shopifyRadar({ products, variants, mlItems });
  const kinds = Object.fromEntries(rows.map((row) => [row.id, row.kind]));
  assert.equal(kinds['faltan:PG-30'], 'faltan', 'se vende en ML y no está en la tienda');
  assert.ok(!rows.some((row) => row.id === 'faltan:XX-9'), 'sin ventas no entra');
  assert.equal(kinds['precio:1'], 'precio', 'Shopify 6000 contra objetivo 4500');
  assert.ok(!rows.some((row) => row.id === 'precio:2'), 'RE-1 está dentro de la regla (9000 = 10000 − 10 %)');
  assert.equal(kinds['sobreventa:1'], 'sobreventa');
  assert.equal(kinds['reponer:2'], 'reponer');
  const precio = rows.find((row) => row.id === 'precio:1');
  assert.match(precio.why, /más caro/);
  assert.match(precio.todo, /Bajar a \$ 4\.500/);
  assert.deepEqual(precio.go, { view: 'productos', filter: 'shopify-regla' });
  for (const row of rows) {
    assert.equal(row.canal, 'shopify');
    assert.ok(row.score >= 0 && row.score <= 100);
    assert.ok(['alto', 'medio', 'bajo'].includes(row.impact));
    assert.ok(row.what && row.why && row.todo, row.id);
  }
  // Lo decidido en Faltan en Shopify («No lo vamos a subir») no vuelve a aparecer.
  assert.ok(!shopifyRadar({ products, variants, mlItems, decisions: { 'PG-30': { state: 'no_subir' } } }).some((row) => row.id === 'faltan:PG-30'));
  assert.deepEqual(shopifyRadar({ products: [], variants, mlItems }), []);
});

const today = '2026-12-03';
const clients = [
  { id: 'c1', company: 'Aislaciones Sur', mainProduct: 'espuma' },
  { id: 'c2', company: 'Carpintería Norte', lastQuotedAt: '2026-11-23' },
  { id: 'c3', company: 'Náutica Delta' },
  { id: 'c4', company: 'Sin datos SRL' },
];
const base = new Map([
  ['c1', { status: 'activo', frequencyDays: 30, purchases24: 8, daysSince: 75, big: true, total24: 9000000, lastPurchase: '2026-09-19' }],
  ['c2', { status: 'activo', purchases24: 1, daysSince: 200, total24: 100000, lastPurchase: '2026-05-17' }],
  ['c3', { status: 'dormido', purchases24: 4, recurrent: true, big: false, daysSince: 200, total24: 500000, lastPurchase: '2026-05-17' }],
]);

test('RADAR venta directa: las mismas colas de Prospección → Hoy, con su porqué y adónde ir', () => {
  const rows = directRadar({ clients, base, today });
  const byId = Object.fromEntries(rows.map((row) => [row.id, row]));
  assert.equal(byId['atrasado:c1'].kind, 'atrasado');
  assert.match(byId['atrasado:c1'].why, /45 días más de lo habitual/);
  assert.deepEqual(byId['atrasado:c1'].go, { view: 'prospecting', queue: 'atrasados', clientId: 'c1' });
  assert.equal(byId['cotizo:c2'].kind, 'cotizo');
  assert.equal(byId['reactivar:c3'].kind, 'reactivar');
  assert.ok(!rows.some((row) => row.id.endsWith(':c4')));
  assert.ok(rows.every((row) => row.canal === 'directa'));
  // Sin facturación no inventa nada.
  assert.deepEqual(directRadar({ clients, base: new Map(), today }), []);
  // Lo trabajado hace poco (contactLog) no vuelve (enfriamiento de la cola).
  const worked = clients.map((client) => (client.id === 'c1' ? { ...client, contactLog: [{ queue: 'atrasados', at: '2026-12-01T12:00:00Z' }] } : client));
  assert.ok(!directRadar({ clients: worked, base, today }).some((row) => row.id === 'atrasado:c1'));
});

test('RADAR junto: un solo orden por puntaje, cuenta por canal, tipo e impacto y filtra', () => {
  const ml = mlRadar({
    trends: [
      { category_id: 'MLA9', taken_on: '2026-11-26', category_name: 'Resinas', keywords: [{ keyword: 'resina uv', rank: 1 }, { keyword: 'kit resina rio', rank: 9 }] },
      { category_id: 'MLA9', taken_on: '2026-12-03', category_name: 'Resinas', keywords: [{ keyword: 'resina uv', rank: 1 }, { keyword: 'kit resina rio', rank: 2 }] },
    ],
    items: [{ id: 'MLA2', seller_id: '1', title: 'Resina Epoxi Cristal 1 Kg', status: 'active', category_id: 'MLA9' }],
  });
  const shopify = shopifyRadar({ products, variants, mlItems });
  const directa = directRadar({ clients, base, today });
  const { rows, counts } = radarJunto({ ml, shopify, directa });
  assert.equal(rows.length, ml.rows.length + shopify.length + directa.length);
  for (let index = 1; index < rows.length; index += 1) assert.ok(rows[index - 1].score >= rows[index].score, 'ordenado de mayor a menor');
  assert.ok(ml.rows.length > 0);
  assert.ok(rows.filter((row) => row.canal === 'ml').every((row) => row.go?.view === 'mercadolibre'), 'Mercado Libre lleva a su pestaña');
  assert.equal(counts.canal.ml, ml.rows.length);
  assert.equal(counts.canal.shopify, shopify.length);
  assert.equal(counts.canal.directa, directa.length);
  assert.equal(counts.alto + counts.medio + counts.bajo, counts.total);
  assert.deepEqual(radarCounts(filterRadarRows(rows, { canal: 'shopify' })).canal, { shopify: shopify.length });
  assert.ok(filterRadarRows(rows, { kind: 'precio' }).every((row) => row.kind === 'precio'));
  assert.ok(filterRadarRows(rows, { impact: 'alto' }).every((row) => row.impact === 'alto'));
  assert.equal(filterRadarRows(rows, { text: 'carpinteria' })[0].id, 'cotizo:c2', 'busca sin acentos');
  // Un canal que la persona no ve (null) no suma nada.
  assert.equal(radarJunto({ ml: null, shopify, directa: null }).rows.length, shopify.length);
});

test('RADAR: los tipos son de un canal y se eligen según el canal', () => {
  assert.deepEqual(CANAL_IDS, ['ml', 'shopify', 'directa']);
  for (const info of Object.values(RADAR_TIPOS)) assert.ok(info.canal in RADAR_CANALES);
  assert.deepEqual(tiposDe(CANAL_IDS, 'shopify').map(([id]) => id), ['faltan', 'precio', 'sobreventa', 'reponer']);
  assert.ok(tiposDe(['ml']).every(([, info]) => info.canal === 'ml'));
});

test('RADAR en «Qué ve»: módulo propio con un permiso por canal (radar.ml, radar.shopify, radar.directa)', () => {
  assert.deepEqual(RADAR_TABS.map((tab) => tab.id), ['todos', 'ml', 'shopify', 'directa']);
  assert.deepEqual(SUBMODULES.radar, ['Canal Mercado Libre', 'Canal Shopify', 'Canal venta directa']);
  assert.equal(childKey('radar', 'Canal Mercado Libre'), 'radar.ml');
  assert.equal(childKey('radar', 'Canal Shopify'), 'radar.shopify');
  assert.equal(childKey('radar', 'Canal venta directa'), 'radar.directa');
  assert.ok(OPT_IN.has('radar.directa'));
  const sees = (role, child = '', overrides = {}) => accessAllows({ role, overrides }, 'radar', child);
  for (const role of ['admin', 'gerencia', 'jefe_ventas', 'comercial']) {
    assert.equal(sees(role), true, role);
    assert.equal(sees(role, 'Canal Mercado Libre'), true, role);
    assert.equal(sees(role, 'Canal Shopify'), true, role);
  }
  for (const role of ['admin', 'gerencia', 'jefe_ventas']) assert.equal(sees(role, 'Canal venta directa'), true, role);
  assert.equal(sees('comercial', 'Canal venta directa'), false, 'el comercial no ve la facturación de toda la empresa sin tilde');
  assert.equal(sees('comercial', 'Canal venta directa', { 'radar.directa': true }), true);
  for (const role of ['administrativo', 'deposito', 'expedicion']) assert.equal(sees(role), false, role);
  assert.equal(accessAllows({ overrides: {} }, 'radar'), false, 'sin perfil no lo ve (módulo nuevo)');
});
