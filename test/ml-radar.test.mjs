import test from 'node:test';
import assert from 'node:assert/strict';
import { coverage, filterRadar, mlRadar, perUnit, trendMoves } from '../src/ml-radar.mjs';

const kw = (list) => list.map((keyword, index) => ({ keyword, rank: index + 1, url: `https://listado.mercadolibre.com.ar/${keyword.replace(/ /g, '-')}` }));
const trends = [
  { category_id: 'MLA1', taken_on: '2026-11-20', category_name: 'Resinas', keywords: kw(['resina epoxi', 'resina uv', 'molde silicona', 'resina liquida', 'pigmento mica', 'resina mesas', 'resina para mesas']) },
  { category_id: 'MLA1', taken_on: '2026-11-26', category_name: 'Resinas', keywords: kw(['resina epoxi', 'resina uv', 'molde silicona', 'resina liquida', 'pigmento mica', 'resina para mesas']) },
  { category_id: 'MLA1', taken_on: '2026-12-03', category_name: 'Resinas', keywords: kw(['resina epoxi', 'resina para mesas', 'kit resina rio', 'resina uv', 'molde silicona', 'pigmento mica cristal', 'resina liquida']) },
];
const items = [
  { id: 'MLA10', seller_id: '1', title: 'Resina Epoxi Cristal 1 Kg Poxiplast', status: 'active', category_id: 'MLA1', price: 30000 },
  { id: 'MLA11', seller_id: '1', title: 'Resina Uv Transparente 200 g', status: 'active', category_id: 'MLA1', price: 9000 },
  { id: 'MLA12', seller_id: '1', title: 'Pigmento Mica Perlado 10 g', status: 'active', category_id: 'MLA1', price: 3000 },
  { id: 'MLA20', seller_id: '1', title: 'Balde Plástico 20 L Con Tapa', status: 'active', category_id: 'MLA2', price: 5000 },
];
const economics = [
  { id: 'MLA10', units_30d: 40, revenue_30d: 1200000, fees_30d: 220000, shipping_per_unit: 3000 },
  { id: 'MLA20', units_30d: 20, revenue_30d: 100000, fees_30d: 19000, shipping_per_unit: 4000 },
];
const catalog = [
  { item_id: 'MLA10', seller_id: '1', product_name: 'Resina Epoxi Cristal 1 Kg', our_price: 30000, status: 'competing', price_to_win: 28500, others_count: 2 },
  { item_id: 'MLA20', seller_id: '1', product_name: 'Balde 20 L', our_price: 5000, status: 'competing', price_to_win: 4500, others_count: 6 },
  { item_id: 'MLA11', seller_id: '1', product_name: 'Resina UV 200 g', our_price: 9000, status: 'competing', price_to_win: 5000, others_count: 4 },
  { item_id: 'MLA12', seller_id: '1', product_name: 'Pigmento Mica 10 g', our_price: 3000, status: 'winning', price_to_win: null, others_count: 1 },
];

test('Radar: movimiento de tendencias contra hace 7 días', () => {
  const moves = trendMoves(trends);
  const mesas = moves.find((move) => move.keyword === 'resina para mesas');
  assert.equal(mesas.before, 6); assert.equal(mesas.up, 4); assert.equal(mesas.since, '2026-11-26');
  const rio = moves.find((move) => move.keyword === 'kit resina rio');
  assert.equal(rio.isNew, true); assert.equal(rio.up, null);
});

test('Radar: cobertura de títulos (completa, parcial en la categoría, nada)', () => {
  assert.equal(coverage('resina epoxi', items, 'MLA1').full, true);
  const partial = coverage('pigmento mica cristal', items, 'MLA1');
  assert.equal(partial.full, false); assert.equal(partial.partial.item.id, 'MLA12'); assert.deepEqual(partial.partial.missing, ['cristal']);
  assert.equal(coverage('kit resina rio', items, 'MLA1').partial, null);
});

test('Radar: lo que queda por unidad', () => {
  const unit = perUnit(economics[0]);
  assert.equal(unit.units, 40); assert.equal(Math.round(unit.queda), 21500); assert.equal(unit.ganancia, null);
  assert.equal(perUnit({ units_30d: 0 }), null);
  assert.equal(Math.round(perUnit({ ...economics[0], unit_cost: 10000 }).ganancia), 11500);
});

test('Radar: oportunidades con puntaje, porqué y qué hacer', () => {
  const radar = mlRadar({ trends, catalog, items, economics, nickname: { 1: 'POLIPLAST' } });
  const byId = Object.fromEntries(radar.rows.map((row) => [row.id, row]));
  // Búsquedas que suben y no tenemos.
  const mesas = byId['publicar:MLA1:resina para mesas'];
  assert.ok(mesas); assert.match(mesas.why, /subió 4 puestos/); assert.match(mesas.todo, /publicarlo/);
  assert.ok(byId['publicar:MLA1:kit resina rio']);
  // Lo que ya cubrimos no aparece.
  assert.ok(!radar.rows.some((row) => row.what === '«resina epoxi»'));
  // Título casi: le falta «cristal».
  const titulo = radar.rows.find((row) => row.kind === 'titulo');
  assert.equal(titulo.itemId, 'MLA12'); assert.match(titulo.todo, /cristal/);
  // Catálogo cerca y conviene: −5 %, queda plata.
  const epoxi = byId['catalogo:MLA10'];
  assert.match(epoxi.todo, /Bajar a \$ 28\.500/); assert.match(epoxi.why, /pocas ofertas/);
  // Balde: bajar 500 deja menos que nada → no conviene.
  const balde = byId['catalogo:MLA20'];
  assert.match(balde.todo, /No conviene/);
  assert.ok(epoxi.score > balde.score);
  // Resina UV: −44 % no es «cerca»; el que ganamos no aparece.
  assert.ok(!byId['catalogo:MLA11']); assert.ok(!byId['catalogo:MLA12']);
  for (const row of radar.rows) { assert.ok(row.score >= 0 && row.score <= 100); assert.ok(['alto', 'medio', 'bajo'].includes(row.impact)); }
  assert.deepEqual(radar.faltan, []);
  assert.equal(radar.counts.total, radar.rows.length);
  assert.equal(filterRadar(radar.rows, { kind: 'catalogo' }).length, radar.counts.catalogo);
  assert.equal(filterRadar(radar.rows, { text: 'mesas' }).length, 1);
});

test('Radar: sin datos lo dice', () => {
  const empty = mlRadar({});
  assert.equal(empty.enough, false); assert.equal(empty.rows.length, 0);
  assert.ok(empty.faltan.length >= 3);
  const oneDay = mlRadar({ trends: [trends[2]], items });
  assert.ok(oneDay.faltan.some((text) => /un solo día/.test(text)));
});

// 03/12 (Felipe: «Radar ML que sea RADAR, dentro de Mercado Libre en ciertos perfiles; en Gerencia dentro de Canales»).
test('RADAR: cada oportunidad trae su canal (hoy Mercado Libre) y se puede filtrar por canal', async () => {
  const { RADAR_CANALES } = await import('../src/ml-radar.mjs');
  const radar = mlRadar({ trends, catalog, items, economics });
  assert.ok(radar.rows.length > 0);
  assert.ok(radar.rows.every((row) => row.canal === 'ml'));
  assert.equal(RADAR_CANALES.ml, 'Mercado Libre');
  assert.equal(filterRadar(radar.rows, { canal: 'shopify' }).length, 0);
  assert.equal(filterRadar(radar.rows, { canal: 'ml' }).length, radar.rows.length);
});

test('RADAR: pestaña propia de Mercado Libre (mercadolibre.radar) para administradores, Gerencia y Comercial; el resto con tilde', async () => {
  const { ML_SECTIONS, ML_TABS } = await import('../src/screen-tabs.mjs');
  const { accessAllows, childKey } = await import('../src/team-access.mjs');
  const { GERENCIA_KEYS, SUBMODULES, OPT_IN } = await import('../src/poliplast-app-plan.mjs');
  assert.deepEqual(ML_SECTIONS.find((section) => section.key === 'radar'), { key: 'radar', label: 'RADAR', leaves: ['radar'], permission: 'radar' });
  assert.ok(!ML_SECTIONS.find((section) => section.key === 'mercado').leaves.includes('radar'));
  assert.ok(ML_TABS.some((tab) => tab.id === 'radar' && tab.label === 'RADAR'));
  assert.equal(childKey('mercadolibre', 'RADAR'), 'mercadolibre.radar');
  assert.ok(OPT_IN.has('mercadolibre.radar'));
  const sees = (role, overrides = {}) => accessAllows({ role, overrides }, 'mercadolibre', 'RADAR');
  assert.equal(sees('admin'), true);
  assert.equal(sees('gerencia'), true);
  assert.equal(sees('comercial'), true);
  assert.equal(sees('jefe_ventas'), false);
  assert.equal(sees('jefe_ventas', { 'mercadolibre.radar': true }), true);
  assert.equal(sees('comercial', { 'mercadolibre.radar': false }), false);
  // Gerencia ya no tiene la pestaña «Radar ML».
  assert.ok(!GERENCIA_KEYS.includes('gerencia.radar-ml'));
  assert.ok(!SUBMODULES.gerencia.includes('Radar ML'));
  const { GERENCIA_TABS, gerenciaTabsFor } = await import('../src/gerencia-tabs.mjs');
  assert.ok(!GERENCIA_TABS.some((tab) => tab.id === 'radar-ml'));
  // Un permiso viejo guardado (gerencia.radar-ml) no rompe nada.
  assert.ok(gerenciaTabsFor({ role: 'gerencia', overrides: { 'gerencia.radar-ml': true } }).some((tab) => tab.id === 'canales'));
});
