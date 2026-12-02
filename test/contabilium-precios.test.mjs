import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { priceRowsFromRpc, withContabiliumPrices } from '../src/contabilium-precios.mjs';
import { pricesBySku } from '../src/stock-prices.mjs';

test('priceRowsFromRpc: solo precio, nunca costo', () => {
  const rows = priceRowsFromRpc([{ sku: 'ABC-1', precio: 100, precio_final: 121 }, { sku: '' }, null]);
  assert.deepEqual(rows, [{ sku: 'ABC-1', source: 'contabilium', cost: null, currency: null, detail: { precio: 100, precioFinal: 121 } }]);
});

test('withContabiliumPrices: con permiso de costos no pide nada aparte', async () => {
  let calls = 0;
  const rows = [{ sku: 'A', source: 'contabilium', cost: 5, detail: { precioFinal: 10 } }];
  const out = await withContabiliumPrices(rows, async () => { calls += 1; return []; });
  assert.equal(out, rows);
  assert.equal(calls, 0);
});

test('withContabiliumPrices: sin permiso suma los precios de la función de la base', async () => {
  const out = await withContabiliumPrices([], async () => [{ sku: 'A', precio: 100, precio_final: 121 }]);
  assert.equal(out.length, 1);
  const map = pricesBySku({ costs: out, rate: 1000 });
  assert.deepEqual(map.get('A').contabilium, { ars: 121, usd: 0.12 });
  assert.equal(map.get('A').cost, null);
});

test('withContabiliumPrices: si la función falla o no existe, sigue sin precios (no rompe)', async () => {
  const out = await withContabiliumPrices([], async () => { throw new Error('function does not exist'); });
  assert.deepEqual(out, []);
  assert.deepEqual(await withContabiliumPrices(null, async () => null), []);
});

test('migración de seguridad: costos con permiso, facturación sin expedición', () => {
  const sql = readFileSync(new URL('../supabase/migrations/20261202_seguridad_costos_y_expedicion.sql', import.meta.url), 'utf8');
  for (const table of ['contabilium_comprobantes', 'contabilium_items', 'contabilium_clientes', 'ml_item_economics']) {
    assert.match(sql, new RegExp(`create policy ${table}_read on public\\.${table}\\s+for select to authenticated using \\(\\(select public\\.is_poliplast_oficina\\(\\)\\)\\)`));
  }
  for (const policy of ['product_costs_read', 'product_costs_write', 'product_costs_update']) assert.match(sql, new RegExp(`create policy ${policy} on public\\.product_costs`));
  assert.doesNotMatch(sql.split('create policy product_costs_read')[1], /is_poliplast_crm_user/);
  assert.match(sql, /'expedicion@grupopoliplast\.com\.ar'/);
  assert.match(sql, /revoke all on function public\.contabilium_precios_sku\(\) from public, anon/);
  assert.doesNotMatch(sql, /rentabilidad'/);
});
