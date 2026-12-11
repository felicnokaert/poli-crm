// Control de etiquetas de Mercado Libre (19/11): API de SOLO CONSULTA para la app de preparación (app de conteo, otro repositorio).
// El CRM no guarda nada de las etiquetas (escaneos, cortes y feriados viven en la base de esa app) y NUNCA devuelve datos del comprador:
// solo estado del envío, cuenta, SKU y cantidad. Clave larga en el encabezado X-Api-Key (LABELS_API_KEY; LABELS_API_KEY_NEXT permite
// rotarla sin cortar: las dos valen hasta que se borra la vieja). Rutas (vercel.json las reescribe a /api/admin-users?etiquetas=...):
//   GET /api/etiquetas/lookup?ids=1,2,3[&desc=1]   GET /api/etiquetas/pending?from=&to=   GET /api/etiquetas/health   POST /api/etiquetas/mail (4/12: mails de Logística desde info@, lib/logistica-mail.mjs)
import { db, freshToken, skuOfItem, variationSkus } from './mercadolibre.mjs';
import { returnLookup } from './ml-returns.mjs';
import { safeEqual } from './safe-equal.mjs';
import { mandarLogistica } from './logistica-mail.mjs';

const API = 'https://api.mercadolibre.com';
export const MAX_IDS = 50;
const READY = new Set(['ready_to_print', 'printed', 'ready_for_pickup']);
const hits = new Map(); // límite de pedidos por clave, por instancia (best effort)
export const RATE_LIMIT = 120; // por minuto

export function keyIsValid(received, environment = process.env) {
  return [environment.LABELS_API_KEY, environment.LABELS_API_KEY_NEXT].some((key) => key && String(key).length >= 24 && safeEqual(String(received || ''), String(key)));
}
export function rateLimited(key, now = Date.now()) {
  const bucket = Math.floor(now / 60000);
  const entry = hits.get(key);
  const count = entry?.bucket === bucket ? entry.count + 1 : 1;
  hits.set(key, { bucket, count });
  return count > RATE_LIMIT;
}
export function parseIds(text) {
  return [...new Set(String(text || '').split(/[,\s]+/).map((part) => part.replace(/\D/g, '')).filter((id) => id.length >= 8 && id.length <= 16))].slice(0, MAX_IDS);
}
// Fecha ISO con hora de Argentina (-03:00).
export function arIso(value) {
  const ms = Date.parse(value);
  if (!Number.isFinite(ms)) return null;
  return `${new Date(ms - 3 * 3600000).toISOString().slice(0, 19)}-03:00`;
}
export const isFull = (shipment) => (shipment?.logistic_type || shipment?.logistic?.type) === 'fulfillment';
export const isReady = (shipment) => shipment?.status === 'ready_to_ship' && READY.has(shipment?.substatus) && !isFull(shipment);

// Fecha límite para despachar y fecha de cancelación. ML las manda en distintos lugares según el formato:
// se prueba cada uno y, si no viene, queda null (nunca se inventa).
const firstDate = (...values) => values.map((value) => (value && typeof value === 'object' ? value.date : value)).find((value) => value && Number.isFinite(Date.parse(value))) || null;
export function shipmentDates(shipment = {}) {
  const lead = shipment.lead_time || {};
  const option = shipment.shipping_option || {};
  const history = shipment.status_history || {};
  const dispatchBy = firstDate(lead.estimated_handling_limit, option.estimated_handling_limit, shipment.estimated_handling_limit, lead.buffering, option.buffering);
  const cancelledAt = shipment.status === 'cancelled'
    ? firstDate(history.date_cancelled, shipment.date_cancelled, shipment.cancelled_at)
    : null;
  return { dispatch_by: dispatchBy ? arIso(dispatchBy) : null, cancelled_at: cancelledAt ? arIso(cancelledAt) : null, last_updated: shipment.last_updated ? arIso(shipment.last_updated) : null };
}

async function mlGet(http, path, token, headers = {}) {
  const response = await http(`${API}${path}`, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json', ...headers }, signal: AbortSignal.timeout(12000) });
  const body = await response.json().catch(() => null);
  return { status: response.status, ok: response.ok, body };
}

// 02/12 (reclamo FOAMFACTORY 5621941541: se vendieron 6 baldes ROJOS y salieron BLANCOS porque el título de la publicación
// dice «Blanco» y el color elegido viene en la variación): la variación elegida va con cada línea («Color: Rojo»).
export function variacionDe(item = {}) {
  const attrs = Array.isArray(item?.variation_attributes) ? item.variation_attributes : [];
  return attrs.map((a) => (a?.name && a?.value_name ? `${a.name}: ${a.value_name}` : '')).filter(Boolean).join(' · ').slice(0, 80);
}

// SKU y título por publicación (el envío no trae el SKU: sale de ml_items.sku).
async function itemInfo(store, ids) {
  const unique = [...new Set(ids.filter(Boolean))];
  const map = new Map();
  for (let index = 0; index < unique.length; index += 100) {
    const rows = await store.select(`ml_items?select=id,sku,title,variation_skus&id=in.(${unique.slice(index, index + 100).join(',')})`).catch(() => []);
    for (const row of rows) map.set(row.id, row);
  }
  return map;
}
// SKU de una línea (20/11: las publicaciones con variaciones guardan el SKU en cada variación). Orden: SKU de la publicación → el de la
// variación que se vendió (variation_id) → el único que comparten todas → si quedan varios sin poder elegir, sku null y sku_options.
export function pickSku(row = {}, variationId = '') {
  if (row?.sku) return { sku: String(row.sku), options: [] };
  const options = (Array.isArray(row?.variation_skus) ? row.variation_skus : []).map((entry) => ({ id: String(entry.id), sku: String(entry.sku) }));
  const sold = variationId ? options.find((entry) => entry.id === String(variationId)) : null;
  if (sold) return { sku: sold.sku, options: [] };
  const distinct = [...new Set(options.map((entry) => entry.sku))];
  if (distinct.length === 1) return { sku: distinct[0], options: [] };
  return { sku: null, options: distinct.slice(0, 12) };
}
const lineOf = (itemId, qty, info, withDesc, variationId = '') => {
  const row = info.get(itemId);
  const { sku, options } = pickSku(row, variationId);
  const line = { sku, qty: Number(qty) || 0, item_id: itemId || null };
  if (options.length) line.sku_options = options;
  if (withDesc) line.description = String(row?.title || '').slice(0, 120);
  return line;
};

// Si el espejo no tiene SKU de esa publicación (todavía no se actualizó con las variaciones), se pregunta a Mercado Libre en el momento
// con el token de la cuenta dueña y se completa el espejo en memoria (solo para esta respuesta).
async function fillLive(info, itemIds, { http, token, budget = 8 }) {
  const missing = [...new Set(itemIds.filter(Boolean))].filter((id) => { const row = info.get(id); return row && !row.sku && !(row.variation_skus || []).length; }).slice(0, budget);
  await pool(missing, 4, async (id) => {
    const live = await mlGet(http, `/items/${id}?include_attributes=all`, token);
    if (!live.ok) return;
    const row = info.get(id);
    row.sku = skuOfItem(live.body);
    row.variation_skus = variationSkus(live.body);
  }, Date.now() + 12000);
}

async function pool(list, size, job, deadline) {
  const out = new Array(list.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(size, list.length) }, async () => {
    while (next < list.length) {
      const index = next++;
      if (Date.now() > deadline) { out[index] = { skipped: true }; continue; }
      out[index] = await job(list[index]);
    }
  }));
  return out;
}

const cache = new Map(); // envío → cuenta dueña (el token de otra cuenta da 403)
// 11/12 (consumo de Vercel): la cuenta dueña también se aprende de «pending» (cada envío listo ya trae su cuenta), así
// al escanear se pregunta UNA vez a la cuenta correcta y no a las 6 de a una. Tope para que la memoria no crezca sin fin.
function rememberOwner(id, sellerId) {
  if (cache.size > 20000) cache.clear();
  cache.set(String(id), String(sellerId));
}
// 11/12 (consumo de Vercel): el control de «se canceló» de Etiquetas pide hasta 50 envíos cada 2 minutos desde cada
// celular, y el tablero pide los mismos envíos cada minuto. Lo que Mercado Libre contestó se reusa un rato corto para
// todos: 30 s si el envío todavía puede cambiar, 10 min si ya terminó (despachado, entregado, cancelado). El escaneo de
// UNA etiqueta (la pantalla de escanear) pregunta siempre en el momento.
export const LOOKUP_CACHE_MS = 30000;
export const LOOKUP_FINAL_CACHE_MS = 10 * 60000;
const lookupCache = new Map(); // envío → { at, row }
export function resetLookupCache() { lookupCache.clear(); cache.clear(); }
function cachedLookup(id, now) {
  const hit = lookupCache.get(String(id));
  if (!hit) return null;
  const ttl = FINAL_STATUS.has(hit.row?.shipment?.status) ? LOOKUP_FINAL_CACHE_MS : LOOKUP_CACHE_MS;
  if (now - hit.at > ttl) { lookupCache.delete(String(id)); return null; }
  return hit.row;
}
function saveLookup(id, row, now) {
  if (!row?.shipment) return;
  if (lookupCache.size > 5000) lookupCache.clear();
  lookupCache.set(String(id), { at: now, row });
}

async function shipmentFor(id, account, http, tokenFor) {
  let token;
  try { token = await tokenFor(account); } catch { return { error: 'sin acceso a la cuenta' }; }
  const shipment = await mlGet(http, `/shipments/${id}`, token, { 'x-format-new': 'true' });
  if (shipment.status === 403 || shipment.status === 404) return { other: true };
  if (!shipment.ok) return { error: `Mercado Libre respondió ${shipment.status}` };
  return { token, shipment };
}

export async function lookup(ids, { http, store, tokenFor, accounts, withDesc = false, deadline = Date.now() + 50000, useCache = ids.length > 1, now = Date.now }) {
  const shipments = await pool(ids, 6, async (id) => {
    if (useCache) { const hit = cachedLookup(id, now()); if (hit) return hit; }
    const owner = accounts.find((a) => String(a.seller_id) === cache.get(String(id)));
    let found = null;
    let sawError = null;
    if (owner) {
      const r = await shipmentFor(id, owner, http, tokenFor);
      if (r.shipment) found = { account: owner, ...r };
      else if (r.error) sawError = r.error;
    }
    if (!found) {
      // 11/12: sin dueño conocido, se pregunta a las demás cuentas A LA VEZ (antes de a una: con 6 cuentas, hasta 6 esperas seguidas).
      const rest = accounts.filter((a) => a !== owner);
      const tries = await Promise.all(rest.map((account) => shipmentFor(id, account, http, tokenFor).then((r) => ({ account, ...r }))));
      found = tries.find((r) => r.shipment) || null;
      if (!found) sawError = sawError || tries.find((r) => r.error)?.error || null;
    }
    if (!found) return { id, notFound: !sawError, error: sawError };
    rememberOwner(id, found.account.seller_id);
    const items = await mlGet(http, `/shipments/${id}/items`, found.token);
    if (!items.ok) return { id, error: `Mercado Libre respondió ${items.status}` };
    const row = { id, account: found.account, shipment: found.shipment.body, items: Array.isArray(items.body) ? items.body : items.body?.items || [] };
    saveLookup(id, row, now());
    return row;
  }, deadline);
  const info = await itemInfo(store, shipments.flatMap((row) => (row?.items || []).map((item) => item.item_id ?? item.id)));
  for (const row of shipments) {
    if (!row?.account) continue;
    try { await fillLive(info, (row.items || []).map((item) => item.item_id ?? item.id), { http, token: await tokenFor(row.account) }); } catch { /* sigue con lo que hay */ }
  }
  return shipments.map((row, index) => {
    const id = ids[index];
    if (!row || row.skipped) return { id, found: false, error: 'sin_tiempo' };
    if (!row.shipment) return { id, found: false, ...(row.error ? { error: row.error } : {}) };
    const shipment = row.shipment;
    return {
      id, found: true, status: shipment.status ?? null, substatus: shipment.substatus ?? null,
      cancelled: shipment.status === 'cancelled', logistic_type: shipment.logistic_type ?? shipment.logistic?.type ?? null, full: isFull(shipment),
      account: row.account.nickname || String(row.account.seller_id), date_created: arIso(shipment.date_created), ...shipmentDates(shipment),
      lines: row.items.map((item) => lineOf(item.item_id ?? item.id, item.quantity, info, withDesc, item.variation_id ?? item.variation?.id ?? '')),
    };
  });
}

// 02/12 (Felipe: «tarda mucho en consultar pendientes»). Antes: las 3 cuentas una detrás de otra y, cada minuto y por
// cada celular, una consulta a ML por CADA pedido pago de 3 días (también los ya despachados). Ahora:
// - las cuentas van en paralelo;
// - un envío que ya salió (shipped, delivered, cancelled, not_delivered) no vuelve a estar listo: se recuerda 6 h y no se
//   pregunta de nuevo;
// - la respuesta entera se reusa 20 s (varios celulares abriendo Pendientes a la vez = una sola consulta a ML);
// - los títulos van en la misma respuesta (salen del espejo ml_items, que ya se lee): la pantalla no hace otra consulta.
const FINAL_STATUS = new Set(['shipped', 'delivered', 'cancelled', 'not_delivered']);
const doneShipments = new Map(); // envío → hora en que se vio terminado
const DONE_TTL = 4 * 86400000; // un envío despachado no vuelve a estar listo: se recuerda mientras su pedido entra en los 3 días
const pendingCache = new Map(); // from|to → { at, value }
export const PENDING_CACHE_MS = 20000;
export function resetPendingCache() { pendingCache.clear(); doneShipments.clear(); resetPendingSince(); }
const isDone = (id, now) => { const at = doneShipments.get(String(id)); if (!at) return false; if (now - at > DONE_TTL) { doneShipments.delete(String(id)); return false; } return true; };

// Envíos listos para despachar de pedidos pagos entre from y to (por defecto los últimos 3 días). Sin Full.
// 02/12 (tarde, Felipe: «sigue lento, muy»): la memoria de arriba se pierde cada vez que Vercel arranca otra copia de la
// función. Ahora también se guarda en la base (crm_system_status key etiquetas-pending): la última lista y los envíos que
// ya salieron. Así una consulta nueva arranca sabiendo qué no preguntar, y si la lista tiene menos de 20 s se devuelve tal cual.
export const PENDING_KEY = 'etiquetas-pending';
async function readSnapshot(store) {
  try {
    const rows = await store.select(`crm_system_status?select=detail&key=eq.${PENDING_KEY}`);
    const detail = rows?.[0]?.detail;
    return detail && typeof detail === 'object' && Array.isArray(detail.shipments) ? detail : null;
  } catch { return null; }
}
async function saveSnapshot(store, value, now) {
  if (typeof store?.upsert !== 'function') return;
  const done = {};
  for (const [id, at] of doneShipments) if (now - at < 4 * 86400000) done[id] = at;
  try { await store.upsert('crm_system_status', [{ key: PENDING_KEY, ok: true, last_run_at: new Date(now).toISOString(), detail: { at: now, shipments: value.shipments, done } }]); } catch { /* sin guardar: la próxima calcula de nuevo */ }
}

// 02/12 (tarde, Felipe: «Pendientes sigue demorando mucho»): aunque se recuerden los despachados, cada consulta igual
// preguntaba a Mercado Libre por los ~140 envíos listos, uno por uno. Ahora, si la lista guardada tiene menos de 5 min,
// se responde AL INSTANTE con ella y se actualiza por detrás (después de responder, con el waitUntil de Vercel).
// Así cada celular la recibe en lo que tarda leer la base; la próxima consulta (cada minuto) ya trae la nueva.
export const PENDING_STALE_MS = 5 * 60000;
const REFRESH_LOCK_MS = 45000;
let refreshingSince = 0;
function runAfterResponse(promise) {
  try {
    const ctx = globalThis[Symbol.for('@vercel/request-context')]?.get?.();
    if (ctx?.waitUntil) { ctx.waitUntil(promise); return true; }
  } catch { /* fuera de Vercel */ }
  return false;
}

// 03/12 (Felipe: «todo lo anterior a hoy me lo borres, que quede en 0»): corte de Pendientes. Los envíos de pedidos
// creados antes de esta fecha no se listan más (ni en la app, ni en el Drive, ni en cortes/reportes, que leen esta lista).
// Se guarda en crm_system_status key etiquetas-pendientes-desde (detail.desde, ISO con hora argentina). Sin fila = sin corte.
export const PENDING_SINCE_KEY = 'etiquetas-pendientes-desde';
let sinceCache = { at: 0, value: 0 };
export function resetPendingSince() { sinceCache = { at: 0, value: 0 }; }
async function readSince(store, now) {
  if (now - sinceCache.at < 60000) return sinceCache.value;
  let value = 0;
  try {
    const rows = await store.select(`crm_system_status?select=detail&key=eq.${PENDING_SINCE_KEY}`);
    value = Date.parse(rows?.[0]?.detail?.desde) || 0;
  } catch { value = sinceCache.value; }
  sinceCache = { at: now, value };
  return value;
}
/** Saca de la lista los envíos de pedidos creados antes del corte (sin fecha = se deja, mejor que perderlo). */
export function desdeCorte(shipments = [], since = 0) {
  if (!since) return shipments;
  return shipments.filter((s) => { const t = Date.parse(s?.date_created); return !Number.isFinite(t) || t >= since; });
}

// 11/12 (consumo de Vercel): de noche y los domingos nadie prepara, pero la pantalla del depósito y alguna pestaña
// quedan abiertas y piden «pending» cada minuto; cada pedido así volvía a preguntar a Mercado Libre por todos los envíos.
// Fuera de horario (lunes a sábado de 7 a 20, hora argentina) la lista se reusa 10 minutos; en horario, 45 segundos.
export const PENDING_FRESH_WORK_MS = 45000;
export const PENDING_FRESH_OFF_MS = 10 * 60000;
export function pendingFreshMs(now = Date.now()) {
  const ar = new Date(now - 3 * 3600000);
  const dow = ar.getUTCDay(); const h = ar.getUTCHours();
  return dow !== 0 && h >= 7 && h < 20 ? PENDING_FRESH_WORK_MS : PENDING_FRESH_OFF_MS;
}

export async function pending(options) {
  const since = options.from || options.to ? 0 : await readSince(options.store, options.now ?? Date.now());
  const value = await pendingRaw(options);
  return since ? { ...value, shipments: desdeCorte(value.shipments, since), since: new Date(since).toISOString() } : value;
}

async function pendingRaw(options) {
  const { store, from, to, withDesc = true, now = Date.now(), background = runAfterResponse, freshMs = PENDING_CACHE_MS } = options;
  const staleMs = Math.max(PENDING_STALE_MS, freshMs * 2);
  const cacheKey = `${from || ''}|${to || ''}|${withDesc ? 1 : 0}`;
  const hit = pendingCache.get(cacheKey);
  if (hit && now - hit.at < freshMs) return hit.value;
  const standard = !from && !to && withDesc;
  if (standard) {
    const snap = await readSnapshot(store);
    if (snap) {
      for (const [id, at] of Object.entries(snap.done || {})) if (!doneShipments.has(id) && now - Number(at) < DONE_TTL) doneShipments.set(id, Number(at));
      const age = now - Number(snap.at);
      const value = { shipments: snap.shipments, partial: false, errors: [], at: new Date(Number(snap.at)).toISOString() };
      if (age < freshMs) { pendingCache.set(cacheKey, { at: Number(snap.at), value }); return value; }
      if (age < staleMs) {
        const lockedElsewhere = now - Number(snap.refreshing_at || 0) < REFRESH_LOCK_MS;
        if (!lockedElsewhere && now - refreshingSince > REFRESH_LOCK_MS) {
          refreshingSince = now;
          await markRefreshing(store, snap, now);
          const job = computePending({ ...options, deadline: Date.now() + 50000 }).catch(() => null).finally(() => { refreshingSince = 0; });
          if (!background(job)) await job.catch(() => null); // sin waitUntil (pruebas, otro servidor): se espera como antes
        }
        return { ...value, stale: true };
      }
    }
    // 03/12 (Felipe: «al pedir un reporte, al segundo cambia lo que muestra Pendientes»): si Mercado Libre no contestó
    // todo a tiempo (partial) o falló una cuenta, la lista nueva viene recortada. Antes se devolvía igual y Pendientes
    // «cambiaba» por un rato. Ahora, si hay una lista completa guardada (de menos de 6 h), se devuelve esa (sin los que ya
    // se sabe que salieron) y se avisa que es vieja; la próxima consulta completa la reemplaza.
    const fresh = await computePending(options);
    if ((fresh.partial || fresh.errors.length) && snap && now - Number(snap.at) < 6 * 3600000) {
      const kept = { shipments: snap.shipments.filter((s) => !isDone(s.id, Date.now())), partial: true, errors: fresh.errors, at: new Date(Number(snap.at)).toISOString(), stale: true };
      pendingCache.set(cacheKey, { at: now, value: kept }); // 20 s: no volver a preguntarle a ML enseguida
      return kept;
    }
    return fresh;
  }
  return computePending(options);
}

async function markRefreshing(store, snap, now) {
  if (typeof store?.upsert !== 'function') return;
  try { await store.upsert('crm_system_status', [{ key: PENDING_KEY, ok: true, last_run_at: new Date(Number(snap.at)).toISOString(), detail: { ...snap, refreshing_at: now } }]); } catch { /* sigue igual */ }
}

async function computePending({ http, store, tokenFor, accounts, from, to, withDesc = true, deadline = Date.now() + 50000, now = Date.now() }) {
  const cacheKey = `${from || ''}|${to || ''}|${withDesc ? 1 : 0}`;
  const standard = !from && !to && withDesc;
  const fromIso = new Date(Date.parse(from) || now - 3 * 86400000).toISOString();
  const toIso = Number.isFinite(Date.parse(to)) ? new Date(Date.parse(to)).toISOString() : '';
  const errors = [];
  let partial = false;
  const perAccount = await Promise.all(accounts.map(async (account) => {
    const label = account.nickname || String(account.seller_id);
    const found = [];
    let token;
    try { token = await tokenFor(account); } catch { errors.push(`${label}: sin acceso`); return found; }
    const orders = [];
    for (let offset = 0; offset < 200 && Date.now() < deadline; offset += 50) {
      const page = await mlGet(http, `/orders/search?seller=${encodeURIComponent(account.seller_id)}&order.status=paid&order.date_created.from=${encodeURIComponent(fromIso)}${toIso ? `&order.date_created.to=${encodeURIComponent(toIso)}` : ''}&sort=date_desc&limit=50&offset=${offset}`, token);
      if (!page.ok) { errors.push(`${label}: pedidos (${page.status})`); break; }
      const rows = page.body?.results || [];
      orders.push(...rows);
      if (rows.length < 50) break;
    }
    for (const order of orders) if (order.shipping?.id) rememberOwner(order.shipping.id, account.seller_id);
    const withShipping = orders.filter((order) => order.shipping?.id && !isDone(order.shipping.id, now));
    const results = await pool(withShipping, 16, async (order) => {
      const shipment = await mlGet(http, `/shipments/${order.shipping.id}`, token, { 'x-format-new': 'true' });
      if (shipment.ok && FINAL_STATUS.has(shipment.body?.status)) doneShipments.set(String(order.shipping.id), now);
      return { order, shipment: shipment.ok ? shipment.body : null };
    }, deadline);
    for (const row of results) {
      if (row?.skipped) partial = true;
      else if (row?.shipment && isReady(row.shipment)) found.push({ account: label, order: row.order, shipment: row.shipment });
    }
    return found;
  }));
  const found = perAccount.flat();
  const info = await itemInfo(store, found.flatMap((row) => (row.order.order_items || []).map((line) => line.item?.id)));
  const seen = new Set();
  const shipments = found.filter((row) => !seen.has(row.shipment.id) && seen.add(row.shipment.id)).map((row) => ({
    id: String(row.shipment.id), found: true, status: row.shipment.status, substatus: row.shipment.substatus, cancelled: false,
    logistic_type: row.shipment.logistic_type ?? row.shipment.logistic?.type ?? null, account: row.account, date_created: arIso(row.shipment.date_created), ...shipmentDates(row.shipment),
    lines: (row.order.order_items || []).map((line) => { const made = lineOf(line.item?.id, line.quantity, info, withDesc, line.item?.variation_id ?? ''); if (withDesc && !made.description && line.item?.title) made.description = String(line.item.title).slice(0, 120); const own = String(line.item?.seller_sku || line.item?.seller_custom_field || '').trim().toUpperCase().replace(/\s+/g, ''); const variacion = variacionDe(line.item); if (variacion) made.variacion = variacion; return own ? { ...made, sku: own, sku_options: undefined } : made; }),
  }));
  const value = { shipments, partial, errors, at: new Date(now).toISOString() };
  if (!partial && !errors.length) {
    pendingCache.set(cacheKey, { at: now, value });
    if (standard) await saveSnapshot(store, value, now);
  }
  return value;
}

export async function health(store) {
  const rows = await store.select('ml_accounts?select=nickname,updated_at,last_sync_at,last_refresh_at');
  const times = rows.flatMap((row) => [row.updated_at, row.last_sync_at, row.last_refresh_at]).map((value) => Date.parse(value)).filter(Number.isFinite);
  return { ok: true, accounts: rows.length, last_sync_at: times.length ? arIso(new Date(Math.max(...times)).toISOString()) : null };
}

// 11/12 (consumo de Vercel): cada pedido a /api/etiquetas leía las cuentas de ML de la base (también cuando la respuesta
// salía de la memoria). Ahora se guardan 60 s en memoria. El token se pide una sola vez por cuenta aunque varios envíos lo
// necesiten a la vez (antes, con el token vencido, cada envío pedía uno nuevo en paralelo) y queda en la copia en memoria.
export const ACCOUNTS_CACHE_MS = 60000;
let accountsCache = { at: 0, rows: null };
const tokenInflight = new Map();
export function resetAccountsCache() { accountsCache = { at: 0, rows: null }; tokenInflight.clear(); }
async function mlAccounts(store, now) {
  if (accountsCache.rows && now - accountsCache.at < ACCOUNTS_CACHE_MS) return accountsCache.rows;
  const rows = await store.select('ml_accounts?select=*&order=nickname');
  accountsCache = { at: now, rows };
  return rows;
}
async function accountToken(account, environment, http, store) {
  if (account.access_token && account.expires_at && new Date(account.expires_at) > new Date(Date.now() + 60000)) return account.access_token;
  const key = String(account.seller_id);
  if (!tokenInflight.has(key)) {
    tokenInflight.set(key, (async () => {
      const token = await freshToken({ ...account, expires_at: null }, environment, http, store);
      account.access_token = token;
      account.expires_at = new Date(Date.now() + 5 * 3600000).toISOString(); // ML da 6 h; se toma 5 por las dudas
      return token;
    })().finally(() => tokenInflight.delete(key)));
  }
  return tokenInflight.get(key);
}

export function setCors(response, environment = process.env) {
  response.setHeader('Access-Control-Allow-Origin', environment.LABELS_ORIGINS || '*');
  response.setHeader('Access-Control-Allow-Headers', 'X-Api-Key, Content-Type');
  response.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  response.setHeader('Cache-Control', 'no-store');
}

export async function etiquetasHandler(request, response, environment = process.env, http = fetch) {
  setCors(response, environment);
  if (request.method === 'OPTIONS') return response.status(204).end();
  const route = String(request.query?.etiquetas || '');
  // 4/12: POST /api/etiquetas/mail = mails de Logística desde info@ (lib/logistica-mail.mjs). Todo lo demás es GET.
  if (request.method !== (route === 'mail' ? 'POST' : 'GET')) return response.status(405).json({ error: 'Método no permitido.' });
  if (!environment.LABELS_API_KEY) return response.status(503).json({ error: 'Falta cargar LABELS_API_KEY en Vercel.' });
  const received = request.headers?.['x-api-key'] || '';
  if (!keyIsValid(received, environment)) return response.status(401).json({ error: 'Clave inválida.' });
  if (rateLimited(String(received).slice(-8))) return response.status(429).json({ error: 'Demasiados pedidos: esperá un minuto.' });
  const store = db(environment, http);
  if (route === 'mail') {
    try {
      const body = typeof request.body === 'string' ? JSON.parse(request.body || '{}') : (request.body || {});
      const out = await mandarLogistica(body, { store, environment, http });
      return response.status(out.status).json(out.body);
    } catch (error) {
      return response.status(502).json({ ok: false, error: `No salió el mail: ${String(error?.message || error).slice(0, 160)}` });
    }
  }
  try {
    if (route === 'health') return response.status(200).json(await health(store));
    if (!environment.ML_CLIENT_ID || !environment.ML_CLIENT_SECRET) return response.status(503).json({ error: 'Falta la conexión con Mercado Libre.' });
    const accounts = await mlAccounts(store, Date.now());
    const tokenFor = (account) => accountToken(account, environment, http, store);
    const withDesc = request.query?.desc === '1';
    if (route === 'lookup') {
      const ids = parseIds(request.query?.ids);
      if (!ids.length) return response.status(400).json({ error: `Pasá ids de envío separados por coma (hasta ${MAX_IDS}).` });
      return response.status(200).json({ ok: true, shipments: await lookup(ids, { http, store, tokenFor, accounts, withDesc, deadline: Date.now() + 40000 }) });
    }
    if (route === 'return-lookup') {
      // Devoluciones (25/11, Diego): el número de la etiqueta de vuelta. ?debug=1 devuelve qué se probó (para ajustar con la primera real).
      const result = await returnLookup(request.query?.id, { http, store, tokenFor, accounts, withDebug: request.query?.debug === '1' });
      return response.status(result.found ? 200 : result.error ? 400 : 404).json(result);
    }
    if (route === 'pending') return response.status(200).json({ ok: true, ...(await pending({ http, store, tokenFor, accounts, from: request.query?.from, to: request.query?.to, withDesc: true, freshMs: pendingFreshMs() })) });
    return response.status(404).json({ error: 'Ruta desconocida.' });
  } catch (error) {
    return response.status(502).json({ error: `Falló la consulta a Mercado Libre: ${String(error?.message || error).slice(0, 160)}` });
  }
}
