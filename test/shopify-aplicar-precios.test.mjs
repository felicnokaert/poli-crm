// 11/12 (Felipe): corregir precios de Shopify desde Productos (ML − 10 % con ML tachado). Todo con respuestas simuladas:
// ninguna prueba escribe en la tienda real.
import "./setup-dom.mjs"; // arma el DOM (jsdom) también si se corre este archivo solo: node --test <archivo>
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { priceCandidates, candidateSummary, changePayload, batches, appendLog } from '../src/shopify-apply-prices.mjs';
import { applyShopifyPrices, checkChange, cleanChanges, LOG_KEY } from '../lib/shopify-prices-write.mjs';
import { shopifyAdmin } from '../lib/shopify.mjs';
import { loadJsxModule } from './helpers/load-jsx.mjs';

afterEach(cleanup);

const P1 = 'gid://shopify/Product/1';
const P2 = 'gid://shopify/Product/2';
const P3 = 'gid://shopify/Product/3';
const V = (n) => `gid://shopify/ProductVariant/${n}`;
const products = [{ id: P1, title: 'Resina epoxi', status: 'ACTIVE' }, { id: P2, title: 'Balde', status: 'ACTIVE' }, { id: P3, title: 'Borrador', status: 'DRAFT' }];
const variants = [
  { id: V(1), product_id: P1, sku: 're-608-1', title: '1 kg', price: 100000, compare_at_price: null }, // ML 100.000 → 90.000: bajar
  { id: V(2), product_id: P1, sku: 'RE-608-3', title: '3 kg', price: 120000, compare_at_price: null }, // ML 150.000 → 135.000: subir
  { id: V(3), product_id: P2, sku: 'BL 10', title: 'Default Title', price: 18000, compare_at_price: 15000 }, // ML 20.000 → 18.000: solo tachado
  { id: V(4), product_id: P2, sku: 'BL-10-5', title: 'x5', price: 1000, compare_at_price: null }, // enorme: revisar
  { id: V(5), product_id: P2, sku: 'BL-OK', title: 'ok', price: 9000, compare_at_price: 10000 }, // dentro de la regla con tachado: nada
  { id: V(6), product_id: P3, sku: 'RE-608-1', title: 'draft', price: 1, compare_at_price: null }, // no activo
];
// Filas de Productos: ml[0] es la publicación de referencia (la activa que más vendió en 30 días; ya viene ordenada).
const hub = (sku, price, id = `MLA${price}`) => ({ sku, ml: [{ id, price, account: 'POLIPLAST', permalink: `https://ml/${id}` }] });
const hubRows = [hub('RE-608-1', 100000), hub('RE-608-3', 150000), hub('BL10', 20000), hub('BL-10-5', 20000), hub('BL-OK', 10000)];

test('candidatos: misma regla que promoChange, solo activos, el de diferencia enorme no se puede tildar', () => {
  const list = priceCandidates({ hubRows, variants, products });
  const by = Object.fromEntries(list.map((item) => [item.id, item]));
  assert.equal(list.length, 4);
  assert.deepEqual([by[V(1)].kind, by[V(1)].newPrice, by[V(1)].newCompareAt], ['bajar', 90000, 100000]);
  assert.deepEqual([by[V(2)].kind, by[V(2)].newPrice, by[V(2)].newCompareAt], ['subir', 135000, 150000]);
  assert.deepEqual([by[V(3)].kind, by[V(3)].newPrice, by[V(3)].newCompareAt], ['tachado', 18000, 20000]); // SKU con espacio = BL10
  assert.equal(by[V(4)].kind, 'revisar');
  assert.equal(by[V(4)].selectable, false);
  assert.match(by[V(4)].reason, /50 %/);
  assert.equal(by[V(5)], undefined);
  assert.equal(by[V(6)], undefined);
  assert.deepEqual(candidateSummary(list), { total: 4, selectable: 3, bajar: 1, subir: 1, cargar: 0, tachado: 1, revisar: 1 });
  assert.deepEqual(Object.keys(changePayload(by[V(1)])).sort(), ['compareAt', 'id', 'mlPrice', 'price', 'productId', 'sku', 'title', 'variantTitle']);
  assert.deepEqual(batches([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
  assert.equal(appendLog(Array(600).fill({}), [{ a: 1 }]).length, 500);
});

// --- Servidor ---
const live = {
  [V(1)]: { id: V(1), sku: 'RE-608-1', title: '1 kg', price: '100000.00', compareAtPrice: null, product: { id: P1, title: 'Resina epoxi', status: 'ACTIVE' } },
  [V(2)]: { id: V(2), sku: 'RE-608-3', title: '3 kg', price: '120000.00', compareAtPrice: null, product: { id: P1, title: 'Resina epoxi', status: 'ACTIVE' } },
  [V(3)]: { id: V(3), sku: 'BL10', title: 'Default Title', price: '18000.00', compareAtPrice: '15000.00', product: { id: P2, title: 'Balde', status: 'ACTIVE' } },
  [V(4)]: { id: V(4), sku: 'BL-10-5', title: 'x5', price: '1000.00', compareAtPrice: null, product: { id: P2, title: 'Balde', status: 'ACTIVE' } },
  [V(6)]: { id: V(6), sku: 'RE-608-1', title: 'draft', price: '1.00', compareAtPrice: null, product: { id: P3, title: 'Borrador', status: 'DRAFT' } },
};
const mlPrices = { 'RE-608-1': [100000], 'RE-608-3': [150000], BL10: [20000], 'BL-10-5': [20000] };

function fakeWorld({ failProduct = '' } = {}) {
  const calls = { mutations: [], updates: [], upserts: [] };
  const gql = async (query, variables) => {
    if (query.includes('nodes(')) return { nodes: variables.ids.map((id) => live[id] || null) };
    calls.mutations.push(variables);
    if (variables.productId === failProduct) return { productVariantsBulkUpdate: { productVariants: [], userErrors: [{ field: ['price'], message: 'Precio no permitido' }] } };
    return { productVariantsBulkUpdate: { productVariants: variables.variants.map((v) => ({ id: v.id, price: v.price, compareAtPrice: v.compareAtPrice })), userErrors: [] } };
  };
  const store = {
    async select(path) {
      if (path.startsWith('crm_system_status')) return [{ detail: { changes: Array(499).fill({ old: true }) } }];
      const sku = decodeURIComponent((path.match(/sku=eq\.([^&]+)/) || [])[1] || '');
      return sku ? (mlPrices[sku] || []).map((price) => ({ price })) : [];
    },
    async update(table, filter, values) { calls.updates.push({ table, filter, values }); },
    async upsert(table, rows) { calls.upserts.push({ table, rows }); },
  };
  return { gql, store, calls };
}
const change = (id, extra = {}) => {
  const node = live[id];
  const base = priceCandidates({ hubRows, variants, products }).find((item) => item.id === id);
  return { ...changePayload(base || { id, productId: node.product.id, sku: node.sku, mlPrice: 20000, newPrice: 1, newCompareAt: 20000 }), ...extra };
};

test('servidor: controla todo antes de escribir y no confía en el navegador', () => {
  assert.equal(cleanChanges([{ id: 'x' }]).rejected[0].error, 'Variante inválida.');
  assert.equal(cleanChanges([{ id: V(1), productId: P1, sku: 'A', mlPrice: 0, price: 1, compareAt: 1 }]).rejected[0].error, 'Precio inválido.');
  const ok = cleanChanges([change(V(1))]).ok[0];
  assert.equal(checkChange(ok, live[V(1)], [100000]), '');
  assert.match(checkChange({ ...ok, price: 85000 }, live[V(1)], [100000]), /Mercado Libre − 10 %/);
  assert.match(checkChange(ok, live[V(1)], [99000]), /cambió/);
  assert.match(checkChange({ ...ok, compareAt: 120000 }, live[V(1)], [100000]), /tachado/);
  assert.match(checkChange(ok, { ...live[V(1)], product: { ...live[V(1)].product, status: 'DRAFT' } }, [100000]), /no está activo/);
  assert.match(checkChange(ok, { ...live[V(1)], sku: 'OTRO' }, [100000]), /SKU cambió/);
  assert.match(checkChange(ok, null, [100000]), /ya no existe/);
  const huge = cleanChanges([{ ...change(V(4)), price: 18000 }]).ok[0];
  assert.match(checkChange(huge, live[V(4)], [20000]), /50 %/);
});

test('servidor: escribe por producto, si una falla sigue, actualiza el espejo y deja el registro (500 como mucho)', async () => {
  const world = fakeWorld({ failProduct: P2 });
  const result = await applyShopifyPrices({ gql: world.gql, store: world.store, by: 'felipe@grupopoliplast.com.ar', changes: [change(V(1)), change(V(2)), change(V(3)), { ...change(V(4)), price: 18000 }, change(V(6), { productId: P3, sku: 'RE-608-1', mlPrice: 100000, price: 90000, compareAt: 100000 })] });
  assert.equal(world.calls.mutations.length, 2); // P1 y P2; el borrador y el de 50 % no llegan a Shopify
  const p1 = world.calls.mutations.find((m) => m.productId === P1);
  assert.deepEqual(p1.variants, [{ id: V(1), price: '90000.00', compareAtPrice: '100000.00' }, { id: V(2), price: '135000.00', compareAtPrice: '150000.00' }]);
  assert.deepEqual(result.applied.map((a) => a.id), [V(1), V(2)]);
  assert.equal(result.failed.length, 3);
  assert.match(result.failed.find((f) => f.id === V(3)).error, /Precio no permitido/);
  assert.match(result.failed.find((f) => f.id === V(4)).error, /50 %/);
  assert.match(result.failed.find((f) => f.id === V(6)).error, /no está activo/);
  assert.equal(world.calls.updates.length, 2);
  assert.deepEqual(world.calls.updates[0].values, { price: 90000, compare_at_price: 100000 });
  const saved = world.calls.upserts[0].rows[0];
  assert.equal(saved.key, LOG_KEY);
  assert.equal(saved.detail.changes.length, 500);
  assert.deepEqual([saved.detail.changes[0].priceBefore, saved.detail.changes[0].priceAfter, saved.detail.changes[0].by], [100000, 90000, 'felipe@grupopoliplast.com.ar']);
});

test('servidor: sin tiempo devuelve lo que falta para la próxima tanda', async () => {
  const world = fakeWorld();
  let tick = 0;
  const result = await applyShopifyPrices({ gql: world.gql, store: world.store, changes: [change(V(1)), change(V(3))], deadline: 1, now: () => (tick++ === 0 ? 0 : 5) });
  assert.equal(result.applied.length, 1);
  assert.deepEqual(result.pending.map((p) => p.id), [V(3)]);
  assert.equal(result.ok, false);
});

test('solo un administrador puede aplicar precios (y no se llama a Shopify)', async () => {
  const calls = [];
  const http = async (url) => {
    calls.push(url);
    if (url.endsWith('/auth/v1/user')) return { ok: true, status: 200, json: async () => ({ id: 'u1', email: 'brenda@grupopoliplast.com.ar', email_confirmed_at: '2026-01-01T00:00:00Z' }) };
    return { ok: true, status: 200, json: async () => [] };
  };
  const env = { SUPABASE_URL: 'https://db', SUPABASE_SERVICE_ROLE_KEY: 'svc', SHOPIFY_STORE_DOMAIN: 'x.myshopify.com', SHOPIFY_ADMIN_TOKEN: 't' };
  const result = await shopifyAdmin({ headers: { authorization: 'Bearer t' }, body: { action: 'shopify', op: 'apply-prices', changes: [change(V(1))] } }, env, http);
  assert.equal(result.status, 403);
  assert.ok(!calls.some((url) => url.includes('myshopify')));
});

// --- Pantalla (patrón reutilizable) ---
const { ApplyChanges } = await loadJsxModule('src/ApplyChanges.jsx');

test('Aplicar cambios: seleccionar todas, lo bloqueado no se tilda y nada se aplica sin confirmar', async () => {
  const applied = [];
  const items = [{ id: 'a', selectable: true, name: 'Uno' }, { id: 'b', selectable: true, name: 'Dos' }, { id: 'c', selectable: false, reason: 'Revisar a mano', name: 'Tres' }];
  render(React.createElement(ApplyChanges, {
    title: 'Corregir', items, renderItem: (item) => React.createElement('span', null, item.name),
    onApply: async (chosen) => { applied.push(...chosen.map((item) => item.id)); return { applied: chosen.map((item) => item.id), failed: [] }; },
    log: [], renderLog: () => null,
  }));
  assert.ok(screen.getByText('Revisar a mano'));
  assert.equal(screen.getByLabelText('No se puede elegir: Revisar a mano').disabled, true);
  fireEvent.click(screen.getByLabelText(/Seleccionar todas \(2\)/));
  const button = screen.getByRole('button', { name: 'Aplicar cambios (2)' });
  fireEvent.click(button);
  assert.equal(applied.length, 0);
  const dialog = document.querySelector('[role="dialog"]');
  assert.ok(dialog);
  assert.match(dialog.textContent, /Se van a cambiar 2/);
  fireEvent.click(dialog.querySelector('button.primary'));
  await waitFor(() => assert.ok(screen.getByText(/Aplicados: 2/)));
  assert.deepEqual(applied, ['a', 'b']);
  assert.ok(!document.querySelector('[role="dialog"]'));
});
