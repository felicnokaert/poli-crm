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
export const BUCKET = 'mastin-remitos';
export const ESTADOS = ['pendiente', 'preparacion', 'sale', 'salio'];
export const ESTADO_TEXTO = { pendiente: 'Pendiente', preparacion: 'En preparación', sale: 'Sale el día', salio: 'Salió' };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CLAVE = /^[A-Za-z0-9_-]{32,80}$/;
const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const RATE_LIMIT = 90; // pedidos por minuto
const hits = { bucket: 0, count: 0 };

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

async function leerLink(store) {
  const rows = await store.select(`crm_system_status?select=detail&key=eq.${LINK_KEY}`).catch(() => []);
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
  let link;
  try { link = await leerLink(store); } catch { return send(502, { ok: false, error: 'No se pudo leer. Probá de nuevo.' }); }
  const clave = request.headers?.['x-mastin-key'] || '';
  if (!claveValida(clave, link)) return send(401, { ok: false, error: 'Este link no es válido o fue cortado. Pedile uno nuevo a Poliplast.' });
  try {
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
  const link = await leerLink(store).catch(() => null);
  const estado = { activo: Boolean(link?.hash) && link?.activo !== false, creado_at: link?.creado_at || null, por: link?.por || null };
  if (op === 'link-estado') return { status: 200, body: { ok: true, link: estado } };
  if (!isAdmin(caller.email)) return { status: 403, body: { error: 'Solo un administrador crea o corta el link de MAS TIN.' } };
  if (op === 'link-nuevo') {
    const clave = nuevaClave();
    const detail = { hash: hashClave(clave), activo: true, creado_at: new Date().toISOString(), por: caller.email };
    await store.upsert('crm_system_status', [{ key: LINK_KEY, ok: true, last_run_at: detail.creado_at, detail }]);
    // La clave se devuelve UNA sola vez (no queda guardada en ningún lado).
    return { status: 200, body: { ok: true, clave, link: { activo: true, creado_at: detail.creado_at, por: caller.email } } };
  }
  if (op === 'link-cortar') {
    const detail = { activo: false, cortado_at: new Date().toISOString(), por: caller.email };
    await store.upsert('crm_system_status', [{ key: LINK_KEY, ok: true, last_run_at: detail.cortado_at, detail }]);
    return { status: 200, body: { ok: true, link: { activo: false, creado_at: null, por: caller.email } } };
  }
  return { status: 400, body: { error: 'Operación desconocida.' } };
}
