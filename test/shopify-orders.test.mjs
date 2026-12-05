import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { avisoMail, backfillPedidos, handleShopifyWebhook, pedidoFromWebhook, subscribeWebhooks, verifyShopifyHmac, WEBHOOK_URL } from '../lib/shopify-orders.mjs';
import { __setCalendarForTests, fixedCalendar } from '../lib/working-day.mjs';

// 5/12: estas pruebas son de días hábiles (los días no hábiles se prueban en test/working-day.test.mjs).
__setCalendarForTests(fixedCalendar());

const SECRET = 'secreto-app';
const sign = (body) => createHmac('sha256', SECRET).update(body).digest('base64');
const env = { SHOPIFY_CLIENT_SECRET: SECRET, GOOGLE_CLIENT_ID: 'g', GOOGLE_CLIENT_SECRET: 'gs' };

const ORDER = {
  id: 1180, admin_graphql_api_id: 'gid://shopify/Order/1180', name: '#1180', created_at: new Date().toISOString(),
  total_price: '45900.00', currency: 'ARS', email: 'cliente@mail.com',
  shipping_lines: [{ title: 'Envío a domicilio', code: 'EnvioPack' }],
  shipping_address: { first_name: 'Ana', last_name: 'Pérez', phone: '1155550000', address1: 'Calle 123', city: 'Quilmes', province: 'Buenos Aires', zip: '1878', company: 'Taller Ana' },
  line_items: [{ sku: 'PS-PU46-1', name: 'Espuma PU-46', quantity: 2, price: '15000.00' }],
};

function fakeStore(existing = new Set(), cuentas = ['felipe@grupopoliplast.com.ar']) {
  const log = [];
  return {
    log,
    insert: async (table, rows) => { log.push(['insert', table, rows[0].id]); if (existing.has(rows[0].id)) return { conflict: true }; existing.add(rows[0].id); return { conflict: false }; },
    update: async (table, filter, values) => log.push(['update', table, filter, values]),
    select: async (path) => { log.push(['select', path]); return path.startsWith('gmail_accounts') ? cuentas.filter((email) => path.includes(encodeURIComponent(email))).map((email) => ({ email, refresh_token: 'r' })) : []; },
  };
}

function fakeGmail() {
  const sent = [];
  const http = async (url, init) => {
    if (url.includes('oauth2.googleapis.com')) return { ok: true, json: async () => ({ access_token: 'acc' }) };
    if (url.includes('gmail.googleapis.com')) { sent.push(Buffer.from(JSON.parse(init.body).raw, 'base64url').toString('utf8')); return { ok: true, json: async () => ({ id: 'm1', threadId: 't1' }) }; }
    throw new Error(`url inesperada ${url}`);
  };
  return { http, sent };
}

test('la firma de Shopify se verifica con el secreto de la app (y rechaza una firma falsa)', () => {
  const body = Buffer.from('{"a":1}');
  assert.equal(verifyShopifyHmac(body, sign(body), [SECRET]), true);
  assert.equal(verifyShopifyHmac(body, sign(Buffer.from('otro')), [SECRET]), false);
  assert.equal(verifyShopifyHmac(body, '', [SECRET]), false);
  assert.equal(verifyShopifyHmac(body, sign(body), [undefined, '']), false);
});

test('el pedido del aviso trae cliente, envío y productos', () => {
  const pedido = pedidoFromWebhook(ORDER);
  assert.equal(pedido.id, 'gid://shopify/Order/1180');
  assert.equal(pedido.total, 45900);
  assert.equal(pedido.delivery, 'SHIPPING');
  assert.deepEqual(pedido.items, [{ sku: 'PS-PU46-1', title: 'Espuma PU-46', qty: 2, price: 15000 }]);
  assert.equal(pedido.cliente.nombre, 'Ana Pérez');
  assert.equal(pedido.cliente.localidad, 'Quilmes');
  const retiro = pedidoFromWebhook({ ...ORDER, shipping_lines: [{ title: 'Retiro en Villa Domínico' }], shipping_address: null });
  assert.equal(retiro.delivery, 'PICK_UP');
});

test('pedido nuevo: se guarda y sale un mail a Brenda e info@ desde info@; repetido no vuelve a avisar', async () => {
  const store = fakeStore(new Set(), ['info@grupopoliplast.com.ar']);
  const { http, sent } = fakeGmail();
  const body = Buffer.from(JSON.stringify(ORDER));
  const headers = { 'x-shopify-hmac-sha256': sign(body), 'x-shopify-topic': 'orders/create' };
  const first = await handleShopifyWebhook({ rawBody: body, headers }, store, env, http);
  assert.equal(first.status, 200);
  assert.equal(first.body.notified, true);
  assert.equal(sent.length, 1);
  assert.match(sent[0], /To: brenda@grupopoliplast\.com\.ar,info@grupopoliplast\.com\.ar/);
  assert.match(sent[0], /From: info@grupopoliplast\.com\.ar/);
  assert.ok(store.log.some(([kind, , , values]) => kind === 'update' && values?.avisado_at));
  const again = await handleShopifyWebhook({ rawBody: body, headers }, store, env, http);
  assert.equal(again.body.existed, true);
  assert.equal(sent.length, 1);
});

test('5/12: sin info@ conectada NO sale desde la casilla de Felipe', async () => {
  const store = fakeStore(new Set(), ['felipe@grupopoliplast.com.ar']);
  const { http, sent } = fakeGmail();
  const body = Buffer.from(JSON.stringify(ORDER));
  const r = await handleShopifyWebhook({ rawBody: body, headers: { 'x-shopify-hmac-sha256': sign(body), 'x-shopify-topic': 'orders/create' } }, store, env, http);
  assert.equal(r.body.saved, true);
  assert.equal(sent.length, 0);
});

test('03/12: con info@ conectada el aviso sale desde la casilla de la empresa', async () => {
  const store = fakeStore(new Set(), ['felipe@grupopoliplast.com.ar', 'info@grupopoliplast.com.ar']);
  const { http, sent } = fakeGmail();
  const body = Buffer.from(JSON.stringify(ORDER));
  await handleShopifyWebhook({ rawBody: body, headers: { 'x-shopify-hmac-sha256': sign(body), 'x-shopify-topic': 'orders/create' } }, store, env, http);
  assert.equal(sent.length, 1);
  assert.match(sent[0], /From: info@grupopoliplast\.com\.ar/);
});

test('aviso sin firma válida, de prueba o cancelado', async () => {
  const store = fakeStore();
  const { http, sent } = fakeGmail();
  const body = Buffer.from(JSON.stringify(ORDER));
  const bad = await handleShopifyWebhook({ rawBody: body, headers: { 'x-shopify-hmac-sha256': 'falsa', 'x-shopify-topic': 'orders/create' } }, store, env, http);
  assert.equal(bad.status, 401);
  const testBody = Buffer.from(JSON.stringify({ ...ORDER, test: true }));
  const prueba = await handleShopifyWebhook({ rawBody: testBody, headers: { 'x-shopify-hmac-sha256': sign(testBody), 'x-shopify-topic': 'orders/create' } }, store, env, http);
  assert.equal(prueba.body.skipped, 'prueba');
  const cancel = await handleShopifyWebhook({ rawBody: body, headers: { 'x-shopify-hmac-sha256': sign(body), 'x-shopify-topic': 'orders/cancelled' } }, store, env, http);
  assert.equal(cancel.status, 200);
  assert.deepEqual(store.log.at(-1).slice(0, 2), ['update', 'shopify_pedidos']);
  assert.equal(store.log.at(-1)[3].cancelado, true);
  assert.equal(sent.length, 0);
});

test('sin Gmail conectado el pedido igual queda guardado (la tarjeta aparece en Entregas)', async () => {
  const store = { ...fakeStore(), select: async () => [] };
  const { http } = fakeGmail();
  const body = Buffer.from(JSON.stringify(ORDER));
  const result = await handleShopifyWebhook({ rawBody: body, headers: { 'x-shopify-hmac-sha256': sign(body), 'x-shopify-topic': 'orders/create' } }, store, env, http);
  assert.equal(result.body.saved, true);
  assert.equal(result.body.notified, false);
  assert.match(result.body.reason, /todavía no está conectada/);
});

test('respaldo diario: suma los que faltan, sin pruebas ni cancelados, y no avisa los de más de 48 h', async () => {
  const now = Date.parse('2026-11-28T12:00:00Z');
  const node = (id, createdAt, extra = {}) => ({ id, name: `#${id}`, createdAt, currentTotalPriceSet: { shopMoney: { amount: '100', currencyCode: 'ARS' } }, shippingLine: { title: 'Retiro en Villa Domínico' }, lineItems: { nodes: [{ sku: 'A', name: 'A', quantity: 1 }] }, ...extra });
  const graphql = async () => ({ orders: { nodes: [node('1', '2026-11-28T10:00:00Z'), node('2', '2026-11-25T13:00:00Z'), node('3', '2026-11-28T10:00:00Z', { test: true }), node('4', '2026-11-28T10:00:00Z', { cancelledAt: 'x' })] } });
  const store = fakeStore(new Set(), ['info@grupopoliplast.com.ar']);
  const { http, sent } = fakeGmail();
  const result = await backfillPedidos(graphql, store, env, http, now);
  assert.deepEqual(result, { checked: 2, added: 2 });
  assert.equal(sent.length, 1); // solo el de hoy
});

test('el mail dice retiro o envío, cliente, productos y links', () => {
  const { subject, body } = avisoMail(pedidoFromWebhook(ORDER));
  assert.match(subject, /#1180/);
  assert.match(body, /Envío \(Envío a domicilio\)/);
  assert.match(body, /Ana Pérez — Taller Ana/);
  assert.match(body, /2 × Espuma PU-46 \(PS-PU46-1\)/);
  assert.match(body, /admin\.shopify\.com\/store\/poliplastarg\/orders\/1180/);
  assert.doesNotMatch(body, /esperando pago/i);
});

test('el alta del aviso en Shopify no repite lo que ya existe', async () => {
  const calls = [];
  const graphql = async (query, variables) => {
    calls.push(variables?.topic || 'list');
    if (query.includes('webhookSubscriptions(')) return { webhookSubscriptions: { nodes: [{ id: 'w1', topic: 'ORDERS_CREATE', uri: WEBHOOK_URL }] } };
    return { webhookSubscriptionCreate: { webhookSubscription: { id: 'w2' }, userErrors: [] } };
  };
  const result = await subscribeWebhooks(graphql);
  // 03/12: también los cambios de producto y de stock (casi tiempo real).
  const expected = ['ORDERS_CANCELLED', 'ORDERS_UPDATED', 'PRODUCTS_CREATE', 'PRODUCTS_UPDATE', 'PRODUCTS_DELETE', 'INVENTORY_LEVELS_UPDATE'];
  assert.deepEqual(result.created, expected);
  assert.deepEqual(calls, ['list', ...expected]);
});

test('estado del aviso y detalle del pedido (con y sin datos del comprador)', async () => {
  const { webhookStatus, orderDetail, WEBHOOK_URL } = await import('../lib/shopify-orders.mjs');
  const both = await webhookStatus(async () => ({ webhookSubscriptions: { nodes: [{ topic: 'ORDERS_CREATE', uri: WEBHOOK_URL }, { topic: 'ORDERS_CANCELLED', uri: WEBHOOK_URL }] } }));
  assert.equal(both.active, false, 'sin ORDERS_UPDATED no se entera de despachados/retirados');
  const orders = await webhookStatus(async () => ({ webhookSubscriptions: { nodes: ['ORDERS_CREATE', 'ORDERS_CANCELLED', 'ORDERS_UPDATED'].map((topic) => ({ topic, uri: WEBHOOK_URL })) } }));
  assert.equal(orders.active, false, '03/12: faltan los avisos de productos y stock');
  const all = await webhookStatus(async () => ({ webhookSubscriptions: { nodes: ['ORDERS_CREATE', 'ORDERS_CANCELLED', 'ORDERS_UPDATED', 'PRODUCTS_CREATE', 'PRODUCTS_UPDATE', 'PRODUCTS_DELETE', 'INVENTORY_LEVELS_UPDATE'].map((topic) => ({ topic, uri: WEBHOOK_URL })) } }));
  assert.equal(all.active, true);
  const one = await webhookStatus(async () => ({ webhookSubscriptions: { nodes: [{ topic: 'ORDERS_CREATE', uri: WEBHOOK_URL }] } }));
  assert.equal(one.active, false);
  let calls = 0;
  const denied = await orderDetail(async () => { calls += 1; if (calls === 1) throw new Error('Shopify: This app is not approved to access the Customer object'); return { order: { name: '#1' } }; }, 'gid://shopify/Order/1');
  assert.equal(denied.buyer, false);
  assert.equal(denied.order.name, '#1');
  await assert.rejects(() => orderDetail(async () => ({}), 'otra cosa'));
});

test('02/12: cambio de estado de un pedido → evento para la campanita (despachado, retirado, entregado, cancelado)', async () => {
  const { orderChange, orderEvent, appendOrderEvents, handleShopifyWebhook, ORDER_EVENTS_KEY } = await import('../lib/shopify-orders.mjs');
  const open = { id: 'gid://shopify/Order/1', name: '#1201', fulfillment_status: 'UNFULFILLED', cancelled: false, delivery: 'SHIPPING', total: 100 };
  assert.equal(orderChange(open, { ...open, fulfillment_status: 'FULFILLED' }), 'despachado');
  assert.equal(orderChange({ ...open, delivery: 'PICK_UP' }, { ...open, delivery: 'PICK_UP', fulfillment_status: 'FULFILLED' }), 'retirado');
  assert.equal(orderChange(open, { ...open, fulfillment_status: 'FULFILLED' }, { delivered: true }), 'entregado');
  assert.equal(orderChange(open, { ...open, cancelled: true }), 'cancelado');
  assert.equal(orderChange(open, { ...open }), null);
  assert.equal(orderChange(null, open), null, 'un pedido nuevo no es un cambio');

  // appendOrderEvents no repite y guarda en crm_system_status.
  const saved = [];
  let stored = { events: [orderEvent('despachado', open, '2026-12-01T10:00:00Z')] };
  const store = {
    async select(path) { if (path.startsWith('crm_system_status')) return [{ detail: stored }]; if (path.startsWith('shopify_orders')) return [open]; return []; },
    async upsert(table, rows) { saved.push({ table, rows }); if (table === 'crm_system_status') stored = rows[0].detail; },
    async update() {},
  };
  assert.equal(await appendOrderEvents(store, [orderEvent('despachado', open)]), 0, 'mismo pedido y mismo cambio: no se repite');
  assert.equal(await appendOrderEvents(store, [orderEvent('cancelado', open)]), 1);
  assert.equal(saved.at(-1).rows[0].key, ORDER_EVENTS_KEY);

  // El aviso orders/updated de Shopify actualiza la fila y deja el evento.
  const { createHmac } = await import('node:crypto');
  const body = Buffer.from(JSON.stringify({ admin_graphql_api_id: open.id, name: '#1201', created_at: '2026-12-01T03:41:05Z', financial_status: 'paid', fulfillment_status: 'fulfilled', shipping_lines: [{ title: 'Envío a domicilio' }], current_total_price: '100' }));
  const signature = createHmac('sha256', 'secreto').update(body).digest('base64');
  stored = { events: [] };
  const result = await handleShopifyWebhook({ rawBody: body, headers: { 'x-shopify-hmac-sha256': signature, 'x-shopify-topic': 'orders/updated' } }, store, { SHOPIFY_CLIENT_SECRET: 'secreto' });
  assert.equal(result.status, 200);
  assert.equal(result.body.change, 'despachado');
  assert.ok(saved.some((entry) => entry.table === 'shopify_orders' && entry.rows[0].fulfillment_status === 'FULFILLED'));
  assert.equal(stored.events[0].kind, 'despachado');
});
