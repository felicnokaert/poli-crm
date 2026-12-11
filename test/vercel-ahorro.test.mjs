// 11/12 (Felipe pasó a Vercel Pro: «bajemos todo lo que haga gastar de más»): pruebas de los ahorros.
import test from 'node:test';
import assert from 'node:assert/strict';
import { lookup, pending, pendingFreshMs, resetLookupCache, resetPendingCache, PENDING_FRESH_OFF_MS, PENDING_FRESH_WORK_MS } from '../lib/etiquetas.mjs';
import { sinCambios } from '../lib/ml-reclamos.mjs';
import { syncAllStock } from '../lib/contabilium.mjs';
import { enParalelo } from '../lib/mesa-chica.mjs';
import { everyVisible } from '../src/visible-interval.mjs';

const reply = (status, json) => ({ status, ok: status >= 200 && status < 300, json: async () => json });
const store = { select: async () => [{ id: 'MLA9', sku: 'X-1', title: 'Algo' }] };
const tokenFor = async () => 't';
const accounts = [{ seller_id: 1, nickname: 'A' }, { seller_id: 2, nickname: 'B' }, { seller_id: 3, nickname: 'C' }];

test('lookup de varios envíos reusa lo que contestó Mercado Libre (30 s) y el escaneo de uno pregunta siempre', async () => {
  resetLookupCache();
  const asked = [];
  const http = async (url, options) => {
    asked.push(url);
    if (options.headers.Authorization !== 'Bearer t') return reply(403, {});
    if (url.includes('/items')) return reply(200, [{ item_id: 'MLA9', quantity: 1 }]);
    return reply(200, { id: 5, status: 'ready_to_ship', substatus: 'printed', logistic_type: 'self_service' });
  };
  let t = 1_000_000;
  const now = () => t;
  await lookup(['55555555', '66666666'], { http, store, tokenFor, accounts: [accounts[0]], now });
  const first = asked.length;
  await lookup(['55555555', '66666666'], { http, store, tokenFor, accounts: [accounts[0]], now });
  assert.equal(asked.length, first, 'dentro de 30 s no vuelve a preguntar');
  await lookup(['55555555'], { http, store, tokenFor, accounts: [accounts[0]], now });
  assert.ok(asked.length > first, 'el escaneo de UNA etiqueta pregunta en el momento');
  t += 31000;
  const before = asked.length;
  await lookup(['55555555', '66666666'], { http, store, tokenFor, accounts: [accounts[0]], now });
  assert.ok(asked.length > before, 'pasados 30 s vuelve a preguntar');
});

test('la cuenta dueña se aprende de «pending» y el escaneo le pregunta solo a esa', async () => {
  resetLookupCache(); resetPendingCache();
  const asked = [];
  const tokenOf = async (a) => `t${a.seller_id}`;
  const http = async (url, options) => {
    asked.push({ url, auth: options.headers.Authorization });
    const owner = options.headers.Authorization === 'Bearer t3';
    if (url.includes('/orders/search')) return owner ? reply(200, { results: [{ id: 1, shipping: { id: 99999999 }, order_items: [] }] }) : reply(200, { results: [] });
    if (!owner) return reply(403, {});
    if (url.includes('/items')) return reply(200, []);
    return reply(200, { id: 99999999, status: 'ready_to_ship', substatus: 'printed', logistic_type: 'self_service' });
  };
  await pending({ http, store, tokenFor: tokenOf, accounts, now: Date.now() });
  asked.length = 0;
  const out = await lookup(['99999999'], { http, store, tokenFor: tokenOf, accounts });
  assert.equal(out[0].account, 'C');
  assert.deepEqual(asked.filter((a) => /\/shipments\/99999999$/.test(a.url)).map((a) => a.auth), ['Bearer t3'], 'una sola pregunta, a la cuenta correcta');
});

test('sin dueño conocido pregunta a todas las cuentas a la vez (no de a una)', async () => {
  resetLookupCache();
  let enVuelo = 0; let maximo = 0;
  const http = async (url, options) => {
    enVuelo += 1; maximo = Math.max(maximo, enVuelo);
    await new Promise((resolve) => setTimeout(resolve, 5));
    enVuelo -= 1;
    if (options.headers.Authorization !== 'Bearer t2') return reply(403, {});
    if (url.includes('/items')) return reply(200, []);
    return reply(200, { id: 7, status: 'shipped' });
  };
  const out = await lookup(['77777777'], { http, store, tokenFor: async (a) => `t${a.seller_id}`, accounts });
  assert.equal(out[0].account, 'B');
  assert.equal(maximo, 3);
});

test('pending: de noche y los domingos la lista se reusa 10 min; en horario, 45 s', () => {
  assert.equal(pendingFreshMs(Date.parse('2026-12-11T14:00:00-03:00')), PENDING_FRESH_WORK_MS);
  assert.equal(pendingFreshMs(Date.parse('2026-12-11T23:00:00-03:00')), PENDING_FRESH_OFF_MS);
  assert.equal(pendingFreshMs(Date.parse('2026-12-13T11:00:00-03:00')), PENDING_FRESH_OFF_MS, 'domingo');
  assert.equal(pendingFreshMs(Date.parse('2026-12-12T11:00:00-03:00')), PENDING_FRESH_WORK_MS, 'sábado');
});

test('pending con freshMs: dentro de ese tiempo no vuelve a preguntar a Mercado Libre', async () => {
  resetPendingCache();
  let preguntas = 0;
  const http = async (url) => { preguntas += 1; return url.includes('/orders/search') ? reply(200, { results: [] }) : reply(200, {}); };
  const t0 = 1_900_000_000_000;
  await pending({ http, store, tokenFor, accounts: [accounts[0]], now: t0, freshMs: 600000 });
  const n = preguntas;
  await pending({ http, store, tokenFor, accounts: [accounts[0]], now: t0 + 5 * 60000, freshMs: 600000 });
  assert.equal(preguntas, n);
});

test('reclamos: lo que no cambió en Mercado Libre no se vuelve a escribir', () => {
  const prev = { estado_ml: 'opened', etapa: 'claim', actualizado_ml: '2026-12-10T13:00:00+00:00' };
  assert.ok(sinCambios(prev, { status: 'opened', stage: 'claim', last_updated: '2026-12-10T10:00:00.000-03:00' }));
  assert.ok(!sinCambios(prev, { status: 'closed', stage: 'claim', last_updated: '2026-12-10T10:00:00.000-03:00' }));
  assert.ok(!sinCambios(prev, { status: 'opened', stage: 'dispute', last_updated: '2026-12-10T10:00:00.000-03:00' }));
  assert.ok(!sinCambios(prev, { status: 'opened', stage: 'claim', last_updated: '2026-12-11T10:00:00.000-03:00' }));
});

test('stock de Contabilium: una empresa leída hace poco se saltea y la vuelta termina sin pedir nada', async () => {
  const at = new Date(Date.now() - 10 * 60000).toISOString();
  const companies = { POLIPLAST: { at }, COMARG: { at }, FOAMFACTORY: { at }, POLIOCHO: { at } };
  const mem = { select: async () => [{ detail: { companies } }], upsert: async () => {} };
  let pedidos = 0;
  const env = { CONTABILIUM_POLIPLAST_CLIENT_ID: 'a', CONTABILIUM_POLIPLAST_CLIENT_SECRET: 'b', CONTABILIUM_COMARG_CLIENT_ID: 'a', CONTABILIUM_COMARG_CLIENT_SECRET: 'b' };
  const out = await syncAllStock(env, async () => { pedidos += 1; return reply(500, {}); }, mem, { deadline: Date.now() + 30000, minAgeMs: 90 * 60000 });
  assert.equal(pedidos, 0);
  assert.ok(out.every((row) => row.skipped === 'al día'));
});

test('mesa chica: las actualizaciones van varias a la vez', async () => {
  let enVuelo = 0; let maximo = 0; let hechas = 0;
  await enParalelo(Array.from({ length: 20 }, (_, i) => i), 8, async () => { enVuelo += 1; maximo = Math.max(maximo, enVuelo); await new Promise((r) => setTimeout(r, 2)); enVuelo -= 1; hechas += 1; });
  assert.equal(hechas, 20);
  assert.equal(maximo, 8);
  await enParalelo([], 8, async () => { throw new Error('no'); });
});

test('everyVisible: con la pestaña escondida no consulta y al volver consulta si ya pasó el intervalo', async () => {
  const listeners = {};
  const doc = { visibilityState: 'hidden', addEventListener: (k, f) => { listeners[k] = f; }, removeEventListener: (k) => { delete listeners[k]; } };
  let t = 0; let calls = 0;
  const stop = everyVisible(() => { calls += 1; }, 10, { doc, now: () => t });
  await new Promise((r) => setTimeout(r, 35));
  assert.equal(calls, 0, 'escondida: nada');
  t = 50; doc.visibilityState = 'visible'; listeners.visibilitychange();
  assert.equal(calls, 1, 'al volver, enseguida');
  listeners.visibilitychange();
  assert.equal(calls, 1, 'no repite si no pasó el intervalo');
  stop();
  assert.ok(!listeners.visibilitychange);
});
