import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { handleMlNotification, maybeSyncShopify, notificationRow, processOne, processRealtime } from '../lib/ml-notifications.mjs';
import { asCronRequest, pgCronAuthorized, PG_CRON_ALLOWED } from '../lib/pg-cron-auth.mjs';
import { isCatalogTopic, markShopifyDirty, SHOPIFY_DIRTY_KEY } from '../lib/shopify-dirty.mjs';
import { handleShopifyWebhook } from '../lib/shopify-orders.mjs';
import { refreshCatalog, winnerOffers } from '../lib/ml-catalog.mjs';
import { saldosToca } from '../lib/contabilium-recent.mjs';
import { liveSpecs, waitFor } from '../src/hooks/useLiveTables.js';

const OK = (body) => ({ ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) });

function memoryStore(tables = {}) {
  const calls = [];
  return {
    calls,
    tables,
    async select(path) { calls.push(['select', path]); const name = path.split('?')[0]; return typeof tables[name] === 'function' ? tables[name](path) : tables[name] || []; },
    async upsert(table, rows) { calls.push(['upsert', table, rows]); },
    async patch(table, filter, values) { calls.push(['patch', table, filter, values]); },
  };
}

test('aviso de ML: forma válida, temas que no usamos, otra app y recursos raros', () => {
  const env = { ML_CLIENT_ID: '123' };
  const ok = notificationRow({ topic: 'orders_v2', resource: '/orders/2000001234', user_id: 456789, application_id: 123 }, env, '2026-12-03T12:00:00Z');
  assert.deepEqual(ok.row, { topic: 'orders_v2', resource: '/orders/2000001234', user_id: '456789', received_at: '2026-12-03T12:00:00Z', processed_at: null, attempts: 0, last_error: null });
  assert.equal(notificationRow({ topic: 'items', resource: '/items/MLA123456789', user_id: 1234 }, env).row.resource, '/items/MLA123456789');
  assert.ok(notificationRow({ topic: 'messages', resource: '/messages/1', user_id: 1234 }, env).ignore);
  assert.equal(notificationRow({ topic: 'items', resource: '/items/MLA1', user_id: 1234, application_id: 999 }, env).error, 'otra aplicación');
  assert.equal(notificationRow({ topic: 'items', resource: '/items/../users/me', user_id: 1234 }, env).error, 'recurso inesperado');
  assert.equal(notificationRow({ topic: 'orders_v2', resource: '/orders/1;drop', user_id: 1234 }, env).error, 'recurso inesperado');
  assert.equal(notificationRow({ topic: 'items', resource: '/items/MLA123456', user_id: 'x' }, env).error, 'user_id inválido');
  assert.equal(notificationRow([], env).error, 'forma inesperada');
});

test('receptor: encola con una sola escritura y responde 200; basura → 400; tema ajeno → 200 sin guardar', async () => {
  const store = memoryStore();
  const body = Buffer.from(JSON.stringify({ topic: 'questions', resource: '/questions/987654', user_id: 456789 }));
  const result = await handleMlNotification({ rawBody: body }, store, {});
  assert.equal(result.status, 200);
  assert.equal(store.calls.length, 1);
  assert.equal(store.calls[0][1], 'ml_notifications?on_conflict=topic,resource');
  assert.equal((await handleMlNotification({ rawBody: Buffer.from('no json') }, store, {})).status, 400);
  assert.equal((await handleMlNotification({ rawBody: Buffer.from(JSON.stringify({ topic: 'invoices', resource: '/x', user_id: 456789 })) }, store, {})).status, 200);
  assert.equal((await handleMlNotification({ rawBody: Buffer.alloc(20000, 32) }, store, {})).status, 413);
  assert.equal(store.calls.length, 1, 'solo el aviso válido se guardó');
});

test('procesar: publicación, pregunta respondida, venta (relee sus publicaciones) y reclamo', async () => {
  const store = memoryStore();
  const account = { seller_id: '456789', nickname: 'POLIPLAST SRL' };
  const seen = [];
  const http = async (url) => {
    seen.push(url.replace('https://api.mercadolibre.com', '').split('?')[0]);
    if (url.includes('/items/MLA111')) return OK({ id: 'MLA111', seller_id: 456789, title: 'Espuma', price: 1000, available_quantity: 5, sold_quantity: 3, status: 'active' });
    if (url.includes('/items/MLA999')) return OK({ id: 'MLA999', seller_id: 1, title: 'Ajena' });
    if (url.includes('/questions/55')) return OK({ id: 55, item_id: 'MLA111', text: '¿Rinde?', answer: { text: 'Sí', date_created: '2026-12-03' } });
    if (url.includes('/orders/77')) return OK({ id: 77, order_items: [{ item: { id: 'MLA111' } }, { item: { id: 'MLA111' } }] });
    return { ok: false, status: 404, json: async () => ({}), text: async () => '' };
  };
  assert.equal((await processOne({ topic: 'items', resource: '/items/MLA111' }, account, 't', { http, store })).note, 'ok');
  assert.ok(store.calls.some(([kind, table, rows]) => kind === 'upsert' && table === 'ml_items' && rows[0]?.id === 'MLA111'));
  assert.equal((await processOne({ topic: 'items', resource: '/items/MLA999' }, account, 't', { http, store })).note, 'ajena');
  assert.equal((await processOne({ topic: 'items', resource: '/items/MLA404' }, account, 't', { http, store })).note, 'no existe');
  assert.equal((await processOne({ topic: 'questions', resource: '/questions/55' }, account, 't', { http, store })).note, 'ok');
  assert.ok(store.calls.some(([kind, table]) => kind === 'upsert' && table === 'ml_questions'));
  const sale = await processOne({ topic: 'orders_v2', resource: '/orders/77' }, account, 't', { http, store });
  assert.equal(sale.metrics, true);
  assert.equal(seen.filter((path) => path === '/items/MLA111').length, 2, 'la publicación vendida se relee una sola vez por venta');
  assert.equal((await processOne({ topic: 'claims', resource: '/post-purchase/v1/claims/5555' }, account, 't', { http, store })).claims, true);
});

test('procesador: aviso de una cuenta ajena se descarta sin leer nada; error → reintento', async () => {
  const pending = [
    { topic: 'items', resource: '/items/MLA111', user_id: '1111', received_at: '2026-12-03T12:00:00Z', attempts: 0 },
    { topic: 'items', resource: '/items/MLA222', user_id: '456789', received_at: '2026-12-03T12:00:01Z', attempts: 1 },
  ];
  const store = memoryStore({
    ml_notifications: pending,
    ml_accounts: [{ seller_id: '456789', nickname: 'POLIPLAST SRL', access_token: 'tok', expires_at: '2099-01-01T00:00:00Z' }],
    crm_system_status: [],
  });
  const urls = [];
  const http = async (url) => { urls.push(url); return { ok: false, status: 500, json: async () => ({}), text: async () => 'boom' }; };
  const result = await processRealtime({ ML_CLIENT_ID: 'a', ML_CLIENT_SECRET: 'b' }, http, { store });
  assert.equal(result.discarded, 1);
  assert.equal(result.retried, 1);
  assert.ok(urls.every((url) => !url.includes('MLA111')), 'nunca se lee el recurso de otra cuenta');
  const patches = store.calls.filter(([kind]) => kind === 'patch');
  assert.equal(patches[0][3].last_error, 'cuenta ajena');
  assert.equal(patches[1][3].attempts, 2);
  assert.ok(store.calls.some(([kind, table, rows]) => kind === 'upsert' && table === 'crm_system_status' && rows[0].key === 'tiempo-real'));
});

test('Shopify: aviso de producto/stock firmado → marca para sincronizar; la marca espera 5 minutos entre sincronizaciones', async () => {
  assert.equal(isCatalogTopic('products/update'), true);
  assert.equal(isCatalogTopic('inventory_levels/update'), true);
  assert.equal(isCatalogTopic('orders/create'), false);
  const secret = 's3';
  const body = Buffer.from(JSON.stringify({ id: 1, title: 'Balde' }));
  const signature = createHmac('sha256', secret).update(body).digest('base64');
  const store = memoryStore({ crm_system_status: [] });
  const result = await handleShopifyWebhook({ rawBody: body, headers: { 'x-shopify-hmac-sha256': signature, 'x-shopify-topic': 'products/update' } }, store, { SHOPIFY_CLIENT_SECRET: secret });
  assert.equal(result.body.queued, 'products/update');
  const mark = store.calls.find(([kind]) => kind === 'upsert');
  assert.equal(mark[2][0].key, SHOPIFY_DIRTY_KEY);
  assert.equal(mark[2][0].ok, false);
  const bad = await handleShopifyWebhook({ rawBody: body, headers: { 'x-shopify-hmac-sha256': 'x', 'x-shopify-topic': 'products/update' } }, store, { SHOPIFY_CLIENT_SECRET: secret });
  assert.equal(bad.status, 401);

  const now = () => Date.parse('2026-12-03T12:10:00Z');
  const recent = memoryStore({ crm_system_status: [{ ok: false, last_run_at: '2026-12-03T12:09:00Z', detail: { syncedAt: '2026-12-03T12:08:00Z' } }] });
  assert.equal(await maybeSyncShopify({ CRON_SECRET: 'c' }, async () => OK({}), recent, { now }), 'espera');
  const clean = memoryStore({ crm_system_status: [{ ok: true }] });
  assert.equal(await maybeSyncShopify({ CRON_SECRET: 'c' }, async () => OK({}), clean, { now }), null);
  await markShopifyDirty(clean, 'inventory_levels/update', '2026-12-03T12:10:00Z');
  assert.equal(clean.calls.at(-1)[2][0].detail.topic, 'inventory_levels/update');
});

test('pg_cron: solo con el token de la base y solo para los crons de la lista', async () => {
  const token = 'x'.repeat(64);
  const store = memoryStore({ crm_cron_tokens: [{ token }] });
  assert.equal(await pgCronAuthorized({ query: { cron: 'tiempo-real' }, headers: { 'x-cron-token': token } }, store), true);
  assert.equal(await pgCronAuthorized({ query: { cron: 'tiempo-real' }, headers: { 'x-cron-token': 'y'.repeat(64) } }, store), false);
  assert.equal(await pgCronAuthorized({ query: { cron: 'gmail-envios' }, headers: { 'x-cron-token': token } }, store), false, 'lo que envía mails no se dispara desde la base');
  assert.equal(await pgCronAuthorized({ query: { cron: 'tiempo-real' }, headers: { 'x-cron-token': 'corto' } }, store), false);
  assert.ok(!PG_CRON_ALLOWED.has('trello-plan'));
  const inner = asCronRequest({ query: { cron: 'shopify' }, headers: { 'x-cron-token': token } }, { CRON_SECRET: 'sec' });
  assert.equal(inner.headers.authorization, 'Bearer sec');
});

test('Competencia: sin las ofertas (ML las niega desde el 23/11) se usa el ganador del catálogo y se actualiza igual', async () => {
  assert.deepEqual(winnerOffers({}), []);
  const [offer] = winnerOffers({ product: { buy_box_winner: { item_id: 'MLA77', seller_id: 5, price: 11000, shipping: { free_shipping: true, logistic_type: 'fulfillment' } } } });
  assert.equal(offer.itemId, 'MLA77');
  assert.equal(offer.logistic, 'fulfillment');
  const saved = {};
  const store = { upsert: async (table, rows) => { saved[table] = [...(saved[table] || []), ...rows]; }, select: async () => [] };
  const get = async (path) => {
    if (path.startsWith('/items?ids=')) return [{ code: 200, body: { id: 'MLA1', title: 'Espuma', price: 12000, catalog_product_id: 'MLA900', seller_id: 9 } }];
    if (path.includes('/price_to_win')) return { status: 'competing', current_price: 12000, price_to_win: 10900, winner: { item_id: 'MLA77', price: 11000 } };
    if (path === '/products/MLA900') return { name: 'Espuma 750', buy_box_winner: { item_id: 'MLA77', price: 11000, seller_id: 5 } };
    if (path.startsWith('/products/MLA900/items')) throw new Error('HTTP 403 At least one policy returned UNAUTHORIZED');
    if (path === '/users/5') return { nickname: 'RIVAL' };
    return null;
  };
  const result = await refreshCatalog({ seller_id: '9' }, ['MLA1'], { get, token: 't', store, today: '2026-12-03', ownSellers: new Set(['9']) });
  assert.deepEqual(result.errors, [], 'el UNAUTHORIZED de las ofertas ya no se anota como problema');
  assert.deepEqual(saved.ml_competitor_items.map((row) => [row.id, row.seller_nickname, row.price]), [['MLA77', 'RIVAL', 11000]]);
  assert.equal(saved.ml_competitor_snapshots.length, 1);
  assert.equal(saved.ml_catalog_status[0].offers_count, 0, 'el estado no inventa ofertas que no llegaron');
});

test('Contabilium: saldos cada ~6 minutos aunque el reloj sea cada 2', () => {
  assert.equal(saldosToca(Date.parse('2026-12-03T13:00:10Z')), true);
  assert.equal(saldosToca(Date.parse('2026-12-03T13:01:50Z')), true);
  assert.equal(saldosToca(Date.parse('2026-12-03T13:02:00Z')), false);
  assert.equal(saldosToca(Date.parse('2026-12-03T13:06:30Z')), true);
});

test('pantallas en vivo: tablas válidas y recargas sin tormenta', () => {
  assert.deepEqual(liveSpecs(['crm_alerts', { table: 'ml_notifications', event: 'UPDATE' }, { table: 'x; drop' }, null]), [
    { event: '*', schema: 'public', table: 'crm_alerts' },
    { event: 'UPDATE', schema: 'public', table: 'ml_notifications' },
  ]);
  assert.equal(waitFor(0, 1000, { delay: 5000, minInterval: 60000 }), 5000);
  assert.equal(waitFor(1000, 11000, { delay: 5000, minInterval: 60000 }), 50000, 'la recarga siguiente espera el mínimo');
  assert.equal(waitFor(1000, 100000, { delay: 5000, minInterval: 60000 }), 5000);
});

test('todo cron que la base llama con crm_call_cron está habilitado en el servidor (si no, responde 401)', async () => {
  const { readdirSync, readFileSync } = await import('node:fs');
  const dir = new URL('../supabase/migrations/', import.meta.url);
  const names = new Set();
  for (const file of readdirSync(dir)) {
    if (!file.endsWith('.sql')) continue;
    for (const match of readFileSync(new URL(file, dir), 'utf8').matchAll(/crm_call_cron\('([^']+)'/g)) names.add(match[1]);
  }
  assert.ok(names.has('contabilium-historico'));
  for (const name of names) assert.ok(PG_CRON_ALLOWED.has(name), `falta '${name}' en PG_CRON_ALLOWED`);
});
