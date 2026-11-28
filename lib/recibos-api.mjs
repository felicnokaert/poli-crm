// Recibos dentro de Poliplast App (28/11, Felipe: «todo tiene que ser parte de Poliplast App»): el servidor de la app
// lee la API v1 de PoliRecibos (solo lectura: resumen, cheques, cajas, pagos) con la clave RECIBOS_API_KEY (o
// RECIBOS_API_KEY_NEXT para rotarla). La clave nunca llega al navegador. Solo pueden leer administradores y quien
// tenga un rol con el módulo «recibos» (y no se lo hayan quitado).
import { scopeFor } from './assistant-scope.mjs';
import { roleAllows } from '../src/poliplast-app-plan.mjs';

export const RECIBOS_API = 'https://poli-recibos.vercel.app/api/v1';
const VIEWS = {
  resumen: ['desde', 'hasta'],
  cheques: ['estado'],
  cajas: [],
  pagos: ['estado', 'desde', 'hasta', 'page', 'pageSize'],
};
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export function recibosQuery(view, params = {}) {
  const allowed = VIEWS[view];
  if (!allowed) return null;
  const query = new URLSearchParams();
  for (const key of allowed) {
    const value = params[key];
    if (value == null || value === '') continue;
    const text = String(value).slice(0, 40);
    if ((key === 'desde' || key === 'hasta') && !DATE.test(text)) continue;
    if ((key === 'page' || key === 'pageSize') && !/^\d{1,4}$/.test(text)) continue;
    if ((key === 'estado') && !/^[a-z_]{1,30}$/.test(text)) continue;
    query.set(key, text);
  }
  const qs = query.toString();
  return `${RECIBOS_API}/${view}${qs ? `?${qs}` : ''}`;
}

export function canReadRecibos(scope) {
  if (!scope) return false;
  if (scope.admin) return true;
  if (!scope.known || scope.denied.has('recibos')) return false;
  return Boolean(scope.role) && roleAllows(scope.role, 'recibos');
}

export async function recibosAdmin(request, environment = process.env, http = fetch, { authenticate, scope = scopeFor } = {}) {
  const caller = await authenticate(request, environment, http);
  if (!caller?.id) return { status: 401, body: { error: 'Sesión no autorizada.' } };
  if (!canReadRecibos(await scope(caller.email, environment, http))) return { status: 403, body: { error: 'Tu usuario no tiene el módulo Recibos.' } };
  const url = recibosQuery(String(request.body?.view || ''), request.body?.params || {});
  if (!url) return { status: 400, body: { error: 'Vista desconocida.' } };
  const keys = [environment.RECIBOS_API_KEY, environment.RECIBOS_API_KEY_NEXT].filter(Boolean);
  if (!keys.length) return { status: 503, body: { error: 'Falta cargar la clave de Recibos (RECIBOS_API_KEY) en Vercel.', code: 'sin_clave' } };
  let last = null;
  for (const key of keys) {
    try {
      const response = await http(url, { headers: { 'X-Api-Key': key, Accept: 'application/json' }, signal: AbortSignal.timeout(20000) });
      const data = await response.json().catch(() => null);
      if (response.status === 401 && keys.length > 1 && key !== keys[keys.length - 1]) { last = data; continue; }
      if (!response.ok) return { status: response.status === 401 ? 502 : response.status, body: { error: data?.error?.mensaje || `Recibos respondió ${response.status}.`, code: data?.error?.codigo || 'recibos' } };
      return { status: 200, body: { ok: true, data } };
    } catch (error) {
      last = { error: { mensaje: String(error?.message || error) } };
    }
  }
  return { status: 502, body: { error: `No se pudo leer Recibos: ${last?.error?.mensaje || 'sin respuesta'}.` } };
}
