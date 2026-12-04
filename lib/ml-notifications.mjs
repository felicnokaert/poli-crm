// Mercado Libre casi en tiempo real (02/12, Felipe: «datos al momento, desde Contabilium hasta Mercado Libre»).
// Mercado Libre avisa solo (notificaciones oficiales) cuando cambia una publicación, entra una pregunta, una venta,
// un envío o un reclamo. El aviso trae SOLO qué cambió (ej. {"resource":"/orders/123","topic":"orders_v2","user_id":…}),
// nunca el dato: hay que leerlo con el token de la cuenta dueña.
//  1) Receptor: POST /api/ml-notificaciones (reescrito a /api/whatsapp-webhook?ml=1). Valida la forma y la app, guarda el
//     aviso en la cola ml_notifications (una fila por tema+recurso: si llega dos veces, queda una sola) y responde 200
//     enseguida (ML pide respuesta en menos de 500 ms o reintenta).
//  2) Procesador: pg_cron de la base llama cada minuto a /api/admin-users?cron=tiempo-real SOLO si hay avisos pendientes
//     (sin avisos no se gasta nada). Lee cada recurso con el token de su cuenta y actualiza ml_items, ml_questions, el
//     resumen de ventas (ml_account_metrics, como mucho cada 10 min por cuenta) y los reclamos (como mucho cada 15 min).
// Solo lee de Mercado Libre: nunca escribe ahí.
import { db as storeFor, freshToken, ITEM_QUERY, itemRow, questionRow, saveMetrics, upsertItemRows } from './mercadolibre.mjs';
import { mlReclamosCron } from './ml-reclamos.mjs';
import { saveQuestionState } from './ml-questions-sync.mjs';
import { shopifyCron } from './shopify.mjs';
import { SHOPIFY_DIRTY_KEY } from './shopify-dirty.mjs';

const API = 'https://api.mercadolibre.com';
export const QUEUE = 'ml_notifications';
export const RT_STATUS_KEY = 'tiempo-real';
const MAX_ATTEMPTS = 5;

// Temas que se aceptan y la forma exacta del recurso de cada uno (cualquier otra cosa se descarta).
export const ML_TOPICS = {
  items: /^\/items\/MLA\d{5,15}$/,
  questions: /^\/questions\/\d{3,20}$/,
  orders_v2: /^\/orders\/\d{3,25}$/,
  shipments: /^\/shipments\/\d{3,25}$/,
  claims: /^\/post-purchase\/v1\/claims\/\d{3,25}$/,
};

/** Arma la fila de la cola desde el cuerpo del aviso. Devuelve { row } o { ignore } o { error }. */
export function notificationRow(body, environment = {}, now = new Date().toISOString()) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { error: 'forma inesperada' };
  const topic = String(body.topic || '');
  const resource = String(body.resource || '').split('?')[0];
  const userId = String(body.user_id ?? '');
  if (!/^\d{3,20}$/.test(userId)) return { error: 'user_id inválido' };
  // Si ML manda el id de la app, tiene que ser la nuestra (otra app no puede llenarnos la cola).
  if (environment.ML_CLIENT_ID && body.application_id != null && String(body.application_id) !== String(environment.ML_CLIENT_ID)) return { error: 'otra aplicación' };
  if (!ML_TOPICS[topic]) return { ignore: topic || 'sin tema' };
  if (!ML_TOPICS[topic].test(resource)) return { error: 'recurso inesperado' };
  return { row: { topic, resource, user_id: userId, received_at: now, processed_at: null, attempts: 0, last_error: null } };
}

/** Receptor del aviso. rawBody = Buffer. Una sola escritura en la base para responder rápido. */
export async function handleMlNotification({ rawBody }, store, environment = process.env, now = () => new Date().toISOString()) {
  if (rawBody && rawBody.length > 16 * 1024) return { status: 413, body: { ok: false } };
  let body;
  try { body = JSON.parse(rawBody.toString('utf8')); } catch { return { status: 400, body: { ok: false, error: 'json' } }; }
  const parsed = notificationRow(body, environment, now());
  // Temas que no usamos: 200 para que ML no reintente.
  if (parsed.ignore) return { status: 200, body: { ok: true, ignored: parsed.ignore } };
  if (parsed.error) return { status: 400, body: { ok: false, error: parsed.error } };
  // on_conflict topic,resource: si ya estaba (procesado o no), vuelve a quedar pendiente con la hora nueva.
  await store.upsert(`${QUEUE}?on_conflict=topic,resource`, [parsed.row]);
  return { status: 200, body: { ok: true } };
}

async function mlGet(http, path, token) {
  const response = await http(`${API}${path}`, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' }, signal: AbortSignal.timeout(10000) });
  if (response.status === 404) return { notFound: true };
  if (!response.ok) {
    let detail = '';
    try { detail = (await response.text()).slice(0, 140); } catch { /* sin detalle */ }
    throw new Error(`ML ${path.split('?')[0].replace(/\d{5,}/g, '…')}: HTTP ${response.status} ${detail}`.trim());
  }
  return response.json();
}

/** Lee una publicación y la guarda (sin tocar la descripción). Devuelve 'ok' | 'no existe' | 'ajena'. */
async function refreshItem(id, account, token, { http, store }) {
  const body = await mlGet(http, `/items/${encodeURIComponent(id)}?${ITEM_QUERY}`, token);
  if (body?.notFound) return 'no existe';
  if (String(body?.seller_id ?? account.seller_id) !== String(account.seller_id)) return 'ajena';
  await upsertItemRows(store, [itemRow(body, account.seller_id)]);
  return 'ok';
}

/** Procesa un aviso. Devuelve { done, note, metrics?, claims? }. Lanza si hay que reintentar. */
export async function processOne(row, account, token, { http, store }) {
  const id = row.resource.split('/').pop();
  if (row.topic === 'items') return { done: true, note: await refreshItem(id, account, token, { http, store }) };
  if (row.topic === 'questions') {
    const question = await mlGet(http, `/questions/${encodeURIComponent(id)}?api_version=4`, token);
    if (question?.notFound) return { done: true, note: 'no existe' };
    // Solo se guardan las respondidas (como la copia diaria); la respuesta llega en otro aviso de la misma pregunta.
    const saved = questionRow(question, account.seller_id);
    if (saved) await store.upsert('ml_questions', [saved]);
    // 04/12: sin responder → pendiente (pantalla Preguntas y campanita); respondida o cerrada → deja de estar pendiente.
    const state = await saveQuestionState(question, account.seller_id, store);
    return { done: true, note: saved ? 'ok' : state === 'pendiente' ? 'ok' : 'sin responder' };
  }
  if (row.topic === 'orders_v2') {
    const order = await mlGet(http, `/orders/${encodeURIComponent(id)}`, token);
    if (order?.notFound) return { done: true, note: 'no existe' };
    // La venta cambia stock y vendidas de sus publicaciones: se releen. El resumen de ventas se recalcula aparte.
    const ids = [...new Set((order?.order_items || []).map((line) => String(line?.item?.id || '')).filter((itemId) => /^MLA\d+$/.test(itemId)))].slice(0, 10);
    for (const itemId of ids) await refreshItem(itemId, account, token, { http, store });
    return { done: true, note: 'ok', metrics: true };
  }
  if (row.topic === 'claims') return { done: true, note: 'ok', claims: true };
  // shipments: Etiquetas lo consulta en vivo; el aviso solo sirve para que las pantallas se refresquen solas.
  return { done: true, note: 'ok' };
}

async function readStatus(store) {
  try { return (await store.select(`crm_system_status?select=detail&key=eq.${RT_STATUS_KEY}`))?.[0]?.detail || {}; } catch { return {}; }
}

const cronRequest = (environment) => ({ headers: { authorization: `Bearer ${environment.CRON_SECRET}` }, query: {} });
const minutesSince = (iso, now) => (iso ? (now - Date.parse(iso)) / 60000 : Infinity);

/**
 * Procesador (cada minuto con pg_cron, solo si hay algo pendiente). Hace, mientras le alcance el tiempo:
 *  1. Los avisos pendientes de ML (los más viejos primero).
 *  2. Resumen de ventas de las cuentas con ventas nuevas (cada cuenta, como mucho cada 10 min).
 *  3. Reclamos si llegó alguno (como mucho cada 15 min).
 *  4. Shopify si avisó que cambió un producto o el stock (como mucho cada 5 min).
 */
export async function processRealtime(environment = process.env, http = fetch, { store = storeFor(environment, http), now = Date.now, budgetMs = 46000 } = {}) {
  const started = now();
  const deadline = started + budgetMs;
  const out = { processed: 0, retried: 0, discarded: 0, metrics: [], claims: null, shopify: null, errors: [] };
  const pending = await store.select(`${QUEUE}?select=topic,resource,user_id,received_at,attempts&processed_at=is.null&attempts=lt.${MAX_ATTEMPTS}&order=received_at&limit=80`).catch((error) => { out.errors.push(`cola: ${String(error?.message || error).slice(0, 120)}`); return []; });
  const status = await readStatus(store);
  const ventas = { ...(status.ventas || {}) };
  let claimsDirty = false;
  const salesDirty = new Set();
  if (pending.length && environment.ML_CLIENT_ID && environment.ML_CLIENT_SECRET) {
    const accounts = await store.select('ml_accounts?select=*');
    const byId = new Map(accounts.map((account) => [String(account.seller_id), account]));
    const tokens = new Map();
    for (const row of pending) {
      if (now() > deadline - 6000) break;
      const filter = `topic=eq.${encodeURIComponent(row.topic)}&resource=eq.${encodeURIComponent(row.resource)}&received_at=eq.${encodeURIComponent(row.received_at)}`;
      const account = byId.get(String(row.user_id));
      if (!account) {
        // Aviso de una cuenta que no es nuestra: se descarta (nunca se lee nada con nuestros tokens).
        await store.patch(QUEUE, filter, { processed_at: new Date(now()).toISOString(), last_error: 'cuenta ajena' }).catch(() => null);
        out.discarded += 1;
        continue;
      }
      try {
        if (!tokens.has(account.seller_id)) tokens.set(account.seller_id, await freshToken(account, environment, http, store));
        const result = await processOne(row, account, tokens.get(account.seller_id), { http, store });
        if (result.metrics) salesDirty.add(String(account.seller_id));
        if (result.claims) claimsDirty = true;
        // Filtro con received_at: si mientras tanto llegó otro aviso del mismo recurso, queda pendiente.
        await store.patch(QUEUE, filter, { processed_at: new Date(now()).toISOString(), attempts: (row.attempts || 0) + 1, last_error: result.note === 'ok' ? null : result.note });
        out.processed += 1;
      } catch (error) {
        const message = String(error?.message || error).slice(0, 200);
        await store.patch(QUEUE, filter, { attempts: (row.attempts || 0) + 1, last_error: message }).catch(() => null);
        out.retried += 1;
        if (out.errors.length < 5) out.errors.push(message);
      }
    }
    for (const sellerId of salesDirty) {
      if (now() > deadline - 15000) break;
      if (minutesSince(ventas[sellerId], now()) < 10) continue;
      const account = byId.get(sellerId);
      try {
        const data = await saveMetrics(account, tokens.get(sellerId), http, store, { deadline: Math.min(deadline - 4000, now() + 20000) });
        ventas[sellerId] = new Date(now()).toISOString();
        out.metrics.push({ nickname: account.nickname, errors: data.errors || [] });
      } catch (error) {
        out.errors.push(`${account.nickname}: ventas: ${String(error?.message || error).slice(0, 120)}`);
      }
    }
  }
  let claimsAt = status.claimsAt || null;
  if ((claimsDirty || status.claimsPending) && environment.CRON_SECRET && now() < deadline - 25000 && minutesSince(claimsAt, now()) >= 15) {
    const result = await mlReclamosCron(cronRequest(environment), environment, http).catch((error) => ({ body: { error: String(error?.message || error) } }));
    out.claims = result?.body?.error ? `error: ${String(result.body.error).slice(0, 120)}` : 'ok';
    claimsAt = new Date(now()).toISOString();
    claimsDirty = false;
  }
  out.shopify = await maybeSyncShopify(environment, http, store, { now, deadline }).catch((error) => `error: ${String(error?.message || error).slice(0, 120)}`);
  await store.upsert('crm_system_status', [{ key: RT_STATUS_KEY, ok: !out.errors.length, last_run_at: new Date(now()).toISOString(), detail: { ventas, claimsAt, claimsPending: Boolean(claimsDirty || (status.claimsPending && out.claims == null)), last: { processed: out.processed, retried: out.retried, discarded: out.discarded, pending: pending.length, at: new Date(now()).toISOString() } } }]).catch(() => null);
  return out;
}

/** Shopify avisó que cambió un producto o el stock (crm_system_status key shopify-dirty, ok=false): se sincroniza. */
export async function maybeSyncShopify(environment, http, store, { now = Date.now, deadline = Infinity } = {}) {
  const rows = await store.select(`crm_system_status?select=ok,last_run_at,detail&key=eq.${SHOPIFY_DIRTY_KEY}`).catch(() => []);
  const flag = rows?.[0];
  if (!flag || flag.ok !== false) return null;
  if (minutesSince(flag.detail?.syncedAt, now()) < 5) return 'espera';
  if (!environment.CRON_SECRET || now() > deadline - 30000) return 'sin tiempo';
  const started = new Date(now()).toISOString();
  const result = await shopifyCron(cronRequest(environment), environment, http);
  // Solo se limpia si no llegó otro aviso mientras sincronizaba (last_run_at = hora del último aviso).
  await store.patch('crm_system_status', `key=eq.${SHOPIFY_DIRTY_KEY}&last_run_at=lte.${encodeURIComponent(started)}`, { ok: true, detail: { ...(flag.detail || {}), syncedAt: started } }).catch(() => null);
  return result?.body?.ok === false ? `error: ${String(result.body.error || '').slice(0, 120)}` : 'ok';
}

/** El cron de cada minuto (pg_cron → /api/admin-users?cron=tiempo-real). La autorización la hace api/admin-users.js. */
export async function realtimeCron(request, environment = process.env, http = fetch) {
  const result = await processRealtime(environment, http);
  return { status: 200, body: { ok: !result.errors.length, ...result } };
}
