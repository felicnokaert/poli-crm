import test from 'node:test';
import assert from 'node:assert/strict';
import { arIso, etiquetasHandler, isReady, keyIsValid, lookup, parseIds, pending, rateLimited, resetPendingCache } from '../lib/etiquetas.mjs';

const reply = (status, json) => ({ status, ok: status >= 200 && status < 300, json: async () => json });
const KEY = 'k'.repeat(32);
const env = { LABELS_API_KEY: KEY, ML_CLIENT_ID: 'a', ML_CLIENT_SECRET: 'b', SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 's' };
const accounts = [{ seller_id: 1, nickname: 'A' }, { seller_id: 2, nickname: 'B' }];
const store = { select: async () => [{ id: 'MLA9', sku: 'RE-608-750', title: 'Resina' }] };
const tokenFor = async () => 't';

test('parseIds, arIso y estados', () => {
  assert.deepEqual(parseIds('48485907441, 48485907441,abc,12'), ['48485907441']);
  assert.equal(arIso('2026-11-19T15:00:00Z'), '2026-11-19T12:00:00-03:00');
  assert.ok(isReady({ status: 'ready_to_ship', substatus: 'printed', logistic_type: 'self_service' }));
  assert.ok(!isReady({ status: 'ready_to_ship', substatus: 'printed', logistic_type: 'fulfillment' }));
  assert.ok(!isReady({ status: 'shipped', substatus: null }));
});

test('clave: vale la actual o la siguiente y no una corta', () => {
  assert.ok(keyIsValid(KEY, env));
  assert.ok(keyIsValid('n'.repeat(30), { ...env, LABELS_API_KEY_NEXT: 'n'.repeat(30) }));
  assert.ok(!keyIsValid('x', env) && !keyIsValid('', env));
  assert.ok(!keyIsValid('abc', { LABELS_API_KEY: 'abc' }));
});

test('lookup prueba cada cuenta, trae SKU y no devuelve datos del comprador', async () => {
  const http = async (url, options) => {
    const token = options.headers.Authorization;
    if (url.includes('/shipments/111/items')) return reply(200, [{ item_id: 'MLA9', quantity: 2 }]);
    if (url.includes('/shipments/111')) return reply(200, { id: 111, status: 'ready_to_ship', substatus: 'printed', logistic_type: 'cross_docking', date_created: '2026-11-19T15:00:00Z', receiver_address: { address_line: 'Calle 1' } });
    return reply(403, {});
  };
  let calls = 0;
  const counting = async (url, options) => { calls += 1; return url.includes('/shipments/111') && calls === 1 ? reply(403, {}) : http(url, options); };
  const out = await lookup(['111', '222'], { http: counting, store, tokenFor, accounts, withDesc: false });
  assert.equal(out[0].found, true);
  assert.equal(out[0].account, 'B');
  assert.deepEqual(out[0].lines, [{ sku: 'RE-608-750', qty: 2, item_id: 'MLA9' }]);
  assert.equal(out[1].found, false);
  assert.ok(!JSON.stringify(out).includes('Calle 1'));
  const withDesc = await lookup(['111'], { http, store, tokenFor, accounts: [accounts[0]], withDesc: true });
  assert.equal(withDesc[0].lines[0].description, 'Resina');
});

test('pending lista solo envíos listos y sin Full', async () => {
  const http = async (url) => {
    if (url.includes('/orders/search')) return reply(200, { results: [
      { id: 1, shipping: { id: 10 }, order_items: [{ item: { id: 'MLA9' }, quantity: 3 }] },
      { id: 2, shipping: { id: 20 }, order_items: [{ item: { id: 'MLA9' }, quantity: 1 }] },
      { id: 3, shipping: { id: 30 }, order_items: [] },
    ] });
    if (url.includes('/shipments/10')) return reply(200, { id: 10, status: 'ready_to_ship', substatus: 'ready_for_pickup', logistic_type: 'cross_docking' });
    if (url.includes('/shipments/20')) return reply(200, { id: 20, status: 'ready_to_ship', substatus: 'printed', logistic_type: 'fulfillment' });
    return reply(200, { id: 30, status: 'shipped', substatus: null });
  };
  resetPendingCache();
  const out = await pending({ http, store, tokenFor, accounts: [accounts[0]] });
  assert.deepEqual(out.shipments.map((row) => row.id), ['10']);
  assert.equal(out.shipments[0].lines[0].qty, 3);
  assert.equal(out.shipments[0].lines[0].description, 'Resina', 'el título viene en la misma respuesta (sin otra consulta)');
});

test('2/12 pending más rápido: reusa la respuesta 20 s y no vuelve a preguntar por envíos ya despachados', async () => {
  resetPendingCache();
  const asked = [];
  const http = async (url) => {
    asked.push(url);
    if (url.includes('/orders/search')) return reply(200, { results: [
      { id: 1, shipping: { id: 10 }, order_items: [{ item: { id: 'MLA9' }, quantity: 1 }] },
      { id: 3, shipping: { id: 30 }, order_items: [] },
    ] });
    if (url.includes('/shipments/10')) return reply(200, { id: 10, status: 'ready_to_ship', substatus: 'ready_for_pickup', logistic_type: 'cross_docking' });
    return reply(200, { id: 30, status: 'shipped', substatus: null });
  };
  const t0 = 1_800_000_000_000;
  await pending({ http, store, tokenFor, accounts: [accounts[0]], now: t0 });
  const first = asked.length;
  await pending({ http, store, tokenFor, accounts: [accounts[0]], now: t0 + 5000 });
  assert.equal(asked.length, first, 'dentro de 20 s no consulta de nuevo');
  asked.length = 0;
  const out = await pending({ http, store, tokenFor, accounts: [accounts[0]], now: t0 + 60000 });
  assert.ok(asked.some((u) => u.includes('/shipments/10')), 'el listo se vuelve a mirar');
  assert.ok(!asked.some((u) => u.includes('/shipments/30')), 'el despachado no se vuelve a pedir');
  assert.deepEqual(out.shipments.map((row) => row.id), ['10']);
});

test('handler: 401 sin clave, 400 sin ids, health y límite 429', async () => {
  const res = () => { const r = { headers: {}, setHeader(k, v) { r.headers[k] = v; }, status(c) { r.code = c; return r; }, json(b) { r.body = b; return r; }, end() { return r; } }; return r; };
  let r = res(); await etiquetasHandler({ method: 'GET', headers: {}, query: { etiquetas: 'health' } }, r, env, async () => reply(200, []));
  assert.equal(r.code, 401);
  r = res(); await etiquetasHandler({ method: 'OPTIONS', headers: {}, query: {} }, r, env);
  assert.equal(r.code, 204);
  r = res(); await etiquetasHandler({ method: 'GET', headers: { 'x-api-key': KEY }, query: { etiquetas: 'health' } }, r, env, async () => reply(200, [{ nickname: 'A', updated_at: '2026-11-19T15:00:00Z' }]));
  assert.equal(r.code, 200); assert.equal(r.body.last_sync_at, '2026-11-19T12:00:00-03:00');
  r = res(); await etiquetasHandler({ method: 'GET', headers: { 'x-api-key': KEY }, query: { etiquetas: 'lookup', ids: 'x' } }, r, env, async () => reply(200, []));
  assert.equal(r.code, 400);
  assert.ok(!rateLimited('otra', 0));
  for (let i = 0; i < 125; i += 1) rateLimited('otra', 0);
  assert.ok(rateLimited('otra', 1000));
});

test('pickSku: variación vendida, SKU único compartido o varios sin elegir', async () => {
  const { pickSku } = await import('../lib/etiquetas.mjs');
  assert.deepEqual(pickSku({ sku: 'A-1' }, '9'), { sku: 'A-1', options: [] });
  const row = { sku: '', variation_skus: [{ id: '1', sku: 'PISO-GRIS' }, { id: '2', sku: 'PISO-NEGRO' }] };
  assert.equal(pickSku(row, '2').sku, 'PISO-NEGRO');
  assert.deepEqual(pickSku(row, ''), { sku: null, options: ['PISO-GRIS', 'PISO-NEGRO'] });
  assert.equal(pickSku({ sku: '', variation_skus: [{ id: '1', sku: 'X' }, { id: '2', sku: 'X' }] }).sku, 'X');
  assert.deepEqual(pickSku({ sku: '', variation_skus: [] }), { sku: null, options: [] });
});

test('lookup: publicación con variaciones y sin SKU en el espejo se completa preguntando a Mercado Libre', async () => {
  const noMirror = { select: async () => [{ id: 'MLA5', sku: '', title: 'Piso', variation_skus: [] }] };
  const http = async (url) => {
    if (url.includes('/shipments/777/items')) return reply(200, [{ item_id: 'MLA5', quantity: 2, variation_id: 222 }]);
    if (url.includes('/shipments/777')) return reply(200, { id: 777, status: 'ready_to_ship', substatus: 'printed', logistic_type: 'self_service' });
    if (url.includes('/items/MLA5')) return reply(200, { id: 'MLA5', attributes: [], variations: [{ id: 111, seller_custom_field: 'piso-gris' }, { id: 222, attributes: [{ id: 'SELLER_SKU', value_name: 'piso negro' }] }] });
    return reply(403, {});
  };
  const out = await lookup(['777'], { http, store: noMirror, tokenFor, accounts: [accounts[0]] });
  assert.deepEqual(out[0].lines, [{ sku: 'PISONEGRO', qty: 2, item_id: 'MLA5' }]);
});

import { shipmentDates } from '../lib/etiquetas.mjs';
test('shipmentDates: límite de despacho y cancelación sin inventar', () => {
  const ready = shipmentDates({ status: 'ready_to_ship', lead_time: { estimated_handling_limit: { date: '2026-11-20T23:59:59.000-03:00' } } });
  assert.match(ready.dispatch_by, /^2026-11-20T23:59:59/);
  assert.equal(ready.cancelled_at, null);
  const cancelled = shipmentDates({ status: 'cancelled', status_history: { date_cancelled: '2026-11-19T10:00:00.000-03:00' } });
  assert.match(cancelled.cancelled_at, /^2026-11-19T10:00/);
  assert.equal(shipmentDates({ status: 'cancelled' }).cancelled_at, null);
  assert.equal(shipmentDates({}).dispatch_by, null);
});

test('2/12 tarde: la lista y los envíos ya despachados se guardan en la base (sirve aunque Vercel arranque otra copia)', async () => {
  const { PENDING_KEY } = await import('../lib/etiquetas.mjs');
  resetPendingCache();
  let saved = null;
  const mem = {
    select: async (path) => (path.startsWith('crm_system_status') ? (saved ? [{ detail: saved }] : []) : [{ id: 'MLA9', sku: 'RE-608-750', title: 'Resina' }]),
    upsert: async (table, rows) => { if (table === 'crm_system_status' && rows[0].key === PENDING_KEY) saved = rows[0].detail; },
  };
  const asked = [];
  const http = async (url) => {
    asked.push(url);
    if (url.includes('/orders/search')) return reply(200, { results: [
      { id: 1, shipping: { id: 10 }, order_items: [{ item: { id: 'MLA9' }, quantity: 1 }] },
      { id: 3, shipping: { id: 30 }, order_items: [] },
    ] });
    if (url.includes('/shipments/10')) return reply(200, { id: 10, status: 'ready_to_ship', substatus: 'ready_for_pickup', logistic_type: 'cross_docking' });
    return reply(200, { id: 30, status: 'shipped', substatus: null });
  };
  const t0 = 1_800_000_000_000;
  await pending({ http, store: mem, tokenFor, accounts: [accounts[0]], now: t0 });
  assert.deepEqual(saved.shipments.map((s) => s.id), ['10']);
  assert.ok(saved.done['30'], 'el despachado queda anotado');
  resetPendingCache(); // otra copia de la función, sin memoria
  asked.length = 0;
  const rapido = await pending({ http, store: mem, tokenFor, accounts: [accounts[0]], now: t0 + 5000 });
  assert.equal(asked.length, 0, 'con la lista guardada hace menos de 20 s no pregunta a Mercado Libre');
  assert.deepEqual(rapido.shipments.map((s) => s.id), ['10']);
  resetPendingCache();
  asked.length = 0;
  await pending({ http, store: mem, tokenFor, accounts: [accounts[0]], now: t0 + 60000 });
  assert.ok(!asked.some((u) => u.includes('/shipments/30')), 'aunque sea otra copia, no vuelve a pedir el despachado');
});

test('2/12 tarde: con lista de menos de 5 min responde al instante y actualiza por detrás', async () => {
  resetPendingCache();
  const t0 = 1_800_000_000_000;
  let saved = { at: t0 - 120000, shipments: [{ id: '77', lines: [] }], done: {} };
  const mem = {
    select: async (path) => (path.startsWith('crm_system_status') ? [{ detail: saved }] : []),
    upsert: async (table, rows) => { if (table === 'crm_system_status') saved = rows[0].detail; },
  };
  let preguntas = 0;
  const http = async (url) => { preguntas += 1; return url.includes('/orders/search') ? reply(200, { results: [] }) : reply(200, {}); };
  let trabajo = null;
  const out = await pending({ http, store: mem, tokenFor, accounts: [accounts[0]], now: t0, background: (job) => { trabajo = job; return true; } });
  assert.deepEqual(out.shipments.map((s) => s.id), ['77'], 'devuelve la guardada');
  assert.equal(out.stale, true);
  assert.ok(trabajo, 'dejó el refresco para después de responder');
  await trabajo;
  assert.ok(preguntas > 0);
  assert.deepEqual(saved.shipments, [], 'el refresco guardó la lista nueva');
});

test('3/12 Felipe «que quede en 0»: con corte guardado, los pedidos anteriores no salen en Pendientes', async () => {
  const { PENDING_SINCE_KEY, desdeCorte } = await import('../lib/etiquetas.mjs');
  resetPendingCache();
  const t0 = Date.parse('2026-12-03T15:00:00-03:00');
  const snap = { at: t0 - 5000, done: {}, shipments: [
    { id: '1', date_created: '2026-12-02T23:59:00.000-03:00', lines: [] },
    { id: '2', date_created: '2026-12-03T00:00:00.000-03:00', lines: [] },
    { id: '3', date_created: '2026-12-03T09:10:00.000-03:00', lines: [] },
  ] };
  const mem = { select: async (path) => (path.includes(PENDING_SINCE_KEY) ? [{ detail: { desde: '2026-12-03T00:00:00-03:00' } }] : path.startsWith('crm_system_status') ? [{ detail: snap }] : []) };
  const out = await pending({ http: async () => reply(500, {}), store: mem, tokenFor, accounts: [accounts[0]], now: t0 });
  assert.deepEqual(out.shipments.map((s) => s.id), ['2', '3']);
  assert.deepEqual(desdeCorte([{ id: 'x' }], Date.now()).map((s) => s.id), ['x'], 'sin fecha no se pierde');
  assert.equal(desdeCorte(snap.shipments, 0).length, 3, 'sin corte, todo');
});

test('3/12 Felipe «al pedir un reporte, al segundo cambia»: una lista recortada (ML no contestó todo) no reemplaza a la completa', async () => {
  resetPendingCache();
  const t0 = 1_800_000_000_000;
  const snap = { at: t0 - 10 * 60000, done: {}, shipments: [{ id: '10', lines: [] }, { id: '20', lines: [] }, { id: '30', lines: [] }] };
  let saved = snap;
  const mem = {
    select: async (path) => (path.startsWith('crm_system_status') && !path.includes('desde') ? [{ detail: saved }] : []),
    upsert: async (table, rows) => { if (table === 'crm_system_status') saved = rows[0].detail; },
  };
  // la cuenta B falla: la lista nueva vendría solo con lo de A
  const tokenMitad = async (a) => { if (a.seller_id === 2) throw new Error('sin token'); return 't'; };
  const http = async (url) => (url.includes('/orders/search') ? reply(200, { results: [{ id: 1, shipping: { id: 10 }, order_items: [] }] }) : reply(200, { id: 10, status: 'ready_to_ship', substatus: 'ready_for_pickup', logistic_type: 'cross_docking' }));
  const out = await pending({ http, store: mem, tokenFor: tokenMitad, accounts, now: t0 });
  assert.deepEqual(out.shipments.map((s) => s.id), ['10', '20', '30'], 'sigue mostrando la lista completa guardada');
  assert.equal(out.stale, true);
  assert.equal(saved, snap, 'la recortada no pisa la guardada');
});
