// Carga pública de comprobantes por enlace (03/12, portado de /cargar/<token> de PoliRecibos, Felipe: «todo en la app»).
// La página es public/subir.html (app.grupopoliplast.com.ar/subir?t=<token>): un cliente o vendedor sin usuario sube la foto o
// el PDF del pago. /api/cobros-carga se reescribe a /api/admin-users?carga=1 (vercel.json).
//  - GET  ?t=<token>                → { ok, nombre } si el enlace sirve (activo, sin vencer, tipo «carga»).
//  - POST { t, quien, name, mime, file (base64) } → la app lo lee con IA (recibosLeer → lib/recibos-lector.mjs) y
//    el pago queda en «Por revisar» con el enlace y quién lo subió. No devuelve datos del pago (solo «recibido»).
// La base se toca con la clave de servicio SOLO para: validar el token, anotar enlace_id/subido_por del pago recién
// creado y el último uso del enlace. Los enlaces se crean y desactivan en Cobros → Enlaces de carga (con la sesión).
import { serviceHeaders } from './corporate-auth.mjs';
import { recibosLeer } from './recibos-api.mjs';

export const TOKEN = /^[A-Za-z0-9_-]{20,64}$/;
const RATE_LIMIT = 20; // archivos por minuto por enlace
const hits = new Map();

export function limitado(token, now = Date.now()) {
  const bucket = Math.floor(now / 60000);
  const entry = hits.get(token);
  const count = entry?.bucket === bucket ? entry.count + 1 : 1;
  hits.set(token, { bucket, count });
  return count > RATE_LIMIT;
}

const recibosHeaders = (environment, extra = {}) => serviceHeaders(environment, { 'Accept-Profile': 'recibos', 'Content-Profile': 'recibos', ...extra });

/** El enlace sirve si existe, está activo, es de carga y no venció. */
export function enlaceSirve(enlace, now = Date.now()) {
  if (!enlace || enlace.activo === false) return false;
  if ((enlace.tipo || 'carga') !== 'carga') return false;
  if (enlace.vence_at && Date.parse(enlace.vence_at) < now) return false;
  return true;
}

async function buscarEnlace(token, environment, http) {
  if (!TOKEN.test(String(token || ''))) return null;
  const res = await http(`${environment.SUPABASE_URL}/rest/v1/enlaces_carga?select=id,nombre,activo,tipo,vence_at&token=eq.${encodeURIComponent(token)}&limit=1`, { headers: recibosHeaders(environment) });
  if (!res.ok) throw new Error(`base (${res.status})`);
  const [enlace] = await res.json();
  return enlace || null;
}

async function patch(environment, http, path, row) {
  try {
    await http(`${environment.SUPABASE_URL}/rest/v1/${path}`, { method: 'PATCH', headers: recibosHeaders(environment, { 'Content-Type': 'application/json', Prefer: 'return=minimal' }), body: JSON.stringify(row) });
  } catch { /* informativo: el comprobante ya quedó cargado */ }
}

export async function cargaPublica(request, environment = process.env, http = fetch, { now = Date.now } = {}) {
  // 11/12 (Felipe: «el cliente no lo va a usar nunca, tenemos 5000 clientes, sacalo»): la carga por enlace queda APAGADA.
  // La tabla enlaces_carga no se borra; se vuelve a prender con COBROS_CARGA_PUBLICA=1 en Vercel.
  if (environment.COBROS_CARGA_PUBLICA !== '1') return { status: 410, body: { ok: false, aviso: 'La carga de comprobantes por enlace ya no se usa. Mandale el comprobante a tu contacto de Poliplast por WhatsApp o mail.' } };
  if (!environment.SUPABASE_URL || !environment.SUPABASE_SERVICE_ROLE_KEY) return { status: 503, body: { ok: false, aviso: 'La carga por enlace no está configurada.' } };
  const token = String(request.method === 'GET' ? request.query?.t || '' : request.body?.t || '');
  let enlace;
  try { enlace = await buscarEnlace(token, environment, http); } catch { return { status: 502, body: { ok: false, aviso: 'No se pudo verificar el enlace. Probá en un rato.' } }; }
  if (!enlaceSirve(enlace, now())) return { status: 404, body: { ok: false, aviso: 'Este enlace no es válido, venció o fue desactivado. Pedile uno nuevo a Poliplast.' } };
  if (request.method === 'GET') return { status: 200, body: { ok: true, nombre: enlace.nombre } };
  if (request.method !== 'POST') return { status: 405, body: { ok: false, aviso: 'Método no permitido.' } };
  if (limitado(token, now())) return { status: 429, body: { ok: false, aviso: 'Muchos archivos seguidos: esperá un minuto.' } };
  const quien = String(request.body?.quien || '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 60) || enlace.nombre;
  const leido = await recibosLeer({ body: { mime: request.body?.mime, file: request.body?.file, name: request.body?.name, origen: 'enlace' } }, environment, http);
  if (leido.status !== 200) return { status: leido.status, body: { ok: false, aviso: leido.body?.error || 'No se pudo cargar el comprobante.' } };
  const pagoId = leido.body?.pago_id;
  const ahora = new Date(now()).toISOString();
  if (pagoId && /^[0-9a-f-]{36}$/i.test(pagoId) && !leido.body?.archivo_repetido) {
    await patch(environment, http, `pagos?id=eq.${pagoId}&enlace_id=is.null`, { enlace_id: enlace.id, subido_por: quien, origen: 'enlace' });
  }
  await patch(environment, http, `enlaces_carga?id=eq.${enlace.id}`, { ultimo_uso: ahora });
  return { status: 200, body: { ok: true, repetido: !!leido.body?.archivo_repetido, posible_duplicado: !!leido.body?.posible_duplicado } };
}

export async function cargaHandler(request, response, environment = process.env, http = fetch) {
  response.setHeader?.('Cache-Control', 'no-store');
  response.setHeader?.('X-Robots-Tag', 'noindex');
  const result = await cargaPublica(request, environment, http);
  return response.status(result.status).json(result.body);
}
