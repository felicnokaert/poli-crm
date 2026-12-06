// 6/12 (Felipe: «Activo con stock 0 · 6 de 188»): Mejoras no leía inventory_policy de las variantes y contaba como
// «stock 0» a los productos que siguen vendiendo sin stock (CONTINUE). La lectura tiene que traer esa columna.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { shopifyEntries } from '../src/improvement-center.mjs';

test('Mejoras lee inventory_policy y weight_grams de las variantes de Shopify', () => {
  const src = readFileSync(new URL('../src/ImprovementCenter.jsx', import.meta.url), 'utf8');
  const line = src.split('\n').find((l) => l.includes('from("shopify_variants")'));
  assert.match(line, /inventory_policy/);
  assert.match(line, /weight_grams/);
});

test('un producto activo en 0 que sigue vendiendo sin stock no es «stock 0»', () => {
  const products = [{ id: 'p', status: 'ACTIVE', total_inventory: 0, tracks_inventory: true, description_length: 100, seo_title: 'x', media_count: 3 }];
  const variants = [{ id: 'v', product_id: 'p', sku: 'A-1', price: 10, inventory_quantity: 0, inventory_policy: 'CONTINUE', weight_grams: 100 }];
  const entry = shopifyEntries(products, variants).entries.find((row) => row.key === 'stock_cero');
  assert.equal(entry.count, 0);
});
