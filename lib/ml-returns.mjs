// Devoluciones de Mercado Libre para la app de conteo (25/11, pedido de Diego): expedición escanea la etiqueta del paquete que vuelve
// y la app necesita saber de qué devolución es, de qué cuenta y qué productos tendrían que venir.
//
// No sabemos todavía qué número trae la etiqueta de vuelta (envío de la devolución, reclamo o pedido), así que se prueban los tres,
// cuenta por cuenta (el token de otra cuenta da 403/404):
//   1) como reclamo:   GET /post-purchase/v2/claims/{id}/returns
//   2) como envío:     GET /shipments/{id} (formato viejo: trae order_id) → reclamos del pedido
//   3) como pedido:    GET /post-purchase/v1/claims/search?resource=order&resource_id={id}
// Con el reclamo: GET /post-purchase/v1/claims/{id} (motivo y comprador) y /v2/claims/{id}/returns (envíos de vuelta y productos).
// SIN PROBAR contra Mercado Libre: con ?debug=1 la respuesta trae qué se probó y qué contestó ML, para ajustarlo con la primera etiqueta real.
// Nunca devuelve datos personales del comprador (solo el apodo de Mercado Libre).

const API = 'https://api.mercadolibre.com';

async function mlGet(http, path, token, extra = {}) {
  try {
    const response = await http(`${API}${path}`, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json', ...extra }, signal: AbortSignal.timeout(10000) });
    const body = await response.json().catch(() => null);
    return { status: response.status, ok: response.ok, body };
  } catch (error) {
    return { status: 0, ok: false, body: null, error: String(error?.message || error).slice(0, 80) };
  }
}

const list = (value) => (Array.isArray(value) ? value : value ? [value] : []);
const digits = (value) => String(value ?? '').replace(/\D/g, '');

/** Los números que puede traer la etiqueta: se lee el número largo (también del QR {"id":"…"}). */
export function returnIdOf(text) {
  const raw = String(text ?? '').trim();
  try { const parsed = JSON.parse(raw); if (parsed?.id) return digits(parsed.id); } catch { /* no es JSON */ }
  const found = raw.match(/\d{6,20}/);
  return found ? found[0] : '';
}

/** Transporte del envío de vuelta, legible. */
export function carrierOf(shipment = {}, ret = {}) {
  const text = [shipment?.logistic?.type, shipment?.logistic_type, shipment?.tracking_method, shipment?.service_id, ret?.shipping?.carrier, ret?.carrier]
    .filter(Boolean).join(' ').toLowerCase();
  if (/correo|ca_|argentino/.test(text)) return 'Correo Argentino';
  if (/oca/.test(text)) return 'OCA';
  if (/andreani/.test(text)) return 'Andreani';
  if (/drop_off|cross_docking|xd_drop/.test(text)) return 'Mercado Envíos';
  if (/self_service|flex/.test(text)) return 'Flex';
  return shipment?.tracking_method || null;
}

// Arma la devolución con lo que haya: reclamo, devolución (returns) y, si hace falta, el pedido.
async function buildReturn({ http, token, claimId, account, store, debug }) {
  const [claim, returns] = await Promise.all([
    mlGet(http, `/post-purchase/v1/claims/${claimId}`, token),
    mlGet(http, `/post-purchase/v2/claims/${claimId}/returns`, token),
  ]);
  debug?.push({ paso: `reclamo ${claimId}`, reclamo: claim.status, devolucion: returns.status });
  if (!claim.ok && !returns.ok) return null;
  const c = claim.body || {};
  const r = returns.body || {};
  const orderId = digits(r.resource_id || c.resource_id || list(r.orders)[0]?.order_id || '');
  // Productos: los de la devolución; si no vienen, los del pedido.
  let rows = list(r.orders).map((o) => ({ item_id: o.item_id, variation_id: o.variation_id, qty: Number(o.return_quantity ?? o.quantity) || 1 }));
  if (!rows.length && orderId) {
    const order = await mlGet(http, `/orders/${orderId}`, token);
    debug?.push({ paso: `pedido ${orderId}`, estado: order.status });
    rows = list(order.body?.order_items).map((line) => ({ item_id: line.item?.id, variation_id: line.item?.variation_id, qty: Number(line.quantity) || 1, title: line.item?.title, seller_sku: line.item?.seller_sku }));
  }
  const ids = [...new Set(rows.map((row) => row.item_id).filter(Boolean))];
  const items = new Map();
  if (ids.length && store) {
    const found = await store.select(`ml_items?select=id,sku,title,variation_skus&id=in.(${ids.join(',')})`).catch(() => []);
    for (const row of found) items.set(row.id, row);
  }
  const lines = rows.map((row) => {
    const item = items.get(row.item_id) || {};
    const variation = list(item.variation_skus).find((entry) => String(entry.id) === String(row.variation_id || ''));
    const sku = String(row.seller_sku || item.sku || variation?.sku || '').trim().toUpperCase() || null;
    return { sku, description: String(item.title || row.title || '').slice(0, 120), qty: row.qty, item_id: row.item_id || null };
  });
  const shipments = list(r.shipments);
  const back = shipments.find((s) => /return|devol/i.test(String(s.type || s.destination?.name || ''))) || shipments[0] || {};
  let carrier = null;
  if (back.shipment_id) {
    const ship = await mlGet(http, `/shipments/${back.shipment_id}`, token);
    carrier = carrierOf(ship.body || {}, r);
  }
  // Apodo del comprador (nunca nombre, mail ni teléfono).
  const buyerId = list(c.players).find((p) => /complainant|buyer/i.test(String(p.role || p.type || '')))?.user_id;
  let buyer = null;
  if (buyerId) {
    const user = await mlGet(http, `/users/${buyerId}`, token);
    buyer = user.body?.nickname || null;
  }
  return {
    id: String(r.id || claimId),
    claim_id: String(claimId),
    order_id: orderId || null,
    shipment_id_devolucion: back.shipment_id ? String(back.shipment_id) : null,
    account: account.nickname || String(account.seller_id),
    carrier,
    buyer,
    reason: c.reason_id || c.reason?.name || null,
    estado_ml: r.status || c.status || null,
    fecha: r.date_created || c.date_created || null,
    lines,
  };
}

// 09/12 (Felipe: la devolución Flex 48703405011 «no aparece en ninguna de las 6 cuentas»). El paquete de Flex que vuelve
// sin entregar trae la MISMA etiqueta de la ida y no tiene reclamo. /shipments/{id} sin el encabezado x-format-new ya no
// contesta (las Etiquetas lo usan con él desde el 19/11 y anda solo con la cuenta dueña), y el pedido sale de
// /shipments/{id}/items (order_id, probado el 02/12 en Reclamos). Antes de preguntar a ML se mira ml_reclamos.
export const FLEX_NO_ENTREGADO = 'Flex: no se entregó y vuelve el paquete';
const VUELVE = /not_delivered|returned|returning|return|devol|buyer_absent|receiver_absent|refused|rechaz/i;

/** ¿El envío es Flex o viene de vuelta (no entregado)? */
export function vuelveSinReclamo(shipment = {}) {
  const tipo = String(shipment.logistic_type || shipment.logistic?.type || '').toLowerCase();
  const estado = [shipment.status, shipment.substatus, shipment.status_history?.status].filter(Boolean).join(' ');
  return { flex: tipo === 'self_service', vuelve: VUELVE.test(estado), tipo, estado };
}

async function linesOfItems(store, items = []) {
  const ids = [...new Set(items.map((i) => i.item_id ?? i.id).filter(Boolean))];
  const map = new Map();
  if (ids.length && store) {
    const found = await store.select(`ml_items?select=id,sku,title,variation_skus&id=in.(${ids.join(',')})`).catch(() => []);
    for (const row of found || []) map.set(row.id, row);
  }
  return items.map((it) => {
    const itemId = it.item_id ?? it.id;
    const item = map.get(itemId) || {};
    const variation = list(item.variation_skus).find((e) => String(e.id) === String(it.variation_id ?? it.variation?.id ?? ''));
    const sku = String(item.sku || variation?.sku || '').trim().toUpperCase() || null;
    return { sku, description: String(item.title || it.description || '').slice(0, 120), qty: Number(it.quantity) || 1, item_id: itemId || null };
  });
}

/** Busca una devolución por el número escaneado, en todas las cuentas. */
export async function returnLookup(rawId, { http, store, tokenFor, accounts, withDebug = false, deadline = Date.now() + 45000 }) {
  const id = returnIdOf(rawId);
  const debug = withDebug ? [] : null;
  if (!id) return { found: false, error: 'No se leyó ningún número de la etiqueta.', ...(debug ? { debug } : {}) };
  // 0) ¿Ya lo tenemos en Reclamos (sincronizado de las 6 cuentas)? Por envío o por pedido: se va directo a esa cuenta.
  let ordered = accounts;
  if (store) {
    const known = await store.select(`ml_reclamos?select=claim_id,cuenta,order_id,shipment_id&or=(shipment_id.eq.${id},order_id.eq.${id})&limit=5`).catch(() => []);
    const real = (known || []).find((r) => r.claim_id && !String(r.claim_id).startsWith('envio-'));
    debug?.push({ paso: 'en Reclamos', encontrado: Boolean(real) });
    if (real) {
      const account = accounts.find((a) => (a.nickname || String(a.seller_id)) === real.cuenta);
      if (account) {
        try {
          const built = await buildReturn({ http, token: await tokenFor(account), claimId: real.claim_id, account, store, debug });
          if (built) return { found: true, matched_as: 'reclamo guardado', return: built, ...(debug ? { debug } : {}) };
        } catch { /* sigue con la búsqueda normal */ }
      }
      ordered = [...accounts].sort((a) => ((a.nickname || String(a.seller_id)) === real.cuenta ? -1 : 1));
    }
  }
  for (const account of ordered) {
    if (Date.now() > deadline) break;
    const label = account.nickname || String(account.seller_id);
    let token;
    try { token = await tokenFor(account); } catch { debug?.push({ cuenta: label, paso: 'sin acceso a la cuenta' }); continue; }
    // 1) como reclamo
    const asClaim = await mlGet(http, `/post-purchase/v2/claims/${id}/returns`, token);
    debug?.push({ cuenta: label, paso: 'como reclamo', estado: asClaim.status });
    if (asClaim.ok) {
      const built = await buildReturn({ http, token, claimId: id, account, store, debug });
      if (built) return { found: true, matched_as: 'reclamo', return: built, ...(debug ? { debug } : {}) };
    }
    // 2) como envío (de vuelta o el original): el formato viejo trae order_id
    let asShipment = await mlGet(http, `/shipments/${id}`, token, { 'x-format-new': 'true' });
    if (!asShipment.ok) asShipment = await mlGet(http, `/shipments/${id}`, token);
    debug?.push({ cuenta: label, paso: 'como envío', estado: asShipment.status, claves: asShipment.body ? Object.keys(asShipment.body).slice(0, 25) : [] });
    let orderId = '';
    let shipItems = [];
    if (asShipment.ok) {
      orderId = digits(asShipment.body?.order_id || list(asShipment.body?.order_ids)[0] || '');
      const items = await mlGet(http, `/shipments/${id}/items`, token);
      debug?.push({ cuenta: label, paso: 'productos del envío', estado: items.status });
      if (items.ok) {
        shipItems = Array.isArray(items.body) ? items.body : list(items.body?.items);
        if (!orderId) orderId = digits(shipItems[0]?.order_id || '');
      }
    }
    // 3) como pedido
    if (!orderId) orderId = id;
    const claims = await mlGet(http, `/post-purchase/v1/claims/search?resource=order&resource_id=${orderId}`, token);
    debug?.push({ cuenta: label, paso: `reclamos del pedido ${orderId}`, estado: claims.status, cantidad: list(claims.body?.data || claims.body?.results).length });
    const found = list(claims.body?.data || claims.body?.results);
    // Preferir el reclamo con devolución.
    const pick = found.find((c) => /return/i.test(String(c.type || c.stage || ''))) || found[0];
    if (pick?.id) {
      const built = await buildReturn({ http, token, claimId: pick.id, account, store, debug });
      if (built) return { found: true, matched_as: asShipment.ok ? 'envío' : 'pedido', return: built, ...(debug ? { debug } : {}) };
    }
    if (asShipment.ok) {
      // 03/12 (Felipe): una devolución de Full (Mercado Libre nos devuelve mercadería de su depósito) se avisa como tal.
      const b = asShipment.body || {};
      if (String(b.logistic_type || b.logistic?.type || '').toLowerCase() === 'fulfillment') return { found: false, reason: 'envio_full', account: label, lines: await linesOfItems(store, shipItems), ...(debug ? { debug } : {}) };
      // 09/12: un Flex (o cualquier envío) que vuelve sin entregar no tiene reclamo, pero sí productos: se arma la
      // devolución con lo que salió, así expedición solo controla.
      const como = vuelveSinReclamo(b);
      if (como.flex || como.vuelve) {
        const lines = await linesOfItems(store, shipItems);
        return {
          found: true, matched_as: como.flex ? 'flex' : 'envío no entregado',
          return: { id: String(id), claim_id: null, order_id: orderId || null, shipment_id_devolucion: String(id), account: label, carrier: como.flex ? 'Flex' : carrierOf(b), buyer: null, reason: FLEX_NO_ENTREGADO, estado_ml: [b.status, b.substatus].filter(Boolean).join(' / ') || null, fecha: b.date_created || null, lines },
          ...(debug ? { debug } : {}),
        };
      }
      // Es un envío de esta cuenta pero sin reclamo: se avisa (puede ser una devolución sin reclamo, o la etiqueta original).
      return { found: false, reason: 'envio_sin_reclamo', account: label, lines: await linesOfItems(store, shipItems), ...(debug ? { debug } : {}) };
    }
  }
  // 10/12 (Felipe, etiqueta 48756535170: dos timbres que Mercado Libre mandó desde su depósito de Full, «FBA01 > … > INV»):
  // ese envío no es una venta nuestra, así que /shipments da 403 en las 6 cuentas. Se busca en las operaciones de stock de Full
  // de las publicaciones que tenemos en Full (retiros y devoluciones que ML nos manda). SIN PROBAR contra ML: el lector es tolerante.
  if (Date.now() < deadline) {
    const full = await fullOperationFor(id, { http, store, tokenFor, accounts, deadline, debug });
    if (full) return { found: false, reason: 'envio_full', account: full.account, lines: full.lines, operacion_full: full.type, ...(debug ? { debug } : {}) };
  }
  return { found: false, ...(debug ? { debug } : {}) };
}

const ymd = (ms) => new Date(ms).toISOString().slice(0, 10);

/** Cantidad de una operación de Full (viene con signo según el tipo). */
export function operationQty(op = {}) {
  const raw = op.detail?.quantity ?? op.quantity ?? op.detail?.available_quantity ?? op.result?.available_quantity ?? 1;
  return Math.abs(Number(raw)) || 1;
}

/** ¿La operación de Full menciona el número escaneado (envío, retiro o referencia)? */
export function operationMentions(op, id) {
  if (!op || !id) return false;
  const refs = list(op.external_references).map((r) => digits(r?.value ?? r?.id ?? ''));
  if (refs.includes(id)) return true;
  return new RegExp(`(^|\\D)${id}(\\D|$)`).test(JSON.stringify(op));
}

/** Busca el número en las operaciones de stock de Full de cada cuenta (últimos 60 días). */
export async function fullOperationFor(id, { http, store, tokenFor, accounts, deadline = Date.now() + 20000, debug = null, now = Date.now() }) {
  if (!store) return null;
  const rows = await store.select('ml_items?select=id,seller_id,inventory_id,sku,title,variation_skus&logistic_type=eq.fulfillment&inventory_id=not.is.null&limit=1000').catch(() => []);
  if (!rows?.length) { debug?.push({ paso: 'Full: no hay publicaciones en Full guardadas' }); return null; }
  const bySeller = new Map();
  for (const row of rows) {
    const key = String(row.seller_id);
    if (!bySeller.has(key)) bySeller.set(key, new Map());
    const inv = bySeller.get(key);
    if (!inv.has(row.inventory_id)) inv.set(row.inventory_id, row);
  }
  const from = ymd(now - 60 * 86400000);
  const to = ymd(now + 86400000);
  for (const account of accounts) {
    const inventories = bySeller.get(String(account.seller_id));
    if (!inventories?.size || Date.now() > deadline) continue;
    const label = account.nickname || String(account.seller_id);
    let token;
    try { token = await tokenFor(account); } catch { continue; }
    const ids = [...inventories.keys()];
    for (let i = 0; i < ids.length && Date.now() < deadline; i += 20) {
      const chunk = ids.slice(i, i + 20);
      const path = `/stock/fulfillment/operations/search?seller_id=${account.seller_id}&inventory_id=${chunk.join(',')}&date_from=${from}&date_to=${to}&external_references.shipment_id=${id}&limit=100`;
      const res = await mlGet(http, path, token);
      const results = list(res.body?.results || res.body?.data);
      const hits = results.filter((op) => operationMentions(op, id));
      debug?.push({ cuenta: label, paso: `Full: operaciones (${chunk.length} inventarios)`, estado: res.status, resultados: results.length, coinciden: hits.length, tipos: [...new Set(results.map((op) => op.type).filter(Boolean))].slice(0, 6) });
      if (!hits.length) continue;
      const qty = new Map();
      for (const op of hits) qty.set(op.inventory_id, (qty.get(op.inventory_id) || 0) + operationQty(op));
      const lines = [...qty].map(([inv, n]) => {
        const item = inventories.get(inv) || {};
        return { sku: String(item.sku || '').trim().toUpperCase() || null, description: String(item.title || '').slice(0, 120), qty: n, item_id: item.id || null };
      });
      return { account: label, type: hits[0].type || null, lines };
    }
  }
  return null;
}
