// Mercado Libre → conocimiento del CRM (20/10). Solo LEE: publicaciones propias (título, atributos,
// descripción) y preguntas ya respondidas. Nunca publica, responde ni cambia nada en Mercado Libre.
// Las claves de la aplicación viven en Vercel (ML_CLIENT_ID, ML_CLIENT_SECRET) y los tokens de cada
// cuenta en la tabla ml_accounts, que solo lee la clave de servicio (el navegador nunca los ve).
// Solo Felipe conecta cuentas y actualiza.
import { probeAds } from './ml-ads-probe.mjs';
import { refreshAds } from './ml-ads.mjs';
import { itemHealth } from './ml-health.mjs';
import { competitorIds, discoverCompetitors, refreshCompetitors, refreshTrends } from './ml-competition.mjs';
import { CATALOG_SOURCE, catalogListingIds, refreshCatalog } from './ml-catalog.mjs';
import { economicsRows, itemEconomics, sampleShipping } from './ml-economics.mjs';
import { authenticatedCorporateUser, serviceHeaders } from './corporate-auth.mjs';
import { isAdminEmail } from './admin-users.mjs';
import { safeEqual } from './safe-equal.mjs';
import { isMissingTable, syncPendingQuestions } from './ml-questions-sync.mjs';
import { scopeAbilities } from '../src/ml-question-rules.mjs';

const API = 'https://api.mercadolibre.com';
const AUTH = 'https://auth.mercadolibre.com.ar/authorization';
export const ML_REDIRECT_URI = 'https://poli-crm.vercel.app/';
const ITEMS_PAGE = 50; // por llamada de sincronización (cada publicación pide además su descripción)
const QUESTIONS_PAGE = 50;
const QUESTIONS_PER_CALL = 4; // páginas de preguntas por llamada (200 preguntas)
const ML_MAX_OFFSET = 1000; // Mercado Libre no deja pedir más allá de la posición 1000
const ITEMS_PER_QUESTIONS_CALL = 20; // publicaciones por llamada al traer preguntas de a una publicación
// 27/11: `variations` + include_attributes=all: sin eso ML no manda las variaciones ni su SELLER_SKU y las publicaciones con
// colores o talles (guantes, baldes, pisos, almohadas) figuraban «Sin SKU» aunque en ML lo tienen (lo marcó Brenda).
export const ITEM_FIELDS = 'id,title,permalink,status,sub_status,tags,price,currency_id,category_id,sold_quantity,available_quantity,listing_type_id,video_id,pictures,health,thumbnail,secure_thumbnail,date_created,last_updated,attributes,seller_custom_field,variations,shipping,inventory_id';
export const ITEM_QUERY = `attributes=${ITEM_FIELDS}&include_attributes=all`;

async function errorText(response) {
  const body = await response.json().catch(() => null);
  return body?.message || body?.error_description || body?.error || `HTTP ${response.status}`;
}

function plainAttributes(attributes = []) {
  return (attributes || [])
    .filter((item) => item?.name && item?.value_name)
    .map((item) => ({ name: String(item.name), value: String(item.value_name) }))
    .slice(0, 60);
}

// SKU de la publicación, en mayúsculas y sin espacios (igual que el del catálogo del cotizador). Sale del atributo
// SELLER_SKU o "SKU", y si no, del campo propio del vendedor.
export function skuOfItem(item = {}) {
  const attributes = Array.isArray(item.attributes) ? item.attributes : [];
  const attribute = attributes.find((entry) => entry?.id === 'SELLER_SKU' && entry?.value_name) || attributes.find((entry) => String(entry?.name || '').toUpperCase() === 'SKU' && entry?.value_name);
  const raw = attribute?.value_name || item.seller_custom_field || '';
  return String(raw).trim().toUpperCase().replace(/\s+/g, '');
}

// SKU de cada variación (20/11: las publicaciones con colores o talles guardan el SKU en la variación, no en la publicación).
export function variationSkus(item = {}) {
  const found = [];
  for (const variation of Array.isArray(item.variations) ? item.variations : []) {
    const sku = skuOfItem({ attributes: variation?.attributes, seller_custom_field: variation?.seller_custom_field });
    if (sku) found.push({ id: String(variation.id), sku });
  }
  return found.slice(0, 60);
}

// Lo que se guarda de una publicación (sin datos de compradores). Sin `description` (undefined) no la
// toca: la actualización diaria solo refresca estado, video, fotos y calidad.
export function itemRow(item, sellerId, description) {
  const row = {
    id: String(item.id),
    seller_id: String(sellerId),
    title: String(item.title || ''),
    permalink: item.permalink || '',
    status: item.status || '',
    sub_status: Array.isArray(item.sub_status) ? item.sub_status.map(String).slice(0, 20) : [],
    tags: Array.isArray(item.tags) ? item.tags.map(String).slice(0, 40) : [],
    price: typeof item.price === 'number' ? item.price : null,
    currency: item.currency_id || '',
    category_id: item.category_id || '',
    sold_quantity: typeof item.sold_quantity === 'number' ? item.sold_quantity : null,
    available_quantity: typeof item.available_quantity === 'number' ? item.available_quantity : null,
    listing_type: item.listing_type_id || '',
    video_id: item.video_id ? String(item.video_id) : null,
    pictures_count: Array.isArray(item.pictures) ? item.pictures.length : null,
    health: typeof item.health === 'number' ? item.health : null,
    thumbnail: String(item.secure_thumbnail || item.thumbnail || '').replace(/^http:\/\//i, 'https://'),
    picture_url: String((Array.isArray(item.pictures) && (item.pictures[0]?.secure_url || item.pictures[0]?.url)) || ''),
    // 29/10: todas las fotos (hasta 10, https) para sumarlas a Shopify; antes solo se guardaba la primera.
    picture_urls: (Array.isArray(item.pictures) ? item.pictures : []).map((picture) => String(picture?.secure_url || picture?.url || '').replace(/^http:\/\//i, 'https://')).filter(Boolean).slice(0, 10),
    item_created_at: item.date_created || null,
    item_updated_at: item.last_updated || null,
    attributes: plainAttributes(item.attributes),
    // Sin SKU en la publicación: si todas sus variaciones comparten uno solo, es ese; si hay varios, quedan en variation_skus.
    sku: skuOfItem(item) || (new Set(variationSkus(item).map((entry) => entry.sku)).size === 1 ? variationSkus(item)[0].sku : ''),
    variation_skus: variationSkus(item),
    variations_count: Array.isArray(item.variations) ? item.variations.length : 0,
    // 02/12 (Full): logistic_type 'fulfillment' = Full; inventory_id para leer el stock en los depósitos de ML.
    // OJO: necesita la migración 20261202_ml_items_full.sql aplicada ANTES de publicar (si no, falla el guardado).
    logistic_type: item.shipping?.logistic_type || null,
    inventory_id: item.inventory_id || null,
    // 04/12 (Preguntas: no prometer envío gratis a otra zona): lo que la publicación dice del envío. Necesita la
    // migración 20261204_ml_items_shipping.sql; sin ella upsertItemRows lo saca y guarda igual el resto.
    shipping: shippingOf(item),
    synced_at: new Date().toISOString(),
  };
  if (description !== undefined) row.description = String(description || '').slice(0, 20000);
  return row;
}

// Solo preguntas respondidas, sin quién preguntó.
export function questionRow(question, sellerId) {
  const answer = question?.answer?.text;
  if (!question?.id || !question?.text || !answer) return null;
  return {
    id: String(question.id),
    seller_id: String(sellerId),
    item_id: String(question.item_id || ''),
    question: String(question.text).slice(0, 4000),
    answer: String(answer).slice(0, 4000),
    asked_at: question.date_created || null,
    answered_at: question.answer?.date_created || null,
    synced_at: new Date().toISOString(),
  };
}

export function db(environment, http) {
  const base = `${environment.SUPABASE_URL}/rest/v1`;
  return {
    async select(path) {
      const response = await http(`${base}/${path}`, { headers: serviceHeaders(environment) });
      if (!response.ok) throw new Error(await errorText(response));
      return response.json();
    },
    async count(path) {
      const response = await http(`${base}/${path}`, { method: 'HEAD', headers: serviceHeaders(environment, { Prefer: 'count=exact' }) });
      if (!response.ok) throw new Error(await errorText(response));
      return Number(String(response.headers?.get?.('content-range') || '').split('/')[1]) || 0;
    },
    async upsert(table, rows) {
      if (!rows.length) return;
      const response = await http(`${base}/${table}`, {
        method: 'POST',
        headers: serviceHeaders(environment, { 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=minimal' }),
        body: JSON.stringify(rows),
      });
      if (!response.ok) throw new Error(await errorText(response));
    },
    // Cambia columnas de filas existentes (PATCH con filtro de PostgREST, p. ej. 'id=eq.MLA1').
    async update(table, filter, values) {
      const response = await http(`${base}/${table}?${filter}`, {
        method: 'PATCH',
        headers: serviceHeaders(environment, { 'Content-Type': 'application/json', Prefer: 'return=minimal' }),
        body: JSON.stringify(values),
      });
      if (!response.ok) throw new Error(await errorText(response));
    },
    // Inserta sin mezclar: si ya existe (clave única) devuelve { conflict: true } en vez de pisarlo (reservas atómicas, 4/11).
    async insert(table, rows) {
      const response = await http(`${base}/${table}`, {
        method: 'POST',
        headers: serviceHeaders(environment, { 'Content-Type': 'application/json', Prefer: 'return=minimal' }),
        body: JSON.stringify(rows),
      });
      if (response.status === 409) return { conflict: true };
      if (!response.ok) throw new Error(await errorText(response));
      return { conflict: false };
    },
    async remove(table, filter) {
      const response = await http(`${base}/${table}?${filter}`, { method: 'DELETE', headers: serviceHeaders(environment, { Prefer: 'return=minimal' }) });
      if (!response.ok) throw new Error(await errorText(response));
    },
    async patch(table, filter, values) {
      const response = await http(`${base}/${table}?${filter}`, {
        method: 'PATCH',
        headers: serviceHeaders(environment, { 'Content-Type': 'application/json', Prefer: 'return=minimal' }),
        body: JSON.stringify(values),
      });
      if (!response.ok) throw new Error(await errorText(response));
    },
  };
}

async function tokenRequest(fields, environment, http) {
  const response = await http(`${API}/oauth/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: new URLSearchParams({ client_id: environment.ML_CLIENT_ID, client_secret: environment.ML_CLIENT_SECRET, ...fields }).toString(),
  });
  if (!response.ok) throw new Error(`Mercado Libre no aceptó la conexión: ${await errorText(response)}`);
  return response.json();
}

const expiry = (seconds) => new Date(Date.now() + (Number(seconds) || 21600) * 1000 - 5 * 60 * 1000).toISOString();

// Devuelve un token vigente; si venció, lo renueva (Mercado Libre da un refresh token nuevo cada vez).
export async function freshToken(account, environment, http, store) {
  if (account.access_token && account.expires_at && new Date(account.expires_at) > new Date()) return account.access_token;
  const token = await tokenRequest({ grant_type: 'refresh_token', refresh_token: account.refresh_token }, environment, http);
  await store.patch('ml_accounts', `seller_id=eq.${encodeURIComponent(account.seller_id)}`, {
    access_token: token.access_token, refresh_token: token.refresh_token || account.refresh_token, expires_at: expiry(token.expires_in), updated_at: new Date().toISOString(),
  });
  // 27/11: se anota qué permisos trae el token (read, write, offline_access…) para saber si el CRM podría escribir en ML.
  if (token.scope) await saveScope(store, account, token.scope).catch(() => {});
  return token.access_token;
}

// 6/12: «write» solo dice que la app puede escribir en algo. Lo que importa es cada área: responder preguntas
// (urn:ml:…:comunication) y editar publicaciones (urn:ml:…:publish-sync), cada una en /read-only o /read-write.
export function scopeInfo(scope = '') {
  const list = String(scope).split(/[\s,]+/).filter(Boolean);
  const { answer, publish } = scopeAbilities(list);
  return { scopes: list, write: list.includes('write'), answer, publish };
}
async function saveScope(store, account, scope, extra = {}) {
  const at = new Date().toISOString();
  await store.upsert('crm_system_status', [{ key: `ml-scope:${account.seller_id}`, ok: scopeInfo(scope).write, last_run_at: at, detail: { nickname: account.nickname, ...scopeInfo(scope), ...extra, at } }]);
}

// Prueba del permiso de escritura (27/11). SOLO LEE: refresca el token para ver sus permisos y pide los datos de la app.
export async function probeWrite(accounts, environment, http, store) {
  const out = [];
  for (const account of accounts) {
    const label = account.nickname || String(account.seller_id);
    try {
      const token = await tokenRequest({ grant_type: 'refresh_token', refresh_token: account.refresh_token }, environment, http);
      await store.patch('ml_accounts', `seller_id=eq.${encodeURIComponent(account.seller_id)}`, {
        access_token: token.access_token, refresh_token: token.refresh_token || account.refresh_token, expires_at: expiry(token.expires_in), updated_at: new Date().toISOString(),
      });
      let app = null;
      try { app = await mlGet(`/applications/${encodeURIComponent(environment.ML_CLIENT_ID)}`, token.access_token, http); } catch (error) { app = { error: String(error?.message || error).slice(0, 160) }; }
      const info = scopeInfo(token.scope);
      const appScopes = Array.isArray(app?.scopes) ? app.scopes : null;
      await saveScope(store, account, token.scope || '', { appScopes, appError: app?.error || null });
      const yes = (value) => (value === true ? 'sí' : value === false ? 'NO (solo lectura)' : 'sin dato');
      out.push({ name: label, ok: info.write && info.answer !== false && info.publish !== false, status: 200, detail: `Responder preguntas: ${yes(info.answer)} · Editar publicaciones: ${yes(info.publish)}` });
    } catch (error) {
      out.push({ name: label, ok: false, status: 0, detail: String(error?.message || error).slice(0, 160) });
    }
  }
  return out;
}

async function mlGet(path, token, http, extraHeaders = {}) {
  // 23/10: una respuesta colgada de ML no puede comerse los 60 s de la función.
  const response = await http(`${API}${path}`, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json', ...extraHeaders }, signal: AbortSignal.timeout(12000) });
  if (!response.ok) throw new Error(`Mercado Libre (${path.split('?')[0]}): ${await errorText(response)}`);
  return response.json();
}

// Descripción de una publicación (27/11: Felipe vio «Sin descripción» en publicaciones que la tienen). Antes, si el pedido
// fallaba se guardaba '' y la publicación quedaba «sin descripción» para siempre. Ahora: texto plano o, si viene vacío, el
// HTML sin etiquetas; si sigue vacío y es de catálogo, la descripción del producto de catálogo. Si el pedido FALLA devuelve
// undefined (no se toca lo guardado); '' solo cuando ML dice de verdad que no tiene descripción.
const stripHtml = (html = '') => String(html || '').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/[ \t]+/g, ' ').trim();
export async function fetchDescription(item, token, http) {
  let text = '';
  try {
    const body = await mlGet(`/items/${item.id}/description`, token, http);
    text = String(body?.plain_text || '').trim() || stripHtml(body?.text);
  } catch (error) {
    if (!/not.?found|404/i.test(String(error?.message || ''))) return undefined;
  }
  if (!text && item.catalog_product_id) {
    try {
      const product = await mlGet(`/products/${item.catalog_product_id}`, token, http);
      text = String(product?.short_description?.content || '').trim();
    } catch { return text || undefined; }
  }
  return text;
}

// Separa filas con y sin `description` (la base pide las mismas columnas en cada tanda).
/** Envío de la publicación (sin datos del comprador): modo, gratis (en alguna zona/condición), logística, retiro, etiquetas. */
export function shippingOf(item = {}) {
  const shipping = item?.shipping;
  if (!shipping || typeof shipping !== 'object') return null;
  return {
    mode: shipping.mode ? String(shipping.mode) : null,
    free_shipping: typeof shipping.free_shipping === 'boolean' ? shipping.free_shipping : null,
    logistic_type: shipping.logistic_type ? String(shipping.logistic_type) : null,
    local_pick_up: typeof shipping.local_pick_up === 'boolean' ? shipping.local_pick_up : null,
    tags: Array.isArray(shipping.tags) ? shipping.tags.map(String).slice(0, 20) : [],
  };
}

const missingShippingColumn = (error) => /shipping/i.test(String(error?.message || error || '')) && /column|PGRST204|42703|schema cache/i.test(String(error?.message || error || ''));

/** Guarda publicaciones; si la columna shipping todavía no existe (migración sin aplicar), las guarda sin ella. */
export async function upsertItemsSafe(store, rows) {
  if (!rows.length) return;
  try {
    await store.upsert('ml_items', rows);
  } catch (error) {
    if (!missingShippingColumn(error)) throw error;
    await store.upsert('ml_items', rows.map(({ shipping: _shipping, ...row }) => row));
  }
}

export async function upsertItemRows(store, rows) {
  await upsertItemsSafe(store, rows.filter((row) => 'description' in row));
  await upsertItemsSafe(store, rows.filter((row) => !('description' in row)));
}

// 10/11: Mercado Libre empezó a negar /items?ids=… (varias a la vez) a algunas cuentas con
// "Resource deprecated - client no longer allowed to consume this resource". Si pasa, se pide de a una
// (/items/{id}), de a 5 en paralelo, y se devuelve la misma forma [{ code, body }].
export async function getItems(ids, token, http) {
  try {
    return await mlGet(`/items?ids=${ids.join(',')}&${ITEM_QUERY}`, token, http);
  } catch (error) {
    if (!/deprecated|no longer allowed/i.test(String(error?.message || error))) throw error;
  }
  const out = [];
  for (let index = 0; index < ids.length; index += 5) {
    const group = ids.slice(index, index + 5);
    const answers = await Promise.all(group.map((id) => mlGet(`/items/${encodeURIComponent(id)}?${ITEM_QUERY}`, token, http).then((body) => ({ code: 200, body }), () => ({ code: 404 }))));
    out.push(...answers);
  }
  return out;
}

// Modo "scan" de Mercado Libre: la búsqueda común no pasa de 1000 publicaciones (límite de offset);
// con scan cada página devuelve un scroll_id para pedir la siguiente, sin tope.
async function syncItems(account, token, offset, scrollId, http, store) {
  const scroll = scrollId ? `&scroll_id=${encodeURIComponent(scrollId)}` : '';
  const search = await mlGet(`/users/${account.seller_id}/items/search?search_type=scan&limit=${ITEMS_PAGE}${scroll}`, token, http);
  const ids = search.results || [];
  const total = Number(search.paging?.total) || 0;
  const rows = [];
  for (let index = 0; index < ids.length; index += 20) {
    const chunk = ids.slice(index, index + 20);
    const details = await getItems(chunk, token, http);
    for (const entry of details || []) {
      if (entry?.code !== 200 || !entry.body) continue;
      rows.push(itemRow(entry.body, account.seller_id, await fetchDescription(entry.body, token, http)));
    }
  }
  await upsertItemRows(store, rows);
  const next = offset + ids.length;
  return { saved: rows.length, total, next, scrollId: search.scroll_id || '', done: !ids.length || !search.scroll_id || next >= total };
}

// Preguntas de toda la cuenta, de la más nueva a la más vieja. Mercado Libre corta en la posición 1000:
// si la cuenta tiene más, sigue de a una publicación (byItem), que tiene su propio tope de 1000.
async function syncQuestions(account, token, offset, http, store) {
  let next = offset;
  let total = 0;
  let saved = 0;
  for (let page = 0; page < QUESTIONS_PER_CALL; page += 1) {
    const body = await mlGet(`/questions/search?seller_id=${account.seller_id}&status=ANSWERED&sort_fields=date_created&sort_types=DESC&limit=${QUESTIONS_PAGE}&offset=${next}&api_version=4`, token, http);
    const questions = body.questions || [];
    total = Number(body.total) || 0;
    const rows = questions.map((question) => questionRow(question, account.seller_id)).filter(Boolean);
    await store.upsert('ml_questions', rows);
    saved += rows.length;
    next += questions.length;
    if (!questions.length || next >= total) return { saved, total, next, done: true };
    if (next + QUESTIONS_PAGE > ML_MAX_OFFSET) return { saved, total, next: 0, byItem: true, done: false };
  }
  return { saved, total, next, done: false };
}

async function syncQuestionsByItem(account, token, offset, http, store) {
  const seller = `seller_id=eq.${encodeURIComponent(account.seller_id)}`;
  const total = await store.count(`ml_items?select=id&${seller}`);
  const items = await store.select(`ml_items?select=id&${seller}&order=id&offset=${offset}&limit=${ITEMS_PER_QUESTIONS_CALL}`);
  let saved = 0;
  for (const { id } of items) {
    for (let start = 0; start + QUESTIONS_PAGE <= ML_MAX_OFFSET; start += QUESTIONS_PAGE) {
      const body = await mlGet(`/questions/search?item=${encodeURIComponent(id)}&status=ANSWERED&limit=${QUESTIONS_PAGE}&offset=${start}&api_version=4`, token, http);
      const questions = body.questions || [];
      const rows = questions.map((question) => questionRow(question, account.seller_id)).filter(Boolean);
      await store.upsert('ml_questions', rows);
      saved += rows.length;
      if (questions.length < QUESTIONS_PAGE || start + questions.length >= (Number(body.total) || 0)) break;
    }
  }
  const next = offset + items.length;
  return { saved, total, next, byItem: true, done: items.length < ITEMS_PER_QUESTIONS_CALL || next >= total };
}

// Resumen de la cuenta (21/10), como el "Resumen" de Mercado Libre: ventas, visitas y conversión de los
// últimos 30 días, preguntas sin responder, reputación y lo más vendido. Solo totales: no se guarda nada
// de los compradores. Cada parte que falle queda anotada en `errors` y el resto se guarda igual.
const AR_OFFSET = 3 * 3600 * 1000;
const arDay = (iso) => new Date(Date.parse(iso) - AR_OFFSET).toISOString().slice(0, 10);
const mlDate = (time) => new Date(time).toISOString().replace('Z', '-00:00');

export function summarizeOrders(orders = []) {
  const sales = { orders: 0, units: 0, amount: 0, cancelled: 0, currency: '' };
  const daily = {};
  const top = {};
  for (const order of orders) {
    if (order?.status === 'cancelled') { sales.cancelled += 1; continue; }
    if (order?.status !== 'paid') continue;
    const amount = Number(order.total_amount) || 0;
    const day = arDay(order.date_created);
    sales.orders += 1;
    sales.amount += amount;
    sales.currency ||= order.currency_id || '';
    daily[day] ||= { orders: 0, amount: 0, units: 0 };
    daily[day].orders += 1;
    daily[day].amount += amount;
    for (const line of order.order_items || []) {
      const quantity = Number(line.quantity) || 0;
      const id = String(line.item?.id || '');
      sales.units += quantity;
      daily[day].units += quantity;
      if (!id) continue;
      top[id] ||= { id, title: String(line.item?.title || ''), units: 0, amount: 0 };
      top[id].units += quantity;
      top[id].amount += quantity * (Number(line.unit_price) || 0);
    }
  }
  const topItems = Object.values(top).sort((a, b) => b.amount - a.amount || b.units - a.units).slice(0, 10);
  return { sales, daily, topItems };
}

export async function accountMetrics(account, token, http, { now = Date.now, deadline = Infinity } = {}) {
  // 60 días: los últimos 30 y los 30 anteriores, para comparar (y elegir 7, 14 o 30 días en el tablero).
  const to = now();
  const from = to - 60 * 86400000;
  const half = to - 30 * 86400000;
  const errors = [];
  let ordersBlocked = false;
  const part = async (label, run) => {
    try { return await run(); } catch (error) {
      const text = String(error?.message || error);
      if (label === 'ventas' && /UNAUTHORIZED|forbidden|403/i.test(text)) ordersBlocked = true;
      errors.push(`${label}: ${text.slice(0, 160)}`);
      return null;
    }
  };
  const orders = await part('ventas', async () => {
    const rows = [];
    for (let offset = 0; offset < 8000 && now() < deadline; offset += 50) {
      const body = await mlGet(`/orders/search?seller=${account.seller_id}&order.date_created.from=${encodeURIComponent(mlDate(from))}&order.date_created.to=${encodeURIComponent(mlDate(to))}&sort=date_desc&limit=50&offset=${offset}`, token, http);
      rows.push(...(body.results || []));
      if (!(body.results || []).length || offset + 50 >= (Number(body.paging?.total) || 0)) return rows;
    }
    errors.push('ventas: no llegó a traer todas (quedaron afuera las más viejas del período)');
    return rows;
  });
  const visits = await part('visitas', () => mlGet(`/users/${account.seller_id}/items_visits/time_window?last=60&unit=day`, token, http));
  const pending = await part('preguntas', () => mlGet(`/questions/search?seller_id=${account.seller_id}&status=UNANSWERED&api_version=4&limit=1`, token, http));
  const user = await part('reputación', () => mlGet(`/users/${account.seller_id}`, token, http));
  const inLast = (order) => Date.parse(order.date_created) >= half;
  const all = summarizeOrders(orders || []);
  const last = summarizeOrders((orders || []).filter(inLast));
  const previous = summarizeOrders((orders || []).filter((order) => !inLast(order)));
  const visitsByDay = {};
  for (const entry of visits?.results || []) if (entry?.date) visitsByDay[arDay(entry.date)] = Number(entry.total) || 0;
  const days = [];
  for (let time = from + 86400000; time <= to + 1; time += 86400000) {
    const day = arDay(new Date(time).toISOString());
    days.push({ day, orders: all.daily[day]?.orders || 0, amount: all.daily[day]?.amount || 0, units: all.daily[day]?.units || 0, visits: visits ? visitsByDay[day] ?? 0 : null });
  }
  const recent = days.slice(-30);
  const totalVisits = visits ? recent.reduce((sum, day) => sum + (day.visits || 0), 0) : null;
  const reputation = user?.seller_reputation || null;
  return {
    from: new Date(half).toISOString(),
    to: new Date(to).toISOString(),
    sales: orders ? last.sales : null,
    salesPrevious: orders ? previous.sales : null,
    ordersBlocked,
    visits: totalVisits,
    conversion: orders && totalVisits ? last.sales.orders / totalVisits : null,
    questionsPending: pending ? Number(pending.total) || 0 : null,
    reputation: reputation && {
      level: reputation.level_id || '',
      medal: reputation.power_seller_status || '',
      claims: reputation.metrics?.claims?.rate ?? null,
      delayed: reputation.metrics?.delayed_handling_time?.rate ?? null,
      cancellations: reputation.metrics?.cancellations?.rate ?? null,
      ratings: reputation.transactions?.ratings || null,
      completed: reputation.transactions?.completed ?? null,
    },
    days,
    topItems: orders ? last.topItems : [],
    // 23/10: ventas, comisión y envío por publicación (lib/ml-economics.mjs); saveMetrics lo guarda aparte.
    itemEconomics: orders ? itemEconomics(orders, { now: to }) : null,
    errors,
  };
}

// Visitas (7 y 30 días) y clips de las publicaciones activas (21/10). Los clips son los videos cortos
// verticales de Mercado Libre (los videos de YouTube ya no se usan). Si Mercado Libre no deja leer algo,
// queda vacío (null), nunca "0": así no se marca "sin clip" a una publicación que quizás lo tiene.

export function clipsCount(body) {
  if (Array.isArray(body)) return body.length;
  for (const key of ['clips', 'results', 'data', 'items']) if (Array.isArray(body?.[key])) return body[key].length;
  if (typeof body?.total === 'number') return body.total;
  if (typeof body?.paging?.total === 'number') return body.paging.total;
  return null;
}

// Respuesta de /items/{id}/visits/time_window: total de 30 días y la suma de los últimos 7.
export function windowVisits(body) {
  const days = Array.isArray(body?.results) ? body.results : [];
  const month = Number.isFinite(Number(body?.total_visits)) ? Number(body.total_visits) : days.reduce((sum, day) => sum + (Number(day.total) || 0), 0);
  const week = days.slice(-7).reduce((sum, day) => sum + (Number(day.total) || 0), 0);
  return [days.length ? week : undefined, month];
}

// 21/10: Mercado Libre solo deja pedir visitas por fecha de a UNA publicación ("maximum amount of items to
// query is 1") y frena si se pide rápido ("Too many requests"): se piden de a una, con pausa, reintento ante
// el freno y tiempo límite (lo que no llega queda para la próxima pasada). Los clips no se piden más: la
// API de clips responde UNAUTHORIZED para nuestra app en Argentina.
export async function itemExtras(account, token, ids, http, store, { now = Date.now, pause = 350, deadline = Date.now() + 40000, wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms)) } = {}) {
  const rows = [];
  const problems = new Map();
  const note = (text) => problems.set(text, (problems.get(text) || 0) + 1);
  for (const id of ids) {
    if (Date.now() > deadline) break;
    let visits = [undefined, undefined];
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try { visits = windowVisits(await mlGet(`/items/${id}/visits/time_window?last=30&unit=day`, token, http)); break; } catch (error) {
        const message = String(error?.message || error);
        if (/too many requests/i.test(message) && attempt < 2) { await wait(2000 * (attempt + 1)); continue; }
        note(/too many requests/i.test(message) ? 'Mercado Libre frenó por muchos pedidos seguidos' : `visitas: ${message.replace(/\(\/items\/[^)]+\)/, '').slice(0, 100)}`);
        break;
      }
    }
    rows.push({ id, seller_id: String(account.seller_id), visits_7d: visits[0] ?? null, visits_30d: visits[1] ?? null, extras_checked_at: new Date(now()).toISOString() });
    if (pause) await wait(pause);
  }
  if (rows.length) await store.upsert('ml_items', rows);
  const errors = [...problems].map(([text, count]) => `${text} (${count} publicación${count === 1 ? '' : 'es'})`);
  return { saved: rows.length, errors };
}

export async function saveMetrics(account, token, http, store, options) {
  const { itemEconomics: economics, ...data } = await accountMetrics(account, token, http, options);
  await store.upsert('ml_account_metrics', [{ seller_id: String(account.seller_id), taken_on: arDay(new Date().toISOString()), data, taken_at: new Date().toISOString() }]);
  // Ganancia y reposición (23/10): lo vendido en 30 días por publicación y una muestra del envío.
  if (economics) {
    const seller = encodeURIComponent(account.seller_id);
    try {
      await store.patch('ml_item_economics', `seller_id=eq.${seller}`, { units_30d: 0, revenue_30d: 0, fees_30d: 0, updated_at: new Date().toISOString() });
      const rows = economicsRows(economics, account.seller_id);
      await store.upsert('ml_item_economics', rows);
      const existing = new Map((await store.select(`ml_item_economics?select=id,shipping_checked_at&seller_id=eq.${seller}`)).map((row) => [row.id, row.shipping_checked_at]));
      const shipping = await sampleShipping(account, rows, { get: (path, key) => mlGet(path, key, http), token, store, existing, deadline: Math.min(options?.deadline ?? Infinity, Date.now() + 15000) });
      data.errors.push(...shipping.errors);
    } catch (error) {
      data.errors.push(`ganancia: ${String(error?.message || error).slice(0, 120)}`);
    }
  }
  return data;
}

// Actualización diaria automática (cron, 21/10). Con tiempo acotado: trae las preguntas nuevas, refresca
// estado, video, fotos y calidad de todas las publicaciones y trae completas las nuevas. Lo que no llegue
// a hacer hoy lo hace mañana; la actualización completa sigue siendo el botón "Actualizar".
export async function dailyMercadoLibreRefresh(environment = process.env, http = fetch, { budgetMs = 45000, now = Date.now, only = null } = {}) {
  const deadline = now() + budgetMs;
  const store = db(environment, http);
  const accounts = (await store.select('ml_accounts?select=*&order=nickname')).filter((account) => !only || only.includes(String(account.seller_id)));
  const results = [];
  for (const account of accounts) {
    const result = { nickname: account.nickname, refreshed: 0, newItems: 0, newQuestions: 0, complete: false };
    try {
      if (now() > deadline) throw new Error('sin tiempo hoy');
      const token = await freshToken(account, environment, http, store);
      const seller = `seller_id=eq.${encodeURIComponent(account.seller_id)}`;
      // Preguntas nuevas primero: de la más nueva hacia atrás, hasta encontrar una ya guardada.
      for (let offset = 0; offset < 200 && now() < deadline; offset += QUESTIONS_PAGE) {
        const body = await mlGet(`/questions/search?seller_id=${account.seller_id}&status=ANSWERED&sort_fields=date_created&sort_types=DESC&limit=${QUESTIONS_PAGE}&offset=${offset}&api_version=4`, token, http);
        const rows = (body.questions || []).map((question) => questionRow(question, account.seller_id)).filter(Boolean);
        if (!rows.length) break;
        const saved = new Set((await store.select(`ml_questions?select=id&id=in.(${rows.map((row) => row.id).join(',')})`)).map((row) => row.id));
        const fresh = rows.filter((row) => !saved.has(row.id));
        await store.upsert('ml_questions', fresh);
        result.newQuestions += fresh.length;
        if (fresh.length < rows.length) break;
      }
      // 04/12: las preguntas SIN responder (pantalla Mercado Libre → Preguntas y campanita). Sin la tabla, sigue igual.
      if (now() < deadline) {
        try {
          const pending = await syncPendingQuestions(account, token, { http, store });
          result.pendingQuestions = pending.pending;
        } catch (error) {
          if (!isMissingTable(error)) result.pendingError = String(error?.message || error).slice(0, 160);
        }
      }
      const known = new Set();
      for (let from = 0; ; from += 1000) {
        const page = await store.select(`ml_items?select=id&${seller}&order=id&offset=${from}&limit=1000`);
        page.forEach((row) => known.add(row.id));
        if (page.length < 1000) break;
      }
      let scrollId = '';
      let finished = false;
      while (now() < deadline) {
        const search = await mlGet(`/users/${account.seller_id}/items/search?search_type=scan&limit=100${scrollId ? `&scroll_id=${encodeURIComponent(scrollId)}` : ''}`, token, http);
        const ids = search.results || [];
        if (!ids.length) { finished = true; break; }
        for (let index = 0; index < ids.length && now() < deadline; index += 20) {
          const details = await getItems(ids.slice(index, index + 20), token, http);
          // Separadas: la base pide que todas las filas de una tanda tengan las mismas columnas.
          const refreshed = [];
          const added = [];
          for (const entry of details || []) {
            if (entry?.code !== 200 || !entry.body) continue;
            if (known.has(String(entry.body.id))) refreshed.push(itemRow(entry.body, account.seller_id));
            else {
              added.push(itemRow(entry.body, account.seller_id, await fetchDescription(entry.body, token, http)));
            }
          }
          await upsertItemsSafe(store, refreshed);
          await upsertItemRows(store, added);
          result.refreshed += refreshed.length;
          result.newItems += added.length;
        }
        scrollId = search.scroll_id || '';
        if (!scrollId) { finished = true; break; }
      }
      result.complete = finished;
      await store.patch('ml_accounts', seller, { last_refresh_at: new Date().toISOString() });
    } catch (error) {
      result.error = String(error?.message || error).slice(0, 200);
    }
    results.push(result);
  }
  return results;
}

// Llamada del cron de Vercel (GET con CRON_SECRET), a través de api/admin-users.js.
export async function mercadoLibreCron(request, environment = process.env, http = fetch, index = null) {
  const secret = environment.CRON_SECRET;
  if (!secret || !safeEqual(request.headers?.authorization || '', `Bearer ${secret}`)) return { status: 401, body: { error: 'No autorizado.' } };
  if (!environment.ML_CLIENT_ID || !environment.ML_CLIENT_SECRET) return { status: 200, body: { ok: true, skipped: 'sin claves de Mercado Libre' } };
  const started = Date.now();
  const store = db(environment, http);
  const metrics = [];
  const all = await store.select('ml_accounts?select=*&order=nickname');
  const mine = index === null ? all : all.slice(index, index + 1);
  for (const account of mine) {
    try {
      const token = await freshToken(account, environment, http, store);
      // 27/10: las ventas/comisiones/envíos de cada cuenta van en su propio cron (mercadoLibreSalesCron): las 3 juntas
      // no entraban en el minuto de Vercel y el resumen quedaba "sin tiempo hoy".
      metrics.push({ nickname: account.nickname, ok: true, errors: [] });
      // Visitas y clips de a tandas: cada día las que hace más tiempo que no se revisan.
      const stale = (await store.select(`ml_items?select=id&seller_id=eq.${encodeURIComponent(account.seller_id)}&status=eq.active&order=extras_checked_at.asc.nullsfirst&limit=60`)).map((row) => row.id);
      // 23/10: margen de ~12 s antes del corte de 60 s de Vercel (hubo 8 cortes el 21 y 22/10).
      if (Date.now() - started < 30000) await itemExtras(account, token, stale, http, store, { deadline: started + 36000 });
      // Calidad y experiencia de compra: cada día unas 15 de las que más venden y hace más de 7 días que no se miran.
      if (Date.now() - started < 34000) {
        const recent = new Set((await store.select(`ml_item_health?select=id&seller_id=eq.${encodeURIComponent(account.seller_id)}&checked_at=gte.${new Date(Date.now() - 7 * 86400000).toISOString()}`).catch(() => [])).map((row) => row.id));
        const top = (await store.select(`ml_items?select=id&seller_id=eq.${encodeURIComponent(account.seller_id)}&status=eq.active&order=sold_quantity.desc.nullslast&limit=300`)).map((row) => row.id).filter((id) => !recent.has(id)).slice(0, 15);
        await itemHealth(account, token, top, { get: (path, key) => mlGet(path, key, http), store, deadline: started + 40000 }).catch(() => null);
      }
    } catch (error) {
      metrics.push({ nickname: account.nickname, ok: false, errors: [String(error?.message || error).slice(0, 200)] });
    }
  }
  // La competencia y las tendencias van aparte (mercadoLibreMarketCron), con su propio minuto.
  const accounts = await dailyMercadoLibreRefresh(environment, http, { budgetMs: Math.max(5000, 46000 - (Date.now() - started)), only: index === null ? null : mine.map((account) => String(account.seller_id)) });
  return { status: 200, body: { ok: accounts.every((account) => !account.error), metrics, accounts } };
}

// 29/10: la actualización diaria va UNA cuenta por cron (index 0, 1, 2 en orden de apodo). Con las 3 juntas la primera
// gastaba todo el minuto y POLIPLAST quedaba 9 días seguidos en "sin tiempo hoy".
export function mercadoLibreAccountCron(index) {
  return (request, environment = process.env, http = fetch) => mercadoLibreCron(request, environment, http, index);
}

// 21/11 (Felipe: «que a la mañana sepamos a cuáles les falta clip»): de madrugada, varias pasadas (?cron=mercadolibre-clips-N)
// revisan la calidad (que trae el clip, ver hasClip en lib/ml-health.mjs) de las publicaciones activas SIN clip o sin dato que no se
// miraron en las últimas 20 h, de todas las cuentas: son las que pueden cambiar. Las que ya tienen clip se revisan en la vuelta semanal.
export async function mercadoLibreClipsCron(request, environment = process.env, http = fetch, { now = Date.now } = {}) {
  const secret = environment.CRON_SECRET;
  if (!secret || !safeEqual(request.headers?.authorization || '', `Bearer ${secret}`)) return { status: 401, body: { error: 'No autorizado.' } };
  if (!environment.ML_CLIENT_ID || !environment.ML_CLIENT_SECRET) return { status: 200, body: { ok: true, skipped: 'sin claves de Mercado Libre' } };
  const started = now();
  const store = db(environment, http);
  const since = new Date(started - 20 * 3600000).toISOString();
  const recent = new Set((await readEvery(store, `ml_item_health?select=id&checked_at=gte.${since}&order=id`)).map((row) => row.id));
  const pending = (await readEvery(store, 'ml_items?select=id,seller_id,clips_count&status=eq.active&or=(clips_count.is.null,clips_count.eq.0)&order=sold_quantity.desc.nullslast,id'))
    .filter((row) => !recent.has(row.id));
  const accounts = await store.select('ml_accounts?select=*&order=nickname');
  let checked = 0;
  const errors = [];
  for (const account of accounts) {
    const ids = pending.filter((row) => String(row.seller_id) === String(account.seller_id)).map((row) => row.id);
    if (!ids.length || now() - started > 38000) continue;
    try {
      const token = await freshToken(account, environment, http, store);
      const result = await itemHealth(account, token, ids, { get: (path, key) => mlGet(path, key, http), store, deadline: started + 42000, pause: 150 });
      checked += result.saved;
      errors.push(...(result.errors || []).map((problem) => `${account.nickname}: ${problem}`));
    } catch (error) { errors.push(`${account.nickname}: ${String(error?.message || error).slice(0, 160)}`); }
  }
  // Con el tiempo que sobra: vuelve a leer la descripción de las activas que figuran sin descripción (o sin dato).
  const described = now() - started < 40000 ? await recheckDescriptions(store, accounts, environment, http, { deadline: started + 50000, now }).catch((error) => { errors.push(String(error?.message || error).slice(0, 160)); return 0; }) : 0;
  return { status: 200, body: { ok: true, checked, described, left: Math.max(0, pending.length - checked), errors: errors.slice(0, 5) } };
}

export async function recheckDescriptions(store, accounts, environment, http, { deadline, now = Date.now, limit = 60 } = {}) {
  const rows = await store.select(`ml_items?select=id,seller_id&status=eq.active&or=(description.is.null,description.eq.)&order=sold_quantity.desc.nullslast,id&limit=${limit}`);
  let fixed = 0;
  for (const account of accounts) {
    const ids = rows.filter((row) => String(row.seller_id) === String(account.seller_id)).map((row) => row.id);
    if (!ids.length) continue;
    const token = await freshToken(account, environment, http, store);
    for (const id of ids) {
      if (now() > deadline) return fixed;
      const item = await mlGet(`/items/${id}`, token, http).catch(() => ({ id }));
      const text = await fetchDescription({ id, catalog_product_id: item?.catalog_product_id }, token, http);
      if (text === undefined) continue;
      await store.update('ml_items', `id=eq.${encodeURIComponent(id)}`, { description: text.slice(0, 20000) });
      if (text) fixed += 1;
    }
  }
  return fixed;
}

async function readEvery(store, path) {
  const out = [];
  for (let page = 0; page < 10; page += 1) {
    const rows = await store.select(`${path}&limit=1000&offset=${page * 1000}`);
    out.push(...rows);
    if (rows.length < 1000) break;
  }
  return out;
}

// 27/10: resumen de ventas (órdenes de 60 días, comisiones, envíos) de UNA cuenta por cron: index 0, 1, 2 en orden de apodo.
export function mercadoLibreSalesCron(index) {
  return async (request, environment = process.env, http = fetch) => {
    const secret = environment.CRON_SECRET;
    if (!secret || !safeEqual(request.headers?.authorization || '', `Bearer ${secret}`)) return { status: 401, body: { error: 'No autorizado.' } };
    if (!environment.ML_CLIENT_ID || !environment.ML_CLIENT_SECRET) return { status: 200, body: { ok: true, skipped: 'sin claves de Mercado Libre' } };
    const started = Date.now();
    const store = db(environment, http);
    const account = (await store.select('ml_accounts?select=*&order=nickname'))[index];
    if (!account) return { status: 200, body: { ok: true, skipped: 'no hay esa cuenta' } };
    try {
      const token = await freshToken(account, environment, http, store);
      const data = await saveMetrics(account, token, http, store, { deadline: started + 44000 });
      // 6/12 (Felipe: «trae preguntas viejas»): cada 2 h (pg_cron ml-ventas-N) también se refrescan las preguntas sin
      // responder de la cuenta y se releen las viejas una por una, aunque nadie abra la pantalla ni lleguen avisos de ML.
      let questions = null;
      if (Date.now() - started < 46000) {
        try { questions = await syncPendingQuestions(account, token, { http, store, recheckMax: 10, deadline: started + 54000 }); } catch (error) { if (!isMissingTable(error)) questions = { error: String(error?.message || error).slice(0, 160) }; }
      }
      return { status: 200, body: { ok: !data.errors.length, metrics: [{ nickname: account.nickname, errors: data.errors }], questions } };
    } catch (error) {
      return { status: 200, body: { ok: false, metrics: [{ nickname: account.nickname, errors: [String(error?.message || error).slice(0, 200)] }] } };
    }
  };
}

// 23/10: segundo cron diario de Mercado Libre: competencia por catálogo y tendencias de búsqueda.
export async function mercadoLibreMarketCron(request, environment = process.env, http = fetch) {
  const secret = environment.CRON_SECRET;
  if (!secret || !safeEqual(request.headers?.authorization || '', `Bearer ${secret}`)) return { status: 401, body: { error: 'No autorizado.' } };
  if (!environment.ML_CLIENT_ID || !environment.ML_CLIENT_SECRET) return { status: 200, body: { ok: true, skipped: 'sin claves de Mercado Libre' } };
  const store = db(environment, http);
  const competition = await dailyCompetition(environment, http, store, { deadline: Date.now() + 46000 });
  return { status: 200, body: { ok: !competition.error, ...competition } };
}

// 24/10: tercer cron diario de Mercado Libre: inversión en Publicidad (Product Ads) de cada cuenta, para el TACoS en vivo. Solo lee.
export async function mercadoLibreAdsCron(request, environment = process.env, http = fetch) {
  const secret = environment.CRON_SECRET;
  if (!secret || !safeEqual(request.headers?.authorization || '', `Bearer ${secret}`)) return { status: 401, body: { error: 'No autorizado.' } };
  if (!environment.ML_CLIENT_ID || !environment.ML_CLIENT_SECRET) return { status: 200, body: { ok: true, skipped: 'sin claves de Mercado Libre' } };
  const store = db(environment, http);
  const accounts = await store.select('ml_accounts?select=*&order=nickname');
  const results = await refreshAds(accounts, { http, store, tokenFor: (account) => freshToken(account, environment, http, store), deadline: Date.now() + 45000 });
  return { status: 200, body: { ok: results.every((result) => result.ok), accounts: results } };
}

// Categorías donde más vendemos (para las tendencias).
async function ourCategories(store, max = 12) {
  const rows = await store.select('ml_items?select=category_id,sold_quantity&status=eq.active&limit=5000');
  const weight = new Map();
  for (const row of rows) if (row.category_id) weight.set(row.category_id, (weight.get(row.category_id) || 0) + 1 + Math.min(Number(row.sold_quantity) || 0, 200));
  return [...weight.entries()].sort((a, b) => b[1] - a[1]).slice(0, max).map(([id]) => id);
}


// Diagnóstico de la búsqueda (23/10): Mercado Libre le da 403 "forbidden" a /sites/MLA/search aunque vaya con el token
// de la cuenta. Esto prueba la misma búsqueda de varias formas (con y sin token, con otro User-Agent, por palabra,
// por vendedor propio y ajeno, por apodo, catálogo) y las 3 cuentas, y devuelve el estado de cada una para ver qué
// deja hacer a nuestra app. Solo lee.
const BROWSER_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';
async function probeMl({ accounts, environment, http, store, sellerId = '', itemId = '', ourItem = null }) {
  const results = [];
  const tokens = [];
  for (const account of accounts) {
    try { tokens.push({ account, token: await freshToken(account, environment, http, store) }); } catch (error) { results.push({ name: `Token de ${account.nickname || account.seller_id}`, status: 0, ok: false, detail: String(error?.message || error).slice(0, 160) }); }
  }
  const run = async (name, path, { token, headers = {} } = {}) => {
    try {
      const response = await http(`${API}${path}`, { headers: { Accept: 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers }, signal: AbortSignal.timeout(12000) });
      const text = await response.text();
      let count = null;
      let inner = '';
      let innerBad = false;
      try {
        const json = JSON.parse(text);
        count = Array.isArray(json?.results) ? json.results.length : null;
        // /items?ids=… responde 200 pero cada publicación trae su propio código (puede venir 403 adentro).
        if (Array.isArray(json) && json.some((entry) => entry?.code !== undefined)) { innerBad = json.some((entry) => entry?.code !== 200); inner = `cada publicación respondió: ${json.map((entry) => entry?.code ?? '?').join(', ')}`; }
        else if (json?.buy_box_winner) inner = `ganador: $ ${json.buy_box_winner.price ?? '?'} (vendedor ${json.buy_box_winner.seller_id ?? '?'})`;
        else if (json?.status && json?.price_to_win !== undefined) inner = `estado ${json.status}, precio para ganar ${json.price_to_win ?? '-'}`;
      } catch { /* no es JSON */ }
      results.push({ name, status: response.status, ok: response.ok && !innerBad, detail: response.ok ? (inner || (count != null ? `${count} resultados` : 'ok')) : text.replace(/\s+/g, ' ').slice(0, 160) });
      try { return response.ok ? JSON.parse(text) : null; } catch { return null; }
    } catch (error) {
      results.push({ name, status: 0, ok: false, detail: String(error?.message || error).slice(0, 160) });
      return null;
    }
  };
  const first = tokens[0];
  if (first) {
    const ownId = first.account.seller_id;
    await run('Búsqueda por palabra (con token)', '/sites/MLA/search?q=resina%20epoxi&limit=3', first);
    await run('Búsqueda por palabra (con token + User-Agent de navegador)', '/sites/MLA/search?q=resina%20epoxi&limit=3', { ...first, headers: { 'User-Agent': BROWSER_UA } });
    await run('Búsqueda por palabra (sin token)', '/sites/MLA/search?q=resina%20epoxi&limit=3');
    await run('Búsqueda de nuestro vendedor (seller_id propio)', `/sites/MLA/search?seller_id=${encodeURIComponent(ownId)}&limit=3`, first);
    if (sellerId) await run(`Búsqueda de otro vendedor (${sellerId})`, `/sites/MLA/search?seller_id=${encodeURIComponent(sellerId)}&limit=3`, first);
    await run('Búsqueda por apodo (nickname=barovo)', '/sites/MLA/search?nickname=barovo&limit=3', first);
    const catalog = await run('Catálogo de productos (products/search)', '/products/search?status=active&site_id=MLA&q=resina%20epoxi&limit=3', first);
    // Si el catálogo anda, se prueba la otra puerta: los vendedores que ofrecen un mismo producto de catálogo.
    // Si el catálogo anda, se prueba la otra puerta: los vendedores que ofrecen un mismo producto de catálogo
    // (hasta 3 productos: el primero puede no tener ganador, "No winners found").
    for (const product of (catalog?.results || []).slice(0, 3)) {
      const productId = product?.id;
      if (!productId) continue;
      await run(`Producto de catálogo (${productId})`, `/products/${encodeURIComponent(productId)}`, first);
      const offers = await run(`Publicaciones de ese producto (/products/${productId}/items)`, `/products/${encodeURIComponent(productId)}/items?limit=5`, first);
      const offer = offers?.results?.[0];
      const offerId = offer?.item_id || offer?.id;
      const offerSeller = offer?.seller_id || offer?.seller?.id;
      if (offerId) await run(`Publicación de otro vendedor (${offerId})`, `/items/${encodeURIComponent(offerId)}`, first);
      if (offerId) await run(`La misma de a varias (/items?ids=, como usa "Sumar")`, `/items?ids=${encodeURIComponent(offerId)}&attributes=id,price,seller_id`, first);
      if (offerSeller) await run(`Datos públicos de ese vendedor (${offerSeller})`, `/users/${encodeURIComponent(offerSeller)}`, first);
      if (offerId) break;
    }
    await run('Sugerir categoría (domain_discovery)', '/sites/MLA/domain_discovery/search?q=resina%20epoxi&limit=3', first);
    // 23/10: antes se leía nuestra publicación con la PRIMERA cuenta aunque fuera de otra (daba 403). Ahora se lee con
    // la cuenta dueña y, aparte, con otra cuenta nuestra: eso es exactamente "leer la publicación de otro vendedor".
    const tokenOf = (id) => tokens.find((entry) => String(entry.account.seller_id) === String(id));
    if (ourItem?.id) {
      const owner = tokenOf(ourItem.seller_id) || first;
      const other = tokens.find((entry) => entry !== owner);
      const label = (entry) => entry.account.nickname || entry.account.seller_id;
      await run(`Nuestra publicación ${ourItem.id} con su propia cuenta (${label(owner)})`, `/items/${encodeURIComponent(ourItem.id)}?attributes=id,catalog_product_id,catalog_listing,seller_id`, owner);
      if (other) {
        await run(`La misma leída con OTRA cuenta (${label(other)}) = como leer a un competidor`, `/items/${encodeURIComponent(ourItem.id)}?attributes=id,price,seller_id`, other);
        await run(`Lo mismo de a varias (/items?ids=, como usa "Sumar")`, `/items?ids=${encodeURIComponent(ourItem.id)}&attributes=id,price,seller_id`, other);
      }
    }
    // Competencia dentro del catálogo: una publicación nuestra de catálogo, su "precio para ganar" y quién gana.
    for (const entry of tokens) {
      const label = entry.account.nickname || entry.account.seller_id;
      const list = await run(`Publicaciones de catálogo de ${label}`, `/users/${encodeURIComponent(entry.account.seller_id)}/items/search?catalog_listing=true&status=active&limit=1`, entry);
      const catalogItem = list?.results?.[0];
      if (!catalogItem) continue;
      await run(`Precio para ganar de ${catalogItem} (price_to_win)`, `/items/${encodeURIComponent(catalogItem)}/price_to_win?siteId=MLA&version=v2`, entry);
      const detail = await run(`Producto de catálogo de ${catalogItem}`, `/items/${encodeURIComponent(catalogItem)}?attributes=id,catalog_product_id`, entry);
      if (detail?.catalog_product_id) {
        await run(`Ganador del producto ${detail.catalog_product_id}`, `/products/${encodeURIComponent(detail.catalog_product_id)}`, entry);
        await run(`Quién más vende el producto ${detail.catalog_product_id}`, `/products/${encodeURIComponent(detail.catalog_product_id)}/items?limit=10`, entry);
      }
      break;
    }
    await run('Por categoría (category=MLA3530)', '/sites/MLA/search?category=MLA3530&limit=3', first);
    if (sellerId) await run(`Datos públicos del vendedor ${sellerId}`, `/users/${encodeURIComponent(sellerId)}`, first);
    if (itemId) await run(`Una publicación ajena (${itemId})`, `/items/${encodeURIComponent(itemId)}`, first);
    for (const other of tokens.slice(1)) await run(`Búsqueda por palabra con la cuenta ${other.account.nickname || other.account.seller_id}`, '/sites/MLA/search?q=resina%20epoxi&limit=3', other);
  }
  console.error('ml-probe', JSON.stringify(results));
  return results;
}

// Una publicación nuestra por categoría (la que más vende) para buscar su competencia.
async function discoveryTargets(store, max = 6) {
  const rows = await store.select('ml_items?select=id,title,category_id,sold_quantity&status=eq.active&order=sold_quantity.desc&limit=400');
  const seen = new Set();
  const targets = [];
  for (const row of rows) {
    if (!row.category_id || seen.has(row.category_id)) continue;
    seen.add(row.category_id);
    targets.push({ id: row.id, title: row.title, category_id: row.category_id });
    if (targets.length >= max) break;
  }
  return targets;
}

async function anyToken(environment, http, store) {
  const [account] = await store.select('ml_accounts?select=*&order=nickname&limit=1');
  if (!account) throw new Error('No hay cuentas de Mercado Libre conectadas.');
  return freshToken(account, environment, http, store);
}

const arToday = () => new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10);

// Nuestras publicaciones de catálogo de una cuenta, en el orden a revisar: `mode` 'sold' (las que más venden
// primero, a mano) o 'stale' (las nunca revisadas y después las revisadas hace más tiempo, el cron diario).
async function catalogQueue(account, token, store, http, mode = 'sold') {
  const ids = await catalogListingIds(account, { get: (path, key) => mlGet(path, key, http), token });
  if (!ids.length) return ids;
  const seller = `seller_id=eq.${encodeURIComponent(account.seller_id)}`;
  if (mode === 'stale') {
    const checked = new Map((await store.select(`ml_catalog_status?select=item_id,checked_at&${seller}&limit=2000`).catch(() => [])).map((row) => [row.item_id, row.checked_at]));
    return ids.sort((a, b) => String(checked.get(a) || '').localeCompare(String(checked.get(b) || '')));
  }
  const sold = new Map((await store.select(`ml_items?select=id,sold_quantity&${seller}&status=eq.active&limit=5000`)).map((row) => [row.id, Number(row.sold_quantity) || 0]));
  return ids.sort((a, b) => (sold.get(b) || 0) - (sold.get(a) || 0));
}

async function dailyCompetition(environment, http, store, { deadline }) {
  const get = (path, key) => mlGet(path, key, http);
  const today = arToday();
  const errors = [];
  let trends = { saved: 0 };
  try {
    const token = await anyToken(environment, http, store);
    const done = await store.select(`ml_trends?select=category_id&taken_on=eq.${today}&limit=1`);
    if (!done.length) trends = await refreshTrends(await ourCategories(store), { get, token, store, today });
    (trends.errors || []).forEach((error) => errors.push(`tendencias ${error}`));
  } catch (error) { errors.push(`tendencias: ${String(error?.message || error).slice(0, 120)}`); }
  // Competencia por catálogo, repartiendo el tiempo entre las cuentas.
  const accounts = await store.select('ml_accounts?select=*&order=nickname');
  const ownSellers = new Set(accounts.map((account) => String(account.seller_id)));
  const catalog = [];
  for (const [index, account] of accounts.entries()) {
    const share = Math.max(4000, (deadline - Date.now()) / (accounts.length - index));
    if (Date.now() > deadline - 3000) break;
    try {
      const token = await freshToken(account, environment, http, store);
      const ids = await catalogQueue(account, token, store, http, 'stale');
      const result = await refreshCatalog(account, ids, { get, token, store, today, ownSellers, deadline: Math.min(deadline, Date.now() + share) });
      catalog.push({ nickname: account.nickname, listings: ids.length, checked: result.saved, errors: result.errors.slice(0, 2) });
    } catch (error) {
      catalog.push({ nickname: account.nickname, error: String(error?.message || error).slice(0, 160) });
    }
  }
  return { trends: trends.saved, catalog, errors };
}

async function activeItemsForFix(store) {
  const items = [];
  for (let offset = 0; offset < 10000; offset += 1000) {
    const page = await store.select(`ml_items?select=id,seller_id,status,title,sku,sold_quantity,description,description_length,pictures_count,picture_urls,variation_skus&status=eq.active&order=id&limit=1000&offset=${offset}`);
    items.push(...page);
    if (page.length < 1000) break;
  }
  return items;
}

// 10/12 ARREGLOS NOCTURNOS (?cron=mercadolibre-arreglos): copia descripciones y fotos que faltan desde otra publicación nuestra con
// el mismo SKU, sin que nadie toque nada. Apagado de fábrica: lo prende un administrador en Mercado Libre → Arreglar en tanda.
export async function mercadoLibreFixCron(request, environment = process.env, http = fetch, { now = Date.now } = {}) {
  const secret = environment.CRON_SECRET;
  if (!secret || !safeEqual(request.headers?.authorization || '', `Bearer ${secret}`)) return { status: 401, body: { error: 'No autorizado.' } };
  if (!environment.ML_CLIENT_ID || !environment.ML_CLIENT_SECRET) return { status: 200, body: { ok: true, skipped: 'sin claves de Mercado Libre' } };
  const { NIGHTLY_KEY, cleanNightlyConfig, runNightlyFixes } = await import('./ml-fix.mjs');
  const { readPause } = await import('./automation-pause.mjs');
  const started = now();
  const store = db(environment, http);
  const [row] = await store.select(`crm_system_status?select=detail&key=eq.${NIGHTLY_KEY}`);
  const config = cleanNightlyConfig(row?.detail || {});
  if (!config.enabled) return { status: 200, body: { ok: true, skipped: 'apagado (se prende en Mercado Libre → Arreglar en tanda)' } };
  if ((await readPause(environment, http)).paused) return { status: 200, body: { ok: true, skipped: 'lo automático está en pausa' } };
  const items = await activeItemsForFix(store);
  const accounts = await store.select('ml_accounts?select=*');
  const bySeller = new Map(accounts.map((account) => [String(account.seller_id), account]));
  const tokenFor = async (sellerId) => {
    const account = bySeller.get(String(sellerId));
    if (!account) throw new Error('la cuenta de esta publicación no está conectada');
    return freshToken(account, environment, http, store);
  };
  const { result, failed } = await runNightlyFixes({ items, config, tokenFor, http, store, now, deadline: started + 50000 });
  const detail = { ...config, failed, lastRun: result, log: [result, ...config.log].slice(0, 30) };
  await store.upsert('crm_system_status', [{ key: NIGHTLY_KEY, ok: !result.denied, last_run_at: result.at, detail }]);
  return { status: 200, body: { ok: !result.denied, ...result } };
}

export async function mercadoLibreAdmin(request, environment = process.env, http = fetch) {
  const caller = await authenticatedCorporateUser(request, environment, http);
  if (!caller?.id) return { status: 401, body: { error: 'Sesión no autorizada.' } };
  if (!isAdminEmail(caller.email)) return { status: 403, body: { error: 'Solo un administrador puede conectar Mercado Libre.' } };
  if (!environment.ML_CLIENT_ID || !environment.ML_CLIENT_SECRET) return { status: 400, body: { error: 'Falta cargar ML_CLIENT_ID y ML_CLIENT_SECRET en Vercel.' } };
  const store = db(environment, http);
  const op = request.body?.op;
  try {
    if (op === 'authUrl') {
      const state = String(request.body?.state || '').slice(0, 80);
      const url = `${AUTH}?response_type=code&client_id=${encodeURIComponent(environment.ML_CLIENT_ID)}&redirect_uri=${encodeURIComponent(ML_REDIRECT_URI)}&state=${encodeURIComponent(state)}`;
      return { status: 200, body: { ok: true, url } };
    }
    if (op === 'exchange') {
      const code = String(request.body?.code || '');
      if (!/^TG-[\w-]+$/.test(code)) return { status: 400, body: { error: 'Código de Mercado Libre inválido.' } };
      const token = await tokenRequest({ grant_type: 'authorization_code', code, redirect_uri: ML_REDIRECT_URI }, environment, http);
      const me = await mlGet('/users/me', token.access_token, http);
      await store.upsert('ml_accounts', [{
        seller_id: String(token.user_id || me.id), nickname: me.nickname || '', access_token: token.access_token, refresh_token: token.refresh_token,
        expires_at: expiry(token.expires_in), connected_by_email: caller.email, updated_at: new Date().toISOString(),
      }]);
      // 6/12: al reconectar se anotan los permisos nuevos (si no, la pantalla seguiría diciendo «solo lectura»).
      if (token.scope) await saveScope(store, { seller_id: String(token.user_id || me.id), nickname: me.nickname || '' }, token.scope).catch(() => {});
      return { status: 200, body: { ok: true, nickname: me.nickname || '' } };
    }
    if (op === 'accounts') {
      const rows = await store.select('ml_accounts?select=seller_id,nickname,updated_at,last_sync_at,last_refresh_at&order=nickname');
      return { status: 200, body: { ok: true, accounts: rows } };
    }
    // Clips (21/10): la API no los deja leer, así que Felipe pega desde Mercado Libre cuáles tienen clip.
    // complete = "esta es la lista completa": las demás activas quedan como "sin clip".
    if (op === 'clips') {
      const ids = [...new Set((Array.isArray(request.body?.ids) ? request.body.ids : []).map(String).filter((id) => /^MLA\d{6,}$/.test(id)))].slice(0, 3000);
      if (!ids.length) return { status: 400, body: { error: 'No encontré publicaciones (MLA…) en lo que pegaste.' } };
      // has = false: la lista es de las que NO tienen clip (así la da el asistente de Mercado Libre).
      const has = request.body?.has !== false;
      // "Lista completa" vale para UNA cuenta (22/10: cada cuenta tiene sus publicaciones y se revisa aparte).
      const scope = /^\d+$/.test(String(request.body?.sellerId || '')) ? `&seller_id=eq.${request.body.sellerId}` : '';
      if (request.body?.complete && scope) await store.patch('ml_items', `status=eq.active${scope}`, { clips_count: has ? 0 : 1 });
      for (let index = 0; index < ids.length; index += 100) await store.patch('ml_items', `id=in.(${ids.slice(index, index + 100).join(',')})`, { clips_count: has ? 1 : 0 });
      return { status: 200, body: { ok: true, marked: ids.length } };
    }
    // 23/10: competencia y tendencias (lib/ml-competition.mjs).
    if (op === 'competitors-add' || op === 'competitors-refresh' || op === 'trends-refresh') {
      const token = await anyToken(environment, http, store);
      const get = (path, key) => mlGet(path, key, http);
      const today = arToday();
      if (op === 'trends-refresh') return { status: 200, body: { ok: true, ...(await refreshTrends(await ourCategories(store), { get, token, store, today })) } };
      if (op === 'competitors-refresh') {
        // Las de catálogo se actualizan por el catálogo (op catalog-refresh): /items de otros vendedores da 403.
        const ids = (await store.select(`ml_competitor_items?select=id&added_by=neq.${CATALOG_SOURCE}&limit=400`)).map((row) => row.id);
        return { status: 200, body: { ok: true, ...(await refreshCompetitors(ids, { get, token, store, today })) } };
      }
      const { ids, products } = competitorIds(request.body?.text);
      if (!ids.length) return { status: 400, body: { error: products.length ? 'Esos links son de catálogo (/p/MLA…): abrí la publicación del vendedor y pegá ese link.' : 'No encontré publicaciones (links de Mercado Libre o códigos MLA…).' } };
      const extra = { added_by: caller.email, competitor_name: String(request.body?.competitorName || '').trim().slice(0, 80) };
      const ourItem = String(request.body?.ourItemId || '').match(/MLA-?(\d{6,})/i);
      if (ourItem) extra.our_item_id = `MLA${ourItem[1]}`;
      const result = await refreshCompetitors(ids.slice(0, 100), { get, token, store, today, extra });
      return { status: 200, body: { ok: true, ...result, products: products.length } };
    }
    // 23/10: competencia por catálogo de UNA cuenta, por tandas (sigue desde `offset`).
    if (op === 'catalog-refresh') {
      const sellerId = String(request.body?.sellerId || '');
      const [account] = await store.select(`ml_accounts?select=*&seller_id=eq.${encodeURIComponent(sellerId)}`);
      if (!account) return { status: 404, body: { error: 'Esa cuenta no está conectada.' } };
      const offset = Math.max(0, Number(request.body?.offset) || 0);
      const token = await freshToken(account, environment, http, store);
      const ids = await catalogQueue(account, token, store, http, 'sold');
      const own = await store.select('ml_accounts?select=seller_id');
      const result = await refreshCatalog(account, ids.slice(offset), {
        get: (path, key) => mlGet(path, key, http), token, store, today: arToday(),
        ownSellers: new Set(own.map((row) => String(row.seller_id))), deadline: Date.now() + 38000,
      });
      const next = offset + result.done;
      return { status: 200, body: { ok: true, total: ids.length, next, done: next >= ids.length, saved: result.saved, errors: result.errors.slice(0, 3) } };
    }
    if (op === 'competitors-probe') {
      const accounts = await store.select('ml_accounts?select=*&order=nickname');
      const [tracked] = await store.select('ml_competitor_items?select=id,seller_id&limit=1');
      const sellerId = String(request.body?.sellerId || '').match(/^\d{3,}$/)?.[0] || String(tracked?.seller_id || '');
      const [ourTop] = await store.select('ml_items?select=id,seller_id&status=eq.active&order=sold_quantity.desc&limit=1');
      return { status: 200, body: { ok: true, results: await probeMl({ accounts, environment, http, store, sellerId, itemId: tracked?.id || '', ourItem: ourTop || null }) } };
    }
    // 28/11: arreglar en tanda descripciones y fotos copiando de otra publicación nuestra con el mismo SKU (lib/ml-fix.mjs).
    // 10/12: arreglos nocturnos (interruptor y registro; el cron es mercadoLibreFixCron).
    if (op === 'fix-auto-status' || op === 'fix-auto-set') {
      const { NIGHTLY_KEY, cleanNightlyConfig } = await import('./ml-fix.mjs');
      const [row] = await store.select(`crm_system_status?select=detail&key=eq.${NIGHTLY_KEY}`);
      const config = cleanNightlyConfig(row?.detail || {});
      if (op === 'fix-auto-set') {
        const next = cleanNightlyConfig({ ...config, enabled: request.body?.enabled === true, perNight: request.body?.perNight ?? config.perNight, by: caller.email, at: new Date().toISOString() });
        await store.upsert('crm_system_status', [{ key: NIGHTLY_KEY, ok: true, last_run_at: config.lastRun?.at || null, detail: next }]);
        return { status: 200, body: { ok: true, config: next } };
      }
      return { status: 200, body: { ok: true, config } };
    }
    if (op === 'fix-propose' || op === 'fix-apply') {
      const { applyFixes, proposeFixes } = await import('./ml-fix.mjs');
      const items = await activeItemsForFix(store);
      if (op === 'fix-propose') {
        const plan = proposeFixes(items);
        const short = (row) => ({ ...row, text: row.text ? row.text.slice(0, 400) : row.text, chars: row.text?.length || 0 });
        return { status: 200, body: { ok: true, counts: plan.counts, descriptions: plan.descriptions.map(short), photos: plan.photos } };
      }
      const kind = request.body?.kind === 'photos' ? 'photos' : 'descriptions';
      const ids = (Array.isArray(request.body?.ids) ? request.body.ids : []).map(String).filter((id) => /^MLA\d{6,}$/.test(id)).slice(0, 10);
      if (!ids.length) return { status: 400, body: { error: 'No hay publicaciones para aplicar.' } };
      const accounts = await store.select('ml_accounts?select=*');
      const bySeller = new Map(accounts.map((account) => [String(account.seller_id), account]));
      const tokenFor = async (sellerId) => {
        const account = bySeller.get(String(sellerId));
        if (!account) throw new Error('la cuenta de esta publicación no está conectada');
        return freshToken(account, environment, http, store);
      };
      const result = await applyFixes({ kind, ids, items, tokenFor, http, store });
      return { status: 200, body: { ok: true, ...result } };
    }
    if (op === 'write-probe') {
      const accounts = await store.select('ml_accounts?select=*&order=nickname');
      return { status: 200, body: { ok: true, results: await probeWrite(accounts, environment, http, store) } };
    }
    // 10/12 (Felipe: «no lee la etiqueta»): prueba una etiqueta de devolución o de Full y muestra qué contestó Mercado Libre. Solo lee.
    if (op === 'label-probe') {
      const { returnLookup } = await import('./ml-returns.mjs');
      const accounts = await store.select('ml_accounts?select=*&order=nickname');
      const result = await returnLookup(String(request.body?.id || ''), { http, store, tokenFor: (account) => freshToken(account, environment, http, store), accounts, withDebug: true, deadline: Date.now() + 45000 });
      return { status: 200, body: { ok: true, result } };
    }
    if (op === 'ads-probe') {
      const accounts = await store.select('ml_accounts?select=*&order=nickname');
      return { status: 200, body: { ok: true, results: await probeAds(accounts, { http, tokenFor: (account) => freshToken(account, environment, http, store) }) } };
    }
    if (op === 'ads-refresh') {
      const accounts = await store.select('ml_accounts?select=*&order=nickname');
      return { status: 200, body: { ok: true, results: await refreshAds(accounts, { http, store, tokenFor: (account) => freshToken(account, environment, http, store), deadline: Date.now() + 45000 }) } };
    }
    if (op === 'competitors-discover') {
      const token = await anyToken(environment, http, store);
      const max = Math.min(Math.max(Number(request.body?.max) || 6, 1), 10);
      const [targets, accounts, tracked] = await Promise.all([
        discoveryTargets(store, max),
        store.select('ml_accounts?select=seller_id'),
        store.select('ml_competitor_items?select=id&limit=1000'),
      ]);
      const result = await discoverCompetitors(targets, {
        get: (path, key) => mlGet(path, key, http), token, store, today: arToday(), addedBy: caller.email,
        ownSellers: new Set(accounts.map((account) => String(account.seller_id))), known: new Set(tracked.map((row) => row.id)), deadline: Date.now() + 42000,
      });
      return { status: 200, body: { ok: true, searched: targets.length, ...result } };
    }
    if (op === 'economics-cost') {
      const id = String(request.body?.id || '').match(/^MLA\d{6,}$/)?.[0];
      if (!id) return { status: 400, body: { error: 'Publicación inválida.' } };
      const cost = request.body?.unitCost === '' || request.body?.unitCost == null ? null : Number(String(request.body.unitCost).replace(/\./g, '').replace(',', '.'));
      if (cost !== null && !(cost >= 0)) return { status: 400, body: { error: 'Costo inválido.' } };
      const [item] = await store.select(`ml_items?select=seller_id&id=eq.${id}`);
      const costRow = { id, seller_id: String(item?.seller_id || ''), unit_cost: cost, cost_note: String(request.body?.note || '').slice(0, 120) };
      // 03/12 (seguridad): el costo vive en ml_item_costs (solo lo leen quienes ven costos). Antes de la migración
      // 20261203 esa tabla no existe: se guarda en ml_item_economics como antes.
      try {
        await store.upsert('ml_item_costs', [{ ...costRow, updated_at: new Date().toISOString() }]);
      } catch (error) {
        if (!/ml_item_costs|does not exist|schema cache|PGRST205|42P01/i.test(String(error?.message || error))) throw error;
        await store.upsert('ml_item_economics', [costRow]);
      }
      return { status: 200, body: { ok: true } };
    }
    if (op === 'competitors-remove') {
      const id = String(request.body?.id || '').match(/^MLA\d{6,}$/)?.[0];
      if (!id) return { status: 400, body: { error: 'Publicación inválida.' } };
      await store.remove('ml_competitor_snapshots', `item_id=eq.${id}`);
      await store.remove('ml_competitor_items', `id=eq.${id}`);
      return { status: 200, body: { ok: true } };
    }
    if (op === 'competitors-link') {
      const id = String(request.body?.id || '').match(/^MLA\d{6,}$/)?.[0];
      if (!id) return { status: 400, body: { error: 'Publicación inválida.' } };
      const ourItem = String(request.body?.ourItemId || '').match(/MLA-?(\d{6,})/i);
      await store.patch('ml_competitor_items', `id=eq.${id}`, { our_item_id: ourItem ? `MLA${ourItem[1]}` : '', competitor_name: String(request.body?.competitorName ?? '').trim().slice(0, 80) });
      return { status: 200, body: { ok: true } };
    }
    if (op === 'metrics') {
      const sellerId = String(request.body?.sellerId || '');
      const [account] = await store.select(`ml_accounts?select=*&seller_id=eq.${encodeURIComponent(sellerId)}`);
      if (!account) return { status: 404, body: { error: 'Esa cuenta no está conectada.' } };
      const token = await freshToken(account, environment, http, store);
      const data = await saveMetrics(account, token, http, store, { deadline: Date.now() + 40000 });
      return { status: 200, body: { ok: true, errors: data.errors } };
    }
    if (op === 'sync') {
      const sellerId = String(request.body?.sellerId || '');
      const stage = request.body?.stage === 'questions' ? 'questions' : 'items';
      const offset = Math.max(0, Number(request.body?.offset) || 0);
      const scrollId = String(request.body?.scrollId || '').slice(0, 2000);
      const [account] = await store.select(`ml_accounts?select=*&seller_id=eq.${encodeURIComponent(sellerId)}`);
      if (!account) return { status: 404, body: { error: 'Esa cuenta no está conectada.' } };
      const token = await freshToken(account, environment, http, store);
      // 23/10: calidad y experiencia de compra (lib/ml-health.mjs), primero las que más venden.
      if (request.body?.stage === 'health') {
        const seller = `seller_id=eq.${encodeURIComponent(sellerId)}&status=eq.active`;
        const total = await store.count(`ml_items?select=id&${seller}`);
        const ids = (await store.select(`ml_items?select=id&${seller}&order=sold_quantity.desc.nullslast,id&offset=${offset}&limit=30`)).map((row) => row.id);
        const health = await itemHealth(account, token, ids, { get: (path, key) => mlGet(path, key, http), store, deadline: Date.now() + 35000 });
        const next = offset + health.saved;
        const blocked = !health.saved && ids.length > 0;
        return { status: 200, body: { ok: true, stage: 'health', saved: health.saved, total, next, errors: health.errors, done: blocked || ids.length < 30 || next >= total } };
      }
      if (request.body?.stage === 'extras') {
        const seller = `seller_id=eq.${encodeURIComponent(sellerId)}&status=eq.active`;
        const total = await store.count(`ml_items?select=id&${seller}`);
        const ids = (await store.select(`ml_items?select=id&${seller}&order=id&offset=${offset}&limit=40`)).map((row) => row.id);
        const extras = await itemExtras(account, token, ids, http, store);
        const next = offset + extras.saved;
        return { status: 200, body: { ok: true, stage: 'extras', saved: extras.saved, total, next, errors: extras.errors, done: (ids.length < 40 && extras.saved === ids.length) || next >= total } };
      }
      const result = stage === 'items' ? await syncItems(account, token, offset, scrollId, http, store)
        : request.body?.byItem ? await syncQuestionsByItem(account, token, offset, http, store)
          : await syncQuestions(account, token, offset, http, store);
      if (stage === 'questions' && result.done) await store.patch('ml_accounts', `seller_id=eq.${encodeURIComponent(sellerId)}`, { last_sync_at: new Date().toISOString() });
      return { status: 200, body: { ok: true, stage, ...result } };
    }
    return { status: 400, body: { error: 'Acción inválida.' } };
  } catch (error) {
    return { status: 502, body: { error: String(error?.message || error).slice(0, 300) } };
  }
}
