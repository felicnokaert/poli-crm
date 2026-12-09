// 7/12 (Felipe): remitos «por cuenta y orden de MAS-TIN». Nosotros los subimos en Entregas → MAS TIN y Abigail
// (MAS TIN, otra empresa) marca el estado y la fecha estimada de salida desde un LINK propio, sin usuario ni acceso a
// la app (public/mastin/). Nicolás no ve nada; al cliente le avisamos nosotros.
//
// El link lleva una clave larga en el # de la dirección (no viaja en los registros ni en el «Referer»). La base guarda
// solo el SHA-256 de la clave (crm_system_status key `mastin-link`): si se corta o se crea otra, la vieja deja de andar.
// Con la clave, el servidor (clave de servicio) SOLO lee mastin_remitos y cambia estado / fecha / nota. Nada más.
//
//  - Público: /api/mastin/<ruta> → /api/admin-users?mastin=<ruta> (vercel.json), clave en X-Mastin-Key.
//      GET  lista   → { ok, remitos: [...] } (últimos 90 días, sin archivados; PDF con link firmado de 10 min)
//      POST estado  { id, estado, fecha_estimada, nota } → { ok, remito }
//  - Interno (action 'mastin', sesión): op 'link-estado' (oficina) · 'link-nuevo' y 'link-cortar' (administradores).
import { createHash, randomBytes } from 'node:crypto';
import { serviceHeaders } from './corporate-auth.mjs';
import { db } from './mercadolibre.mjs';

export const LINK_KEY = 'mastin-link';
// 9/12: segundo link, de Nicolás (factura en Contabilium POLIOCHO 0003). Solo LEE los pedidos de MAS TIN.
export const LINKS = { abigail: 'mastin-link', nicolas: 'mastin-link-nicolas' };
export const quienDe = (valor) => (valor === 'nicolas' ? 'nicolas' : 'abigail');
export const BUCKET = 'mastin-remitos';
export const ESTADOS = ['pendiente', 'preparacion', 'sale', 'salio'];
export const ESTADO_TEXTO = { pendiente: 'Pendiente', preparacion: 'En preparación', sale: 'Sale el día', salio: 'Salió' };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CLAVE = /^[A-Za-z0-9_-]{32,80}$/;
const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const RATE_LIMIT = 90; // pedidos por minuto
const hits = { bucket: 0, count: 0 };

export const DOCS_KEY = 'mastin-docs';
const NUMERO = /^\d{4}-\d{8}$/;

/** Junta lo guardado de remito/LP con lo nuevo, validando. body: { tipo: 'remito'|'lp', numero?, cai?: { path, vence, nombre }, precios? }. */
export function mezclarDocs(actual = {}, body = {}, por = '') {
  const tipo = body.tipo === 'lp' ? 'lp' : body.tipo === 'remito' ? 'remito' : '';
  if (!tipo) return { error: 'Tipo inválido.' };
  const out = { ...actual, [tipo]: { ...(actual[tipo] || {}) } };
  const ahora = new Date().toISOString();
  if (body.numero !== undefined) {
    if (!NUMERO.test(String(body.numero))) return { error: 'El número tiene que ser como 0002-00001461.' };
    out[tipo].ultimo = String(body.numero);
    out[tipo].ultimo_at = ahora;
  }
  if (body.cai) {
    const path = String(body.cai.path || '');
    if (!/^cai\/[A-Za-z0-9._-]{1,120}$/.test(path)) return { error: 'Archivo del CAI inválido.' };
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(body.cai.vence || ''))) return { error: 'Poné la fecha de vencimiento del CAI.' };
    out[tipo].cai = { path, vence: body.cai.vence, nombre: String(body.cai.nombre || '').slice(0, 120), tipo: /\.pdf$/i.test(path) ? 'pdf' : /\.jpe?g$/i.test(path) ? 'jpg' : 'png', por, at: ahora };
  }
  if (body.precios && tipo === 'lp') {
    const precios = {};
    for (const [k, v] of Object.entries(body.precios)) {
      const n = Number(v);
      if (!/^[A-Z0-9-]{2,20}$/.test(k) || !(n > 0 && n < 100)) return { error: `Precio inválido para ${k}.` };
      precios[k] = n;
    }
    out.lp.precios = precios;
  }
  out.por = por; out.at = ahora;
  return { detail: out };
}

export const hashClave = (clave) => createHash('sha256').update(String(clave)).digest('hex');
export const nuevaClave = (bytes = randomBytes) => bytes(30).toString('base64url');

export function limitado(now = Date.now()) {
  const bucket = Math.floor(now / 60000);
  if (hits.bucket !== bucket) { hits.bucket = bucket; hits.count = 0; }
  hits.count += 1;
  return hits.count > RATE_LIMIT;
}

/** Compara la clave recibida con el hash guardado (sin cortar antes por el largo del texto). */
export function claveValida(clave, link) {
  if (!link?.hash || link.activo === false) return false;
  if (!CLAVE.test(String(clave || ''))) return false;
  const a = Buffer.from(hashClave(clave), 'hex');
  const b = Buffer.from(String(link.hash), 'hex');
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a[i] ^ b[i];
  return diff === 0;
}

/** Valida lo que manda Abigail. Devuelve { cambios } o { error }. */
export function limpiarCambio(body = {}, today = new Date().toISOString().slice(0, 10)) {
  const id = String(body.id || '');
  if (!UUID.test(id)) return { error: 'Remito inválido.' };
  const estado = String(body.estado || '');
  if (!ESTADOS.includes(estado)) return { error: 'Estado inválido.' };
  const fecha = body.fecha_estimada ? String(body.fecha_estimada) : '';
  if (fecha && !FECHA.test(fecha)) return { error: 'La fecha no es válida.' };
  if (fecha && fecha < '2026-01-01') return { error: 'La fecha no es válida.' };
  if (estado === 'sale' && !fecha) return { error: 'Poné el día en que sale.' };
  const nota = String(body.nota ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, 300);
  return {
    id,
    cambios: {
      estado,
      fecha_estimada: fecha || null,
      nota_mastin: nota,
      mastin_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    },
    today,
  };
}

const COLUMNAS_PEDIDO = 'id,numero,created_at,devolucion_pedida_at,devolucion_motivo,vendedor_nombre,cliente_nombre,cliente_cuit,renglones,descuento,destino,destino_texto,entrega,expreso,mail,nota,estado,factura_numero,factura_fecha';

/**
 * 9/12 (Felipe): Nicolás devuelve el pedido al comercial (para que lo edite) o lo edita él mismo antes de facturar.
 * Solo pedidos «para facturar». Editar: expreso, mail, nota, descuento y tambores de los productos que ya tiene
 * (los kilos por tambor salen del mismo renglón). Devuelve { cambios } o { error }.
 */
export function limpiarCambioPedido(body = {}, actual = {}) {
  const numero = Number(body.numero);
  if (!Number.isInteger(numero) || numero <= 0) return { error: 'Pedido inválido.' };
  const ahora = new Date().toISOString();
  if (body.accion === 'devolver') return { numero, cambios: { estado: 'devuelto', devuelto_at: ahora, updated_at: ahora } };
  if (body.accion !== 'editar') return { error: 'Acción inválida.' };
  const texto = (v, max) => String(v ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, max);
  const cambios = { editado_at: ahora, editado_por: 'Nicolás (link)', updated_at: ahora };
  if (body.expreso !== undefined) cambios.expreso = texto(body.expreso, 120);
  if (body.nota !== undefined) cambios.nota = texto(body.nota, 300);
  if (body.mail !== undefined) {
    const mail = texto(body.mail, 160).toLowerCase();
    if (mail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) return { error: 'El mail no es válido.' };
    cambios.mail = mail;
  }
  if (body.descuento !== undefined) {
    const d = Number(body.descuento);
    if (!Number.isFinite(d) || d < 0 || d > 50) return { error: 'El descuento tiene que ser de 0 a 50 %.' };
    cambios.descuento = d;
  }
  if (Array.isArray(body.tambores)) {
    const pedidos = new Map(body.tambores.map((t) => [String(t?.codigo || ''), Math.floor(Number(t?.tambores))]));
    const renglones = [];
    for (const r of Array.isArray(actual.renglones) ? actual.renglones : []) {
      const porTambor = Number(r.tambores) > 0 ? Number(r.kg) / Number(r.tambores) : 0;
      const n = pedidos.has(r.codigo) ? pedidos.get(r.codigo) : Number(r.tambores);
      if (!Number.isInteger(n) || n < 0 || n > 200) return { error: 'Cantidad de tambores inválida.' };
      if (!porTambor) { renglones.push(r); continue; }
      if (n > 0) renglones.push({ ...r, tambores: n, kg: Math.round(n * porTambor * 100) / 100, origen: `${n} tambor${n === 1 ? '' : 'es'}` });
    }
    if (!renglones.length) return { error: 'El pedido tiene que llevar al menos un tambor.' };
    cambios.renglones = renglones;
  }
  return { numero, cambios };
}

/** Lo que ve Nicolás de cada pedido: lo necesario para facturar (sin ids internos ni quién lo cargó). */
export function paraNicolas(row) {
  const renglones = (Array.isArray(row.renglones) ? row.renglones : []).map((r) => ({
    nombre: String(r?.nombre || r?.codigo || ''), codigo: String(r?.codigo || ''), kg: Number(r?.kg) || 0, tambores: Number(r?.tambores) || 0,
  }));
  const devolver = row.devolucion_pedida_at ? { pedida: row.devolucion_pedida_at, motivo: row.devolucion_motivo || '' } : null;
  return {
    numero: row.numero ?? null,
    fecha: row.created_at || null,
    devolver,
    expreso: row.expreso || '',
    entrega_tipo: row.entrega === 'retira' ? 'retira' : 'expreso',
    vendedor: row.vendedor_nombre || '',
    cliente: row.cliente_nombre || '',
    cuit: row.cliente_cuit || '',
    renglones,
    descuento: Number(row.descuento) || 0,
    destino: row.destino === 'otro' ? (row.destino_texto || 'Otro') : row.destino === 'villa-dominico' ? 'Villa Domínico' : 'Al cliente',
    entrega: row.entrega === 'retira' ? 'Retira el cliente' : (row.expreso ? `Expreso ${row.expreso}` : 'Expreso a confirmar'),
    mail: row.mail || '',
    nota: row.nota || '',
    estado: row.estado === 'facturado' ? 'facturado' : 'para-facturar',
    factura: row.factura_numero || '',
    factura_fecha: row.factura_fecha || null,
  };
}

const COLUMNAS = 'id,numero,fecha,cliente,localidad,transporte,sistemas,pdf_path,estado,fecha_estimada,nota_mastin,mastin_at,created_at';

/** Lo que ve Abigail: sin quién lo cargó ni datos internos. */
export function paraMastin(row, pdfUrl = null) {
  return {
    id: row.id,
    numero: row.numero || '',
    fecha: row.fecha || null,
    cliente: row.cliente || '',
    localidad: row.localidad || '',
    transporte: row.transporte || '',
    sistemas: row.sistemas || '',
    estado: ESTADOS.includes(row.estado) ? row.estado : 'pendiente',
    fecha_estimada: row.fecha_estimada || null,
    nota: row.nota_mastin || '',
    actualizado: row.mastin_at || null,
    pdf: pdfUrl,
  };
}

async function leerLink(store, quien = 'abigail') {
  const rows = await store.select(`crm_system_status?select=detail&key=eq.${LINKS[quienDe(quien)]}`).catch(() => []);
  return rows?.[0]?.detail || null;
}

async function firmar(environment, http, path) {
  if (!path) return null;
  try {
    const encoded = String(path).split('/').map(encodeURIComponent).join('/');
    const res = await http(`${environment.SUPABASE_URL}/storage/v1/object/sign/${BUCKET}/${encoded}`, { method: 'POST', headers: serviceHeaders(environment, { 'Content-Type': 'application/json' }), body: JSON.stringify({ expiresIn: 600 }) });
    if (!res.ok) return null;
    const body = await res.json();
    const signed = body?.signedURL || body?.signedUrl;
    return signed ? `${environment.SUPABASE_URL}/storage/v1${signed.startsWith('/') ? '' : '/'}${signed}` : null;
  } catch {
    return null;
  }
}

function setHeaders(response) {
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('X-Robots-Tag', 'noindex, nofollow');
}

/** Link de Abigail (sin sesión). */
export async function mastinPublicHandler(request, response, environment = process.env, http = fetch, now = Date.now) {
  setHeaders(response);
  const route = String(request.query?.mastin || '');
  const send = (status, body) => response.status(status).json(body);
  if (limitado(now())) return send(429, { ok: false, error: 'Demasiados pedidos. Esperá un minuto.' });
  const store = db(environment, http);
  const quien = ['pedidos', 'pedido-cambio'].includes(route) ? 'nicolas' : 'abigail';
  let link;
  try { link = await leerLink(store, quien); } catch { return send(502, { ok: false, error: 'No se pudo leer. Probá de nuevo.' }); }
  const clave = request.headers?.['x-mastin-key'] || '';
  if (!claveValida(clave, link)) return send(401, { ok: false, error: 'Este link no es válido o fue cortado. Pedile uno nuevo a Poliplast.' });
  try {
    if (route === 'pedidos' && request.method === 'GET') {
      // Para facturar (todos) y lo facturado en los últimos 14 días. Los cancelados no se muestran.
      const desde = new Date(now() - 14 * 86400000).toISOString();
      const [abiertos, hechos] = await Promise.all([
        store.select(`mastin_pedidos?select=${COLUMNAS_PEDIDO}&estado=eq.para-facturar&order=created_at.asc&limit=200`),
        store.select(`mastin_pedidos?select=${COLUMNAS_PEDIDO}&estado=eq.facturado&factura_at=gte.${encodeURIComponent(desde)}&order=factura_at.desc&limit=100`),
      ]);
      return send(200, { ok: true, pedidos: [...abiertos, ...hechos].map(paraNicolas) });
    }
    if (route === 'pedido-cambio' && request.method === 'POST') {
      const body = typeof request.body === 'string' ? JSON.parse(request.body || '{}') : (request.body || {});
      const numero = Number(body.numero);
      if (!Number.isInteger(numero) || numero <= 0) return send(400, { ok: false, error: 'Pedido inválido.' });
      const [actual] = await store.select(`mastin_pedidos?select=${COLUMNAS_PEDIDO}&numero=eq.${numero}&limit=1`);
      if (!actual) return send(404, { ok: false, error: 'No encontré ese pedido.' });
      if (actual.estado !== 'para-facturar') return send(409, { ok: false, error: 'Ese pedido ya no está para facturar.' });
      const { cambios, error } = limpiarCambioPedido(body, actual);
      if (error) return send(400, { ok: false, error });
      const res = await http(`${environment.SUPABASE_URL}/rest/v1/mastin_pedidos?numero=eq.${numero}&estado=eq.para-facturar`, {
        method: 'PATCH',
        headers: serviceHeaders(environment, { 'Content-Type': 'application/json', Prefer: 'return=representation' }),
        body: JSON.stringify(cambios),
      });
      if (!res.ok) return send(502, { ok: false, error: 'No se pudo guardar. Probá de nuevo.' });
      const [row] = await res.json();
      if (!row) return send(409, { ok: false, error: 'Ese pedido ya no está para facturar.' });
      return send(200, { ok: true, pedido: paraNicolas(row) });
    }
    if (route === 'lista' && request.method === 'GET') {
      const desde = new Date(now() - 90 * 86400000).toISOString();
      const rows = await store.select(`mastin_remitos?select=${COLUMNAS}&archivado=eq.false&created_at=gte.${encodeURIComponent(desde)}&order=created_at.desc&limit=200`);
      const remitos = await Promise.all(rows.map(async (row) => paraMastin(row, await firmar(environment, http, row.pdf_path))));
      return send(200, { ok: true, remitos });
    }
    if (route === 'estado' && request.method === 'POST') {
      const body = typeof request.body === 'string' ? JSON.parse(request.body || '{}') : (request.body || {});
      const { id, cambios, error } = limpiarCambio(body);
      if (error) return send(400, { ok: false, error });
      const res = await http(`${environment.SUPABASE_URL}/rest/v1/mastin_remitos?id=eq.${id}&archivado=eq.false`, {
        method: 'PATCH',
        headers: serviceHeaders(environment, { 'Content-Type': 'application/json', Prefer: 'return=representation' }),
        body: JSON.stringify(cambios),
      });
      if (!res.ok) return send(502, { ok: false, error: 'No se pudo guardar. Probá de nuevo.' });
      const [row] = await res.json();
      if (!row) return send(404, { ok: false, error: 'Ese remito ya no está en la lista.' });
      return send(200, { ok: true, remito: paraMastin(row) });
    }
    return send(404, { ok: false, error: 'Ruta desconocida.' });
  } catch {
    return send(502, { ok: false, error: 'No se pudo completar. Probá de nuevo.' });
  }
}

/** Administración del link desde la app (con sesión). */
export async function mastinAdmin(request, environment = process.env, http = fetch, { authenticate, isAdmin } = {}) {
  const caller = await authenticate(request, environment, http);
  if (!caller?.id) return { status: 401, body: { error: 'Sesión no autorizada.' } };
  const store = db(environment, http);
  const op = request.body?.op || 'link-estado';
  const quien = quienDe(request.body?.quien);
  const key = LINKS[quien];
  const link = await leerLink(store, quien).catch(() => null);
  const estado = { activo: Boolean(link?.hash) && link?.activo !== false, creado_at: link?.creado_at || null, por: link?.por || null };
  if (op === 'link-estado') return { status: 200, body: { ok: true, link: estado } };
  if (op === 'docs-guardar') {
    // 9/12: remito y LP armados en la app: último número usado de cada talonario, CAI (archivo + vencimiento) y
    // precios de rendición cambiados. Lo lee la oficina (crm_system_status 'mastin-docs'); escribe el servidor.
    const rows = await store.select(`crm_system_status?select=detail&key=eq.${DOCS_KEY}`).catch(() => []);
    const { detail, error } = mezclarDocs(rows?.[0]?.detail || {}, request.body || {}, caller.email);
    if (error) return { status: 400, body: { error } };
    await store.upsert('crm_system_status', [{ key: DOCS_KEY, ok: true, last_run_at: new Date().toISOString(), detail }]);
    return { status: 200, body: { ok: true, docs: detail } };
  }
  if (!isAdmin(caller.email)) return { status: 403, body: { error: 'Solo un administrador crea o corta los links de MAS TIN.' } };
  if (op === 'link-nuevo') {
    const clave = nuevaClave();
    const detail = { hash: hashClave(clave), activo: true, creado_at: new Date().toISOString(), por: caller.email };
    await store.upsert('crm_system_status', [{ key, ok: true, last_run_at: detail.creado_at, detail }]);
    // La clave se devuelve UNA sola vez (no queda guardada en ningún lado).
    return { status: 200, body: { ok: true, clave, link: { activo: true, creado_at: detail.creado_at, por: caller.email } } };
  }
  if (op === 'link-cortar') {
    const detail = { activo: false, cortado_at: new Date().toISOString(), por: caller.email };
    await store.upsert('crm_system_status', [{ key, ok: true, last_run_at: detail.cortado_at, detail }]);
    return { status: 200, body: { ok: true, link: { activo: false, creado_at: null, por: caller.email } } };
  }
  return { status: 400, body: { error: 'Operación desconocida.' } };
}
