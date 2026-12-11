// «Pedidos con problemas» (02/12, Felipe vía orquestador): los reclamos de Mercado Libre de las 6 cuentas, vinculados con el
// pedido, el envío y el escaneo de la etiqueta (quién lo preparó, cuándo y en qué depósito). SOLO LECTURA en Mercado Libre.
// Se guardan en ml_reclamos (base del CRM). La sincronización escribe solo las columnas de ML; el «motivo real», la nota y
// el estado los carga Diego o un administrador en la pantalla (Etiquetas → Reclamos), y la sincronización nunca los pisa.
// Probado el 02/12 contra ML (con el token de cada cuenta): /post-purchase/v1/claims/search?status=opened, /claims/{id},
// /claims/{id}/messages, /orders/{id}, /shipments/{id}/items. Nunca se guardan datos personales del comprador.
import { db, freshToken } from './mercadolibre.mjs';
import { CONTEO_URL, CONTEO_ANON } from '../src/logistica/conteo-db.js';
import { safeEqual } from './safe-equal.mjs';
import { marcarEscaneado, revisarMensajes } from './ml-mensajes.mjs';
import { nombreOperario } from '../src/logistica/operarios.mjs';
import { isExpedicionEmail } from '../src/expedicion-accounts.mjs';

const API = 'https://api.mercadolibre.com';
const list = (value) => (Array.isArray(value) ? value : value ? [value] : []);
const digits = (value) => String(value ?? '').replace(/\D/g, '');

async function mlGet(http, path, token) {
  try {
    const response = await http(`${API}${path}`, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' }, signal: AbortSignal.timeout(12000) });
    const body = await response.json().catch(() => null);
    return { status: response.status, ok: response.ok, body };
  } catch (error) {
    return { status: 0, ok: false, body: null, error: String(error?.message || error).slice(0, 80) };
  }
}

// Motivo del cliente, en castellano. ML devuelve un código (reason_id, p. ej. PDD9941) y un nombre en inglés
// (different_color_or_size); su «detail» a veces dice el del grupo («Llegó bien»), así que se traduce acá.
export const MOTIVOS = {
  different_color_or_size: ['No es el color, tamaño o modelo que eligió', 'preparacion'],
  different_item_other: ['Recibió otro producto', 'preparacion'],
  different_than_published: ['No cumple con lo publicado', 'preparacion'],
  missing_item: ['Faltan unidades o productos', 'preparacion'],
  missing_accessories: ['Faltan accesorios o partes', 'preparacion'],
  missing_parts: ['Faltan partes', 'preparacion'],
  incomplete_item: ['Llegó incompleto', 'preparacion'],
  broken_item: ['Llegó roto o dañado', 'preparacion'],
  damaged_item: ['Llegó dañado', 'preparacion'],
  not_working_item: ['No funciona', 'producto'],
  defective_item: ['Tiene una falla', 'producto'],
  repentant_buyer: ['Se arrepintió (llegó bien)', 'arrepentido'],
  delivery_date_was_not_met: ['No llegó en la fecha acordada', 'envio'],
  delivered_but_not_receive_package: ['Figura entregado pero no lo recibió', 'envio'],
  not_delivered: ['No le llegó', 'envio'],
};
export function motivoDe(name = '', detail = '', reasonId = '') {
  const known = MOTIVOS[String(name || '')];
  if (known) return { texto: known[0], categoria: known[1] };
  const code = String(reasonId || '');
  // Sin traducción: el grupo del código (PNR = no recibido, PDD = recibido con problema) da la categoría.
  const categoria = /^PNR/.test(code) ? 'envio' : /different|missing|broken|damage|incomplete/.test(String(name)) ? 'preparacion' : 'otro';
  return { texto: String(detail || name || code || 'Sin motivo').slice(0, 120), categoria };
}

/** El primer mensaje de Mercado Libre resume el reclamo («compró 25 y recibió 12»). Sin HTML y sin datos de entrega. */
export function resumenDe(messages = []) {
  const first = list(messages)
    .filter((m) => m && (m.sender_role === 'mediator' || m.sender_role === 'complainant'))
    .sort((a, b) => String(a.date_created || '').localeCompare(String(b.date_created || '')))[0];
  if (!first?.message) return null;
  const text = String(first.message)
    .replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&[a-z]+;/gi, (e) => ({ '&aacute;': 'á', '&eacute;': 'é', '&iacute;': 'í', '&oacute;': 'ó', '&uacute;': 'ú', '&ntilde;': 'ñ', '&iexcl;': '¡' }[e.toLowerCase()] || ' '))
    .split(/Datos de entrega|Direcci[oó]n:/i)[0]
    .replace(/Hola,? soy el asistente virtual de Mercado Libre\.?/i, '')
    .replace(/\s+/g, ' ').trim();
  return text ? text.slice(0, 320) : null;
}

/** Líneas del pedido: cantidad, SKU, título y la variación elegida (el color de los baldes, por ejemplo). */
export function lineasDelPedido(order = {}) {
  return list(order.order_items).map((line) => ({
    qty: Number(line.quantity) || 1,
    sku: String(line.item?.seller_sku || line.item?.seller_custom_field || '').trim().toUpperCase() || null,
    titulo: String(line.item?.title || '').slice(0, 120),
    variacion: list(line.item?.variation_attributes).map((a) => `${a.name}: ${a.value_name}`).filter((t) => !/undefined|null/.test(t)).join(' · ') || null,
    item_id: line.item?.id || null,
  }));
}

/** Arma la fila de un reclamo (sin las columnas internas de Diego). */
export async function armarReclamo(claim, { http, token, account, motivos }) {
  const reasonId = String(claim.reason_id || '');
  if (reasonId && !motivos.has(reasonId)) {
    const r = await mlGet(http, `/post-purchase/v1/claims/reasons/${reasonId}`, token);
    motivos.set(reasonId, r.ok ? r.body : null);
  }
  const reason = motivos.get(reasonId) || {};
  const motivo = motivoDe(reason.name, reason.detail, reasonId);
  let orderId = claim.resource === 'order' ? digits(claim.resource_id) : '';
  let shipmentId = claim.resource === 'shipment' ? digits(claim.resource_id) : '';
  if (!orderId && shipmentId) {
    const items = await mlGet(http, `/shipments/${shipmentId}/items`, token);
    orderId = digits(list(items.body)[0]?.order_id || '');
  }
  let lineas = [];
  if (orderId) {
    const order = await mlGet(http, `/orders/${orderId}`, token);
    if (order.ok) {
      lineas = lineasDelPedido(order.body);
      if (!shipmentId) shipmentId = digits(order.body?.shipping?.id || '');
    }
  }
  const mensajes = await mlGet(http, `/post-purchase/v1/claims/${claim.id}/messages`, token);
  return {
    claim_id: String(claim.id),
    cuenta: account.nickname || String(account.seller_id),
    tipo: claim.type || null,
    etapa: claim.stage || null,
    estado_ml: claim.status || null,
    recurso: claim.resource || null,
    order_id: orderId || null,
    shipment_id: shipmentId || null,
    motivo_id: reasonId || null,
    motivo_codigo: reason.name || null,
    motivo_cliente: motivo.texto,
    categoria: motivo.categoria,
    resumen: mensajes.ok ? resumenDe(mensajes.body) : null,
    lineas,
    cantidad_reclamada: Number(claim.claimed_quantity) || null,
    fecha: claim.date_created || null,
    actualizado_ml: claim.last_updated || null,
    synced_at: new Date().toISOString(),
  };
}

/** Quién escaneó (preparó) cada envío: etq_escaneos de la base de conteo (la misma lectura pública que hace la app). */
export async function preparadores(http, envios = []) {
  const ids = [...new Set(envios.map(digits).filter(Boolean))];
  const out = new Map();
  for (let i = 0; i < ids.length; i += 80) {
    const url = `${CONTEO_URL}/rest/v1/etq_escaneos?select=envio,por,creado,deposito,estado,lineas&envio=in.(${ids.slice(i, i + 80).join(',')})&order=creado.asc`;
    try {
      const response = await http(url, { headers: { apikey: CONTEO_ANON, Authorization: `Bearer ${CONTEO_ANON}` }, signal: AbortSignal.timeout(12000) });
      if (!response.ok) continue;
      for (const row of await response.json()) if (!out.has(String(row.envio))) out.set(String(row.envio), { ...row, por: nombreOperario(row.por) });
    } catch { /* sin conteo: queda sin preparador y se reintenta la próxima vez */ }
  }
  return out;
}

const mismaFecha = (a, b) => (!a && !b) || (Boolean(a) && Boolean(b) && Date.parse(a) === Date.parse(b));
/** 11/12: el reclamo ya guardado no cambió en Mercado Libre (estado, etapa y última modificación). */
export function sinCambios(prev = {}, claim = {}) {
  return (prev.estado_ml || null) === (claim.status || null) && (prev.etapa || null) === (claim.stage || null) && mismaFecha(prev.actualizado_ml, claim.last_updated);
}

async function pool(items, size, job, deadline) {
  const queue = [...items];
  await Promise.all(Array.from({ length: size }, async () => {
    while (queue.length && Date.now() < deadline) await job(queue.shift());
  }));
}

/** Sincroniza: reclamos abiertos de cada cuenta + los que teníamos abiertos y ya cerró ML + preparador por envío. */
// 04/12 (QA): el 03/12 21:00 la tanda se cortó a los 60 s de Vercel (quedó «corriendo»). Con 50 s de margen no
// alcanzaba: después del tope todavía se buscan preparadores y se guarda fila por fila. Ahora 38 s, y las páginas de
// búsqueda también miran el tope (cada pedido a ML puede tardar hasta 12 s).
export const RECLAMOS_BUDGET_MS = 38000;

export async function sincronizarReclamos({ http, store, tokenFor, accounts, deadline = Date.now() + RECLAMOS_BUDGET_MS, diasCerrados = 30 }) {
  const known = new Map((await store.select('ml_reclamos?select=claim_id,estado_ml,etapa,actualizado_ml,order_id,cuenta,preparo,shipment_id,tipo&limit=5000')).filter((r) => r.tipo !== 'manual' && r.tipo !== 'mensaje').map((r) => [r.claim_id, r]));
  const motivos = new Map();
  const filas = []; const errores = []; const vistos = new Set(); const igual = [];
  for (const account of accounts) {
    if (Date.now() > deadline) break;
    const label = account.nickname || String(account.seller_id);
    let token;
    try { token = await tokenFor(account); } catch { errores.push(`${label}: sin acceso`); continue; }
    const abiertos = [];
    for (let offset = 0; offset < 200 && Date.now() < deadline; offset += 50) {
      const page = await mlGet(http, `/post-purchase/v1/claims/search?status=opened&sort=date_desc&limit=50&offset=${offset}`, token);
      if (!page.ok) { errores.push(`${label}: ML contestó ${page.status}${page.status === 403 ? ' (falta permiso de post-venta)' : ''}`); break; }
      abiertos.push(...list(page.body?.data));
      if (list(page.body?.data).length < 50) break;
    }
    // 02/12 (caso real): muchos reclamos ML los cierra en el día (15 de POLIPLAST entre el 29/11 y el 2/12). También se
    // traen los cerrados de los últimos `diasCerrados` días.
    const limite = new Date(Date.now() - diasCerrados * 86400000).toISOString();
    for (let offset = 0; offset < 150 && Date.now() < deadline; offset += 50) {
      const page = await mlGet(http, `/post-purchase/v1/claims/search?status=closed&sort=date_desc&limit=50&offset=${offset}`, token);
      if (!page.ok) break;
      const data = list(page.body?.data);
      const recientes = data.filter((c) => String(c.date_created || '') >= limite.slice(0, 10));
      abiertos.push(...recientes);
      if (data.length < 50 || recientes.length < data.length) break;
    }
    // Los que ya teníamos abiertos de esta cuenta y no vinieron: se pide el detalle para saber cómo cerraron.
    const ids = new Set(abiertos.map((c) => String(c.id)));
    const cerrados = [...known.values()].filter((r) => r.cuenta === label && r.estado_ml === 'opened' && !ids.has(r.claim_id)).slice(0, 25);
    const extra = [];
    await pool(cerrados, 4, async (r) => { const d = await mlGet(http, `/post-purchase/v1/claims/${r.claim_id}`, token); if (d.ok && d.body?.id) extra.push(d.body); }, deadline);
    await pool([...abiertos, ...extra], 4, async (claim) => {
      const id = String(claim.id);
      vistos.add(id);
      const prev = known.get(id);
      if (prev?.order_id) {
        // Ya armado: solo cambia el estado. 11/12 (consumo de Vercel): si no cambió nada, no se escribe (antes se
        // actualizaba fila por fila cada reclamo conocido y la tanda pasaba los 60 s).
        // Lo que no cambió se marca «visto» todo junto al final (un solo pedido a la base).
        if (sinCambios(prev, claim)) { igual.push(id); return; }
        filas.push({ claim_id: id, etapa: claim.stage || null, estado_ml: claim.status || null, actualizado_ml: claim.last_updated || null, synced_at: new Date().toISOString() });
        return;
      }
      try { filas.push(await armarReclamo(claim, { http, token, account, motivos })); } catch (error) { errores.push(`${label} ${id}: ${String(error?.message || error).slice(0, 60)}`); }
    }, deadline);
  }
  // Preparador: para los envíos sin preparador (el escaneo puede haber llegado después).
  const envios = new Map();
  for (const f of filas) if (f.shipment_id) envios.set(f.claim_id, f.shipment_id);
  for (const r of known.values()) if (!r.preparo && r.shipment_id && !envios.has(r.claim_id)) envios.set(r.claim_id, r.shipment_id);
  const quien = await preparadores(http, [...envios.values()]);
  const porId = new Map(filas.map((f) => [f.claim_id, f]));
  for (const [claimId, envio] of envios) {
    const scan = quien.get(String(envio));
    if (!scan) continue;
    const datos = { preparo: scan.por || null, preparado_at: scan.creado || null, deposito: scan.deposito || null };
    // 02/12: el SKU que se escaneó, contra el vendido (para «SKU mal cargado»)
    if (porId.get(claimId)?.lineas && Array.isArray(scan.lineas)) marcarEscaneado(porId.get(claimId).lineas, scan.lineas);
    if (porId.has(claimId)) Object.assign(porId.get(claimId), datos);
    else filas.push({ claim_id: claimId, ...datos });
  }
  for (let i = 0; i < igual.length; i += 150) {
    const ids = igual.slice(i, i + 150).filter((id) => !porId.has(id)).map(encodeURIComponent);
    if (ids.length) await store.update('ml_reclamos', `claim_id=in.(${ids.join(',')})`, { synced_at: new Date().toISOString() });
  }
  // PostgREST: todas las filas de un upsert tienen que tener las mismas columnas; se agrupan por forma.
  const grupos = new Map();
  for (const f of filas) { const k = Object.keys(f).sort().join(','); if (!grupos.has(k)) grupos.set(k, []); grupos.get(k).push(f); }
  for (const rows of grupos.values()) {
    // Una fila nueva sin datos de ML (solo preparador) no se inserta: se actualiza.
    // 11/12: las actualizaciones sueltas van de a 6 a la vez (antes una detrás de otra).
    if (!rows[0].cuenta && !rows[0].etapa) { await pool(rows, 6, (r) => store.update('ml_reclamos', `claim_id=eq.${r.claim_id}`, { preparo: r.preparo, preparado_at: r.preparado_at, deposito: r.deposito }), Infinity); continue; }
    if (!rows[0].cuenta) { await pool(rows, 6, (r) => { const { claim_id: id, ...cambios } = r; return store.update('ml_reclamos', `claim_id=eq.${id}`, cambios); }, Infinity); continue; }
    await store.upsert('ml_reclamos', rows);
  }
  return { ok: true, reclamos: vistos.size, nuevos: filas.filter((f) => f.cuenta).length, con_preparador: quien.size, errores };
}

async function correr(environment, http) {
  const store = db(environment, http);
  const accounts = await store.select('ml_accounts?select=*&order=nickname');
  const tokenFor = (account) => freshToken(account, environment, http, store);
  return sincronizarReclamos({ http, store, tokenFor, accounts });
}

/** Primer mensaje del comprador en la post-venta del pedido (sin marcarlo leído: Brenda lo sigue viendo como nuevo). */
export async function mensajeDelCliente(http, token, sellerId, packOrOrderId) {
  const r = await mlGet(http, `/messages/packs/${packOrOrderId}/sellers/${sellerId}?tag=post_sale&mark_as_read=false`, token);
  if (!r.ok) return null;
  const delCliente = list(r.body?.messages)
    .filter((m) => String(m?.from?.user_id || '') !== String(sellerId) && m?.text)
    .sort((a, b) => String(a?.message_date?.created || '').localeCompare(String(b?.message_date?.created || '')));
  if (!delCliente.length) return null;
  return delCliente.slice(0, 2).map((m) => String(m.text).replace(/\s+/g, ' ').trim()).join(' / ').slice(0, 320);
}

/** 02/12 (Felipe: «hubo un problema con este envío y no podemos saberlo»): un problema SIN reclamo de ML (lo avisa un
 *  comercial o el cliente escribió por mensajes). Se carga por número de envío: busca la cuenta, el pedido, los productos,
 *  el mensaje del cliente y quién lo preparó. Si en realidad hay un reclamo de ML, guarda ese. */
export async function cargarManual({ http, store, tokenFor, accounts, envio, quePaso = '', quien = '' }) {
  const id = digits(envio);
  if (id.length < 8) return { ok: false, error: 'Escribí el número de envío (el de la etiqueta).' };
  for (const account of accounts) {
    let token;
    try { token = await tokenFor(account); } catch { continue; }
    const items = await mlGet(http, `/shipments/${id}/items`, token);
    if (!items.ok) continue;
    const orderId = digits(list(items.body)[0]?.order_id || '');
    const motivos = new Map();
    if (orderId) {
      const claims = await mlGet(http, `/post-purchase/v1/claims/search?resource=order&resource_id=${orderId}`, token);
      const real = list(claims.body?.data)[0];
      if (real?.id) {
        const fila = await armarReclamo(real, { http, token, account, motivos });
        const scan = (await preparadores(http, [id])).get(id);
        if (scan) { Object.assign(fila, { preparo: scan.por || null, preparado_at: scan.creado || null, deposito: scan.deposito || null }); if (Array.isArray(scan.lineas)) marcarEscaneado(fila.lineas, scan.lineas); }
        if (quePaso) Object.assign(fila, { nota: String(quePaso).slice(0, 1000), revisado_por: quien || null, revisado_at: new Date().toISOString() });
        await store.upsert('ml_reclamos', [fila]);
        return { ok: true, claim_id: fila.claim_id, reclamo_ml: true };
      }
    }
    const order = orderId ? await mlGet(http, `/orders/${orderId}`, token) : { ok: false };
    const cliente = orderId ? await mensajeDelCliente(http, token, account.seller_id, digits(order.body?.pack_id) || orderId) : null;
    const scan = (await preparadores(http, [id])).get(id);
    const fila = {
      claim_id: `envio-${id}`,
      cuenta: account.nickname || String(account.seller_id),
      tipo: 'manual', etapa: null, estado_ml: null, recurso: 'shipment',
      order_id: orderId || null, shipment_id: id,
      motivo_id: null, motivo_codigo: null,
      motivo_cliente: String(quePaso || 'Problema avisado sin reclamo de Mercado Libre').replace(/\s+/g, ' ').trim().slice(0, 200),
      categoria: 'preparacion',
      resumen: cliente ? `Mensaje del cliente: ${cliente}` : null,
      lineas: marcarEscaneado(order.ok ? lineasDelPedido(order.body) : list(items.body).map((l) => ({ qty: Number(l.quantity) || 1, sku: null, titulo: String(l.description || '').slice(0, 120), variacion: null, item_id: l.item_id || null })), Array.isArray(scan?.lineas) ? scan.lineas : []),
      cantidad_reclamada: null,
      fecha: new Date().toISOString(),
      actualizado_ml: null,
      preparo: scan?.por || null, preparado_at: scan?.creado || null, deposito: scan?.deposito || null,
      estado: 'investigando', revisado_por: quien || null, revisado_at: new Date().toISOString(),
      synced_at: new Date().toISOString(),
    };
    await store.upsert('ml_reclamos', [fila]);
    return { ok: true, claim_id: fila.claim_id, reclamo_ml: false, con_mensaje: Boolean(cliente) };
  }
  return { ok: false, error: 'No encontré ese envío en ninguna de las cuentas de Mercado Libre.' };
}

/** Quién puede usar Reclamos desde el servidor (lo mismo que la base: puede_ver_reclamos). */
export async function puedeReclamos(caller = {}, { isAdmin = () => false, store = null } = {}) {
  const email = String(caller.email || '').toLowerCase();
  if (!email || isExpedicionEmail(email)) return false;
  if (isAdmin(email) || ['deposito', 'gerencia', 'admin'].includes(caller.crmRole)) return true;
  if (!store || !email.endsWith('@grupopoliplast.com.ar')) return false;
  const rows = await store.select(`module_access?select=allowed&email=eq.${encodeURIComponent(email)}&module=eq.etiquetas.reclamos&limit=1`).catch(() => []);
  return rows?.[0]?.allowed === true;
}

/** Acción de /api/admin-users: { action: 'ml-reclamos', op: 'sync' | 'manual' }. Administradores y Jefe de depósito. */
export async function mlReclamosAdmin(request, environment = process.env, http = fetch, { authenticate, isAdmin } = {}) {
  const caller = await authenticate(request, environment, http);
  if (!caller?.id) return { status: 401, body: { error: 'Sesión no autorizada.' } };
  // 02/12: además de admin y depósito, Gerencia y quien tenga Etiquetas → Reclamos habilitado (Brenda). Expedición nunca.
  if (!(await puedeReclamos(caller, { isAdmin, store: db(environment, http) }))) return { status: 403, body: { error: 'Reclamos: no está habilitado para tu cuenta.' } };
  if (!environment.ML_CLIENT_ID || !environment.ML_CLIENT_SECRET) return { status: 503, body: { error: 'Falta la conexión con Mercado Libre.' } };
  try {
    if (request.body?.op === 'manual') {
      const store = db(environment, http);
      const accounts = await store.select('ml_accounts?select=*&order=nickname');
      const tokenFor = (account) => freshToken(account, environment, http, store);
      const quien = String(caller.user_metadata?.full_name || caller.email || '').slice(0, 120);
      const out = await cargarManual({ http, store, tokenFor, accounts, envio: request.body?.envio, quePaso: String(request.body?.que_paso || '').slice(0, 1000), quien });
      return { status: out.ok ? 200 : 400, body: out };
    }
    if (request.body?.op === 'mensajes') {
      const store = db(environment, http);
      const accounts = await store.select('ml_accounts?select=*&order=nickname');
      const tokenFor = (account) => freshToken(account, environment, http, store);
      return { status: 200, body: await revisarMensajes({ http, store, tokenFor, accounts }) };
    }
    return { status: 200, body: await correr(environment, http) };
  } catch (error) {
    const msg = String(error?.message || error);
    return { status: /ml_reclamos/.test(msg) ? 503 : 502, body: { error: /ml_reclamos/.test(msg) ? 'Falta crear la tabla de reclamos en la base.' : `No se pudo actualizar: ${msg.slice(0, 160)}` } };
  }
}

/** Cron (dos veces por día): misma sincronización. */
export async function mlReclamosCron(request, environment = process.env, http = fetch) {
  const secret = environment.CRON_SECRET;
  if (!secret || !safeEqual(request.headers?.authorization || '', `Bearer ${secret}`)) return { status: 401, body: { error: 'No autorizado.' } };
  if (!environment.ML_CLIENT_ID || !environment.ML_CLIENT_SECRET) return { status: 200, body: { ok: true, skipped: 'sin claves de Mercado Libre' } };
  const result = await correr(environment, http);
  return { status: 200, body: { ...result, errores: result.errores.length } };
}

/** Cron de mensajes de post-venta (varias veces por día): crea los casos que llegan por mensajes, sin reclamo. */
export async function mlMensajesCron(request, environment = process.env, http = fetch) {
  const secret = environment.CRON_SECRET;
  if (!secret || !safeEqual(request.headers?.authorization || '', `Bearer ${secret}`)) return { status: 401, body: { error: 'No autorizado.' } };
  if (!environment.ML_CLIENT_ID || !environment.ML_CLIENT_SECRET) return { status: 200, body: { ok: true, skipped: 'sin claves de Mercado Libre' } };
  const store = db(environment, http);
  const accounts = await store.select('ml_accounts?select=*&order=nickname');
  const tokenFor = (account) => freshToken(account, environment, http, store);
  const out = await revisarMensajes({ http, store, tokenFor, accounts });
  return { status: 200, body: { ...out, errores: out.errores.length } };
}
