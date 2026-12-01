import test from 'node:test';
import assert from 'node:assert/strict';
import { comparePrice, packFromSku, packFromTitle, packOf } from '../src/ml-pack.mjs';
import { catalogView, filterCatalog } from '../src/ml-catalog-view.mjs';
import { competitionRows } from '../src/ml-competition-view.mjs';

test('pack por SKU y título', () => {
  assert.equal(packFromSku('PS-EMPU46M-12+-L47-1'), 12);
  assert.equal(packFromSku('PS-EMPU46M-1'), 1);
  assert.equal(packFromSku('RE-608-750'), 1);
  assert.equal(packFromSku('PG-30GR-NE'), 1);
  assert.equal(packFromTitle('Espuma Pu-46 750ml Pack X 6'), 6);
  assert.equal(packFromTitle('Espuma Pu-46 x 750 ml'), 1);
  assert.equal(packOf({ sku: 'PS-EMPU46M-1', title: 'Kit x3 espuma' }), 3);
});

test('compara por unidad cuando el pack lo explica y no da % engañoso si no', () => {
  const unit = comparePrice({ ours: 370500, theirs: 19000, ourPack: 12, theirPack: 1 });
  assert.equal(unit.issue, 'otra-presentacion');
  assert.equal(unit.perUnit, true);
  assert.ok(unit.pct > 50 && unit.pct < 70);
  const odd = comparePrice({ ours: 76908, theirs: 19844 });
  assert.equal(odd.issue, 'precio-raro');
  assert.equal(odd.pct, null);
  assert.equal(comparePrice({ ours: 21000, theirs: 19000 }).issue, null);
});

test('catálogo: el pack x12 en la página de 1 unidad va a Revisar, no a Perdemos', () => {
  const rows = [
    { item_id: 'MLA1', product_name: 'Espuma PU-46 Manual 750ml', our_price: 370500, cheapest_price: 19000, price_to_win: 27789, status: 'competing' },
    { item_id: 'MLA2', product_name: 'Otra cosa', our_price: 21000, cheapest_price: 19000, price_to_win: 18900, status: 'competing' },
  ];
  const items = [{ id: 'MLA1', sku: 'PS-EMPU46M-12+-L47-1', status: 'paused' }, { id: 'MLA2', sku: 'X-1', status: 'active' }];
  const view = catalogView(rows, { items });
  const pack = view.rows.find((row) => row.item_id === 'MLA1');
  assert.equal(pack.state.label, 'Revisar');
  assert.equal(pack.cut, null);
  assert.equal(pack.listing, 'pausada');
  assert.match(pack.issue, /pack x12/);
  assert.equal(view.counts.losing, 1);
  assert.equal(view.counts.review, 1);
  assert.deepEqual(filterCatalog(view.rows, { state: 'pierdo' }).map((row) => row.item_id), ['MLA2']);
  assert.deepEqual(filterCatalog(view.rows, { state: 'revisar' }).map((row) => row.item_id), ['MLA1']);
});

test('seguimiento: nuestra publicación pack compara por unidad', () => {
  const [row] = competitionRows({
    competitors: [{ id: 'MLA9', title: 'Espuma PU-46 750ml', price: 19000, our_item_id: 'MLA1' }],
    ours: [{ id: 'MLA1', sku: 'PS-EMPU46M-12', price: 370500 }],
    today: '2026-12-01',
  });
  assert.equal(row.perUnit, true);
  assert.match(row.priceIssue, /por unidad/);
});

test('chequeo diario de ML: revisar, perdemos y sin SKU', async () => {
  const { mlDailyCheck } = await import('../src/crm-alerts.mjs');
  const alerts = mlDailyCheck({
    catalog: [
      { item_id: 'MLA1', product_name: 'Espuma PU-46 750ml', our_price: 370500, cheapest_price: 19000, status: 'competing' },
      { item_id: 'MLA2', product_name: 'Otra', our_price: 21000, cheapest_price: 19000, price_to_win: 18900, status: 'competing' },
    ],
    mlItems: [
      { id: 'MLA1', sku: 'PS-EMPU46M-12', status: 'paused' },
      { id: 'MLA2', sku: 'X-1', status: 'active' },
      { id: 'MLA3', sku: '', status: 'active' },
    ],
  });
  assert.deepEqual(alerts.map((alert) => alert.type), ['ml-catalogo-revisar', 'ml-catalogo-perdemos', 'ml-sin-sku']);
  assert.equal(alerts[0].link.tab, 'competencia');
});

test('publicidad en vivo: ACOS contra el objetivo de la campaña', async () => {
  const { acosVerdict } = await import('./helpers/load-jsx.mjs').then((m) => m.loadJsxModule('src/MlAdsLive.jsx'));
  assert.equal(acosVerdict({ acos: 0.05, acosTarget: 10, cost: 1 })[1], 'ok');
  assert.equal(acosVerdict({ acos: 0.3, acosTarget: 10, cost: 1 })[1], 'bad');
  assert.equal(acosVerdict({ acos: null, cost: 100 })[0], 'Gasta sin ventas');
  assert.equal(acosVerdict({ acos: 0.1, acosTarget: null, cost: 1 })[0], 'Sin objetivo');
});

test('catálogo: si gana otra publicación nuestra no es «Perdemos»', () => {
  const rows = [{ item_id: 'MLA1', seller_id: 'A', product_name: 'Resina 750 g', our_price: 38000, cheapest_price: 37500, price_to_win: 37000, status: 'competing', winner_item_id: 'MLA2' }];
  const items = [{ id: 'MLA1', seller_id: 'A', sku: 'RE-1', status: 'active' }, { id: 'MLA2', seller_id: 'B', sku: 'RE-1', status: 'active' }];
  const view = catalogView(rows, { items, nickname: { A: 'POLIPLAST SRL', B: 'FOAMFACTORY' } });
  assert.equal(view.rows[0].state.label, 'Gana otra publicación nuestra');
  assert.match(view.rows[0].winner, /FOAMFACTORY/);
  assert.equal(view.counts.losing, 0);
  assert.equal(view.counts.own, 1);
  assert.deepEqual(filterCatalog(view.rows, { state: 'pierdo' }), []);
  assert.equal(filterCatalog(view.rows, { state: 'propio' }).length, 1);
});
