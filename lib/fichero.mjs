// 03/12 (Felipe): FICHERO «a tiempo real». El servidor lee SOLO la hoja «Fichajes» de la planilla del fichero
// (se busca por ID de archivo y de hoja, así no depende del nombre: Felipe la va a renombrar)
// con una cuenta de servicio de Google (solo lectura de hojas de cálculo) y la copia en equipo_fichajes.
// La hoja «Usuarios» (PIN y descriptor de rostro) NUNCA se pide: el rango está fijo en «Fichajes!A2:I».
// Credenciales (Vercel, nunca en el navegador ni en el chat): GOOGLE_SA_JSON (el archivo JSON de la cuenta de servicio)
// o GOOGLE_SA_EMAIL + GOOGLE_SA_PRIVATE_KEY. El archivo se comparte con el mail de la cuenta de servicio como «Lector».
import { createSign } from 'node:crypto';
import { db } from './mercadolibre.mjs';
import { authenticatedCorporateUser } from './corporate-auth.mjs';
import { filasFichajes } from '../src/fichero.mjs';

export const FICHERO_SHEET_ID = '1zZxRP_M42EivMfPWHJnQBXtvuwMymzA61CKKc5DOtC0';
export const FICHERO_RANGE = 'Fichajes!A2:I';
export const FICHERO_GID = 907255390; // la hoja «Fichajes» (si le cambian el nombre, se sigue encontrando por este id)
const COLUMNAS = 'A2:I';
const NUNCA = /usuarios/i; // la hoja con PIN y rostro: nunca se lee
export const RRHH_OWNER = 'felipe@grupopoliplast.com.ar';
const SCOPE = 'https://www.googleapis.com/auth/spreadsheets.readonly';
const STATUS_KEY = 'fichero';
const DIAS = 45; // lo que se vuelve a copiar en cada pasada (la primera vez, todo)

const b64url = (value) => Buffer.from(value).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');

/** { email, key } de la cuenta de servicio, o null si falta. Nunca devuelve ni registra la clave en errores. */
export function serviceAccount(environment = process.env) {
  try {
    if (environment.GOOGLE_SA_JSON) {
      const json = JSON.parse(environment.GOOGLE_SA_JSON);
      if (json.client_email && json.private_key) return { email: json.client_email, key: json.private_key };
    }
  } catch { /* JSON mal pegado: se informa como «falta» */ }
  if (environment.GOOGLE_SA_EMAIL && environment.GOOGLE_SA_PRIVATE_KEY) return { email: environment.GOOGLE_SA_EMAIL, key: String(environment.GOOGLE_SA_PRIVATE_KEY).replace(/\\n/g, '\n') };
  return null;
}

/** Token de acceso de Google (JWT firmado con la clave de la cuenta de servicio, válido 1 hora). */
export async function googleToken(account, http = fetch, now = Date.now()) {
  const iat = Math.floor(now / 1000);
  const head = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = b64url(JSON.stringify({ iss: account.email, scope: SCOPE, aud: 'https://oauth2.googleapis.com/token', iat, exp: iat + 3600 }));
  const signer = createSign('RSA-SHA256');
  signer.update(`${head}.${claims}`);
  const assertion = `${head}.${claims}.${b64url(signer.sign(account.key))}`;
  const response = await http('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }) });
  const body = await response.json().catch(() => ({}));
  if (!response.ok || !body.access_token) throw new Error(`Google no dio acceso (${response.status}${body.error ? `: ${body.error}` : ''}).`);
  return body.access_token;
}

/** Nombre actual de la hoja de fichajes (por su id). Solo pide los nombres de las hojas, ningún dato. */
export async function rangoFichajes(token, http = fetch, sheetId = FICHERO_SHEET_ID, gid = FICHERO_GID) {
  try {
    const url = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(sheetId)}?fields=${encodeURIComponent('sheets.properties(sheetId,title)')}`;
    const response = await http(url, { headers: { Authorization: `Bearer ${token}` } });
    if (response.ok) {
      const body = await response.json();
      const title = (body.sheets || []).map((x) => x.properties || {}).find((p) => Number(p.sheetId) === Number(gid))?.title;
      if (title && !NUNCA.test(title)) return `'${String(title).replace(/'/g, "''")}'!${COLUMNAS}`;
    }
  } catch { /* sigue con el nombre de siempre */ }
  return FICHERO_RANGE;
}

/** Lee la hoja Fichajes (solo ese rango). */
export async function leerFichajes(token, http = fetch, sheetId = FICHERO_SHEET_ID, range = FICHERO_RANGE) {
  if (NUNCA.test(range)) throw new Error('Rango no permitido.');
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(sheetId)}/values/${encodeURIComponent(range)}?valueRenderOption=FORMATTED_VALUE&dateTimeRenderOption=FORMATTED_STRING`;
  const response = await http(url, { headers: { Authorization: `Bearer ${token}` } });
  if (response.status === 403 || response.status === 404) throw new Error(`La cuenta de servicio no puede abrir el archivo (${response.status}): compartilo con ella como «Lector».`);
  if (!response.ok) throw new Error(`Google Sheets respondió ${response.status}.`);
  const body = await response.json();
  return Array.isArray(body.values) ? body.values : [];
}

async function anotar(store, ok, detail) {
  await store.upsert('crm_system_status', [{ key: STATUS_KEY, last_run_at: new Date().toISOString(), ok, detail }]).catch(() => null);
}

/** Copia la hoja en equipo_fichajes. Devuelve { ok, filas, copiadas } o { ok:false, falta | error }. */
export async function syncFichero(environment = process.env, http = fetch, store = db(environment, http), now = Date.now()) {
  const account = serviceAccount(environment);
  if (!account) {
    const body = { ok: false, falta: 'credenciales', error: 'Falta cargar en Vercel la cuenta de servicio de Google (GOOGLE_SA_JSON).' };
    await anotar(store, false, body);
    return body;
  }
  try {
    const token = await googleToken(account, http, now);
    const sheetId = environment.FICHERO_SHEET_ID || FICHERO_SHEET_ID;
    const range = await rangoFichajes(token, http, sheetId);
    const filas = filasFichajes(await leerFichajes(token, http, sheetId, range));
    const hay = await store.select('equipo_fichajes?select=id&limit=1').catch(() => []);
    const desde = new Date(now - DIAS * 86400000).toISOString().slice(0, 10);
    const copiar = (hay.length ? filas.filter((f) => f.fecha >= desde) : filas).map((f) => ({ ...f, synced_at: new Date(now).toISOString() }));
    for (let i = 0; i < copiar.length; i += 500) await store.upsert('equipo_fichajes', copiar.slice(i, i + 500));
    const body = { ok: true, filas: filas.length, copiadas: copiar.length, cuenta: account.email };
    await anotar(store, true, body);
    return body;
  } catch (error) {
    const body = { ok: false, error: String(error?.message || error).slice(0, 300) };
    await anotar(store, false, body);
    return body;
  }
}

/** ¿Se lo tildaron en «Qué ve»? 03/12: el Fichero es la pestaña RRHH → Fichero (module_access rrhh.fichero = true).
 *  Hasta aplicar la migración 20261203_rrhh_fichero_pestana.sql sigue valiendo el tilde viejo «fichero» (si no hay uno nuevo). */
export async function ficheroTildado(email = '', store) {
  const mine = String(email || '').toLowerCase();
  if (!mine) return false;
  const rows = await store.select(`module_access?select=module,allowed&module=in.(fichero,rrhh.fichero)&email=eq.${encodeURIComponent(mine)}`).catch(() => []);
  const nuevo = (rows || []).find((row) => row.module === 'rrhh.fichero');
  if (nuevo) return nuevo.allowed === true;
  return (rows || []).some((row) => row.module === 'fichero' && row.allowed === true);
}

/** ¿Puede ver el Fichero? Felipe o a quien se lo tildaron. 03/12 (Felipe: «que lo tengan habilitado Felipe y Diego
 *  nomás»): los lectores de RRHH ya NO lo ven solos. */
export async function puedeVerFichero(email = '', store) {
  const mine = String(email || '').toLowerCase();
  if (!mine) return false;
  if (mine === RRHH_OWNER) return true;
  return ficheroTildado(mine, store);
}

// Pantalla (RRHH → Fichero): op 'status' (cuándo se copió por última vez) y 'sync' (copiar ahora; si pasó menos de
// 2 minutos de la última, no vuelve a pedir a Google). Solo Felipe y a quien se lo tildaron.
export async function ficheroAdmin(request, environment = process.env, http = fetch) {
  const caller = await authenticatedCorporateUser(request, environment, http);
  if (!caller?.id) return { status: 401, body: { error: 'Sesión no autorizada.' } };
  const store = db(environment, http);
  if (!(await puedeVerFichero(caller.email, store))) return { status: 403, body: { error: 'El Fichero lo ven Felipe y a quien él se lo habilite en «Qué ve» (RRHH → Fichero).' } };
  const [estado] = await store.select(`crm_system_status?select=last_run_at,ok,detail&key=eq.${STATUS_KEY}`).catch(() => []);
  const op = request.body?.op || 'status';
  if (op === 'sync') {
    const fresco = estado?.ok && Date.now() - Date.parse(estado.last_run_at || 0) < 2 * 60000;
    if (fresco && !request.body?.force) return { status: 200, body: { ok: true, skipped: 'recién copiado', last_run_at: estado.last_run_at } };
    const body = await syncFichero(environment, http, store);
    return { status: 200, body: { ...body, last_run_at: new Date().toISOString() } };
  }
  return { status: 200, body: { ok: Boolean(estado?.ok), last_run_at: estado?.last_run_at || null, detail: estado?.detail || null, configurado: Boolean(serviceAccount(environment)) } };
}

// Reloj de la base (pg_cron cada 5 min, lun–sáb de 6 a 21 h argentinas).
export async function ficheroCron(_request, environment = process.env, http = fetch) {
  const body = await syncFichero(environment, http);
  // Sin credenciales no es una falla del reloj: queda «sin configurar» en el panel.
  return { status: 200, body: body.falta ? { ok: true, skipped: 'sin cuenta de servicio' } : body };
}
