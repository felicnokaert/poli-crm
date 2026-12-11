// Contabilium (21/10): prueba la conexión de las 3 empresas y copia sus comprobantes al CRM (solo lectura:
// nunca crea, cambia ni borra nada en Contabilium). Las claves viven en Vercel
// (CONTABILIUM_<EMPRESA>_CLIENT_ID / _CLIENT_SECRET) y nunca salen del servidor. Solo Felipe.
//
// Sincronización con memoria (tabla contabilium_sync): el historial se trae desde HISTORY_START hacia hoy
// (21/10: todo el historial de las ventas directas; lo de Mercado Libre/Mercado Pago no se guarda: ya está
// en su panel y son miles de compradores sueltos. Lo que sirve son los clientes directos, fijos o por cantidad)
// en tramos de fechas (máx. 92 días; si un tramo trae demasiados se achica), guardando tramo y página en
// cada paso. Así cada pasada (botón o cron diario) sigue donde quedó. Con el historial completo, cada
// pasada vuelve a leer la última semana (notas de crédito, saldos que cambian) y lo nuevo.
import { authenticatedCorporateUser, serviceHeaders } from './corporate-auth.mjs';
import { isAdminEmail } from './admin-users.mjs';
import { safeEqual } from './safe-equal.mjs';

const API = 'https://rest.contabilium.com';
export const CONTABILIUM_COMPANIES = [
  { key: 'POLIPLAST', name: 'Poliuretano y Plástico Proyectado (POLIPLAST)' },
  { key: 'COMARG', name: 'Foam Factory Latam (COMARG)' },
  { key: 'FOAMFACTORY', name: 'David Alejandro Benosilio (FOAM FACTORY)' },
  { key: 'POLIOCHO', name: 'POLIOCHO (aplicadores)' },
];

async function errorText(response) {
  const body = await response.json().catch(() => null);
  return body?.error_description || body?.Message || body?.message || body?.error || `HTTP ${response.status}`;
}

export function companyCredentials(environment, key) {
  const id = environment[`CONTABILIUM_${key}_CLIENT_ID`];
  const secret = environment[`CONTABILIUM_${key}_CLIENT_SECRET`];
  return id && secret ? { id, secret } : null;
}

async function token(credentials, http) {
  const response = await http(`${API}/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: new URLSearchParams({ grant_type: 'client_credentials', client_id: credentials.id, client_secret: credentials.secret }).toString(),
  });
  if (!response.ok) throw new Error(`no aceptó las claves (${await errorText(response)})`);
  const body = await response.json();
  if (!body?.access_token) throw new Error('no devolvió un token');
  return body.access_token;
}

/** Sesión de solo lectura con las claves de esa empresa: get(path) (lo usa el diagnóstico de Cobros). */
export async function contabiliumSession(companyKey, environment, http) {
  const credentials = companyCredentials(environment, companyKey);
  if (!credentials) throw new Error(`faltan las claves de ${companyKey} en Vercel`);
  const accessToken = await token(credentials, http);
  return {
    async get(path) {
      const response = await http(`${API}${path}`, { headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' }, signal: AbortSignal.timeout(REQUEST_TIMEOUT) });
      if (!response.ok) throw new Error(`${path.split('?')[0]}: ${await errorText(response)}`);
      return response.json();
    },
  };
}

/**
 * 10/12: sesión que además puede CREAR una cobranza (recibo) en Contabilium. La usa SOLO lib/cobros-contabilium.mjs,
 * con CONTABILIUM_EMITIR=1 y la empresa habilitada. Todo lo demás del CRM sigue de solo lectura.
 */
export async function contabiliumEmisor(companyKey, environment, http) {
  const lectura = await contabiliumSession(companyKey, environment, http);
  const accessToken = await token(companyCredentials(environment, companyKey), http);
  return {
    get: lectura.get,
    async crearCobranza(cuerpo) {
      const response = await http(`${API}/api/comprobantes/cobranza`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(cuerpo),
        signal: AbortSignal.timeout(40000),
      });
      const text = await response.text();
      if (!response.ok) {
        let msg = text;
        try { const j = JSON.parse(text); msg = j.Message || j.Description || j.message || text; } catch { /* texto plano */ }
        throw Object.assign(new Error(`Contabilium no creó el recibo (${response.status}): ${String(msg).slice(0, 300)}`), { rechazado: true });
      }
      const id = Number(String(text).replace(/\D/g, ''));
      if (!id) throw Object.assign(new Error(`Contabilium respondió sin el número del recibo: ${String(text).slice(0, 120)}`), { rechazado: false });
      return id;
    },
  };
}

async function countOf(path, accessToken, http) {
  const response = await http(`${API}${path}`, { headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' } });
  if (!response.ok) return { error: `${path.split('?')[0]}: ${await errorText(response)}` };
  const body = await response.json().catch(() => null);
  const total = Number(body?.TotalItems ?? body?.totalItems);
  return { total: Number.isFinite(total) ? total : (Array.isArray(body?.Items) ? body.Items.length : null) };
}

export async function testContabilium(environment, http) {
  const results = [];
  for (const company of CONTABILIUM_COMPANIES) {
    const credentials = companyCredentials(environment, company.key);
    if (!credentials) { results.push({ ...company, ok: false, error: 'faltan las claves en Vercel' }); continue; }
    try {
      const accessToken = await token(credentials, http);
      const clientes = await countOf('/api/clientes/search?filtro=&page=1&pageSize=1', accessToken, http);
      const productos = await countOf('/api/conceptos/search?filtro=&page=1&pageSize=1', accessToken, http);
      const error = [clientes.error, productos.error].filter(Boolean).join(' · ');
      results.push({ ...company, ok: !error, clientes: clientes.total ?? null, productos: productos.total ?? null, ...(error ? { error } : {}) });
    } catch (error) {
      results.push({ ...company, ok: false, error: String(error?.message || error).slice(0, 200) });
    }
  }
  return results;
}

export const HISTORY_START = '2012-01-01';
const SKIP_ORIGINS = new Set(['mercadolibre', 'mercadopago']);
const REQUEST_TIMEOUT = 15000; // una consulta colgada no debe agotar los 60 s de la función
const MAX_WINDOW = 92; // días por tramo que acepta Contabilium
const MAX_PAGES = 20; // Contabilium no da más de 20 páginas por búsqueda
const PAGE_SIZE = 50;
const RECENT_DAYS = 7; // con el historial completo, cada pasada relee la última semana

const DAY = 86400000;
export function addDays(day, amount) { return new Date(Date.parse(`${day}T00:00:00Z`) + amount * DAY).toISOString().slice(0, 10); }
export function arToday(now = Date.now()) { return new Date(now - 3 * 3600000).toISOString().slice(0, 10); }
const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
// Contabilium manda los importes como texto argentino ("39.025,52"): sin esto el total quedaba vacío.
function number(value) {
  if (value === null || value === undefined || value === '') return null;
  const text = typeof value === 'string' && value.includes(',') ? value.replace(/\./g, '').replace(',', '.') : value;
  const parsed = Number(text);
  return Number.isFinite(parsed) ? parsed : null;
}
const text = (value) => (value === undefined || value === null || value === '' ? null : String(value).trim());

// Lo que se guarda de cada comprobante: el encabezado (la búsqueda no trae renglones) y el original.
export function comprobanteRow(item, company) {
  const id = item?.Id ?? item?.ID ?? item?.id;
  if (id === undefined || id === null) return null;
  if (SKIP_ORIGINS.has(String(item.Origen || '').toLowerCase().replace(/\s+/g, ''))) return null;
  const fecha = String(item.FechaEmision || item.Fecha || '').slice(0, 10);
  return {
    company,
    id: String(id),
    tipo: text(item.TipoFc),
    numero: text(item.Numero),
    fecha: /^\d{4}-\d{2}-\d{2}$/.test(fecha) ? fecha : null,
    cliente_id: text(item.IdCliente),
    cliente: text(item.RazonSocial),
    total: number(item.Total ?? item.ImporteTotalNeto),
    saldo: number(item.Saldo),
    // 2/12: lo que las pantallas leen seguido va en columnas propias (antes se sacaba de raw en cada consulta). OJO: en
    // Contabilium los nombres vienen cruzados: ImporteTotalBruto es el NETO sin IVA (ImporteTotalNeto es el total con IVA).
    moneda: item.IDMoneda == null ? null : String(item.IDMoneda),
    tc: item.TipoDeCambio == null ? null : String(item.TipoDeCambio),
    vendedor: item.IDVendedor == null ? null : String(item.IDVendedor),
    pv: item.PuntoVenta == null ? null : String(item.PuntoVenta),
    neto: number(item.ImporteTotalBruto),
    raw: item,
    synced_at: new Date().toISOString(),
  };
}

// Facturas hechas desde Mercado Libre / Mercado Pago (28/11, Felipe: que el ranking «englobe lo de Contabilium de las cuentas
// vinculadas a Mercado Libre»). No van a contabilium_comprobantes (ensuciarían la ficha de clientes con consumidores finales):
// se guardan aparte, SIN datos del comprador (solo tipo, número, fecha, moneda, dólar del día y total), en
// contabilium_comprobantes_ml. Sus renglones los trae lib/contabilium-items.mjs con canal 'ml'.
export function mlComprobanteRow(item, company) {
  const id = item?.Id ?? item?.ID ?? item?.id;
  if (id === undefined || id === null) return null;
  const origin = String(item.Origen || '').toLowerCase().replace(/\s+/g, '');
  if (!SKIP_ORIGINS.has(origin)) return null;
  const fecha = String(item.FechaEmision || item.Fecha || '').slice(0, 10);
  return {
    company,
    id: String(id),
    tipo: text(item.TipoFc),
    numero: text(item.Numero),
    fecha: /^\d{4}-\d{2}-\d{2}$/.test(fecha) ? fecha : null,
    origen: text(item.Origen),
    moneda: item.IDMoneda == null ? null : String(item.IDMoneda),
    tc: item.TipoDeCambio == null ? null : String(item.TipoDeCambio),
    total: number(item.Total ?? item.ImporteTotalNeto),
    synced_at: new Date().toISOString(),
  };
}
export const ML_BACKFILL_DAYS = 366;

function db(environment, http) {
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
  };
}

function freshState(company) {
  return { company, cursor_date: HISTORY_START, window_days: MAX_WINDOW, page: 1, history_done: false, total_saved: 0, last_run_at: null, last_error: null };
}

// Una pasada para una empresa hasta `deadline`; guarda la memoria en cada paso y la devuelve.
// mlOnly (28/11): vuelta aparte, con su propia memoria («<EMPRESA>:ml»), que recorre los últimos 12 meses solo para
// guardar las facturas de Mercado Libre que la copia de siempre salteaba. Terminada, no vuelve a correr: de ahí en más
// las nuevas las guarda la copia de siempre (que relee la última semana).
export async function syncCompany(company, environment, http, store, { deadline, now = Date.now, pause = 450, mlOnly = false } = {}) {
  const stateKey = mlOnly ? `${company.key}:ml` : company.key;
  const historyStart = mlOnly ? addDays(arToday(now()), -ML_BACKFILL_DAYS) : HISTORY_START;
  const [saved] = await store.select(`contabilium_sync?select=*&company=eq.${encodeURIComponent(stateKey)}`);
  const state = { ...freshState(stateKey), ...(saved || {}), last_error: null };
  const today = arToday(now());
  const recent = addDays(today, -RECENT_DAYS);
  if (mlOnly && state.history_done) return { ...state, new_rows: 0, done: true };
  if (!state.cursor_date || state.cursor_date < historyStart) { state.cursor_date = historyStart; state.page = 1; state.window_days = MAX_WINDOW; }
  if (state.history_done && state.page === 1 && state.cursor_date > recent) state.cursor_date = recent;
  const persist = async () => {
    state.last_run_at = new Date(now()).toISOString();
    await store.upsert('contabilium_sync', [state]);
  };
  let newRows = 0;
  const finish = async () => {
    // Guardados de verdad (releer la última semana no suma de nuevo).
    if (newRows) state.total_saved = await store.count(`${mlOnly ? 'contabilium_comprobantes_ml' : 'contabilium_comprobantes'}?select=id&company=eq.${company.key}`).catch(() => state.total_saved);
    await persist();
    return { ...state, new_rows: newRows, done: state.history_done && state.cursor_date === today };
  };

  const credentials = companyCredentials(environment, company.key);
  if (!credentials) { state.last_error = 'faltan las claves en Vercel'; return finish(); }
  let accessToken;
  try { accessToken = await token(credentials, http); } catch (error) { state.last_error = String(error.message).slice(0, 300); return finish(); }

  while (now() < deadline) {
    const from = state.cursor_date;
    const end = addDays(from, state.window_days - 1);
    const to = end < today ? end : today;
    const query = new URLSearchParams({ filtro: '', fechaDesde: from, fechaHasta: to, page: String(state.page), pageSize: String(PAGE_SIZE) });
    let response;
    try {
      response = await http(`${API}/api/comprobantes/search?${query}`, { headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' }, signal: AbortSignal.timeout(REQUEST_TIMEOUT) });
    } catch {
      // Tardó demasiado: se corta acá y la próxima pasada reintenta el mismo tramo y página.
      break;
    }
    if (response.status === 429) { await wait(3000); continue; }
    if (!response.ok) { state.last_error = `comprobantes del ${from} al ${to}: ${await errorText(response)}`.slice(0, 300); break; }
    const body = await response.json().catch(() => null);
    const items = Array.isArray(body?.Items) ? body.Items : (Array.isArray(body) ? body : []);
    const totalPages = number(body?.TotalPage ?? body?.totalPage);
    // Tramo con demasiados comprobantes: se achica antes de leerlo.
    if (state.page === 1 && totalPages > MAX_PAGES && state.window_days > 1) {
      state.window_days = Math.max(1, Math.floor(state.window_days / 2));
      continue;
    }
    const rows = mlOnly ? [] : items.map((item) => comprobanteRow(item, company.key)).filter(Boolean);
    const mlRows = items.map((item) => mlComprobanteRow(item, company.key)).filter(Boolean);
    await store.upsert('contabilium_comprobantes', rows);
    await store.upsert('contabilium_comprobantes_ml', mlRows);
    newRows += mlOnly ? mlRows.length : rows.length;
    const morePages = items.length >= PAGE_SIZE && state.page < MAX_PAGES && (totalPages === null || state.page < totalPages);
    if (morePages) {
      state.page += 1;
    } else if (to >= today) {
      state.history_done = true;
      state.cursor_date = today;
      state.page = 1;
      state.window_days = MAX_WINDOW;
      break;
    } else {
      // Tramo terminado: el siguiente arranca al otro día; si este vino liviano, se agranda.
      state.cursor_date = addDays(to, 1);
      state.page = 1;
      if ((totalPages ?? 1) <= MAX_PAGES / 4) state.window_days = Math.min(MAX_WINDOW, state.window_days * 2);
    }
    await persist();
    if (pause) await wait(pause); // Contabilium pide no más de 2 pedidos por segundo
  }
  return finish();
}

// ---- Fichas de clientes (22/10, OK de Felipe) ----
// Copia de solo lectura de /api/clientes/search (CUIT, teléfono, mail, ciudad) en contabilium_clientes, para
// emparejar los comprobantes con la cartera por CUIT o teléfono. Memoria en contabilium_sync con la clave
// "<EMPRESA>:clientes" (página en curso); al terminar una vuelta completa vuelve a empezar (refresca datos).
const digits = (value) => String(value ?? '').replace(/\D/g, '');
export function clienteRow(item, company) {
  const id = item?.Id ?? item?.ID ?? item?.id;
  if (id === undefined || id === null) return null;
  const doc = digits(item.NroDoc ?? item.NroDocumento ?? item.Cuit ?? item.CUIT ?? item.Documento);
  return {
    company,
    id: String(id),
    razon_social: text(item.RazonSocial ?? item.NombreFantasia ?? item.Nombre),
    cuit: doc.length >= 7 ? doc : null,
    telefono: text(item.Telefono ?? item.Celular ?? item.TelefonoCelular),
    email: text(item.Email ?? item.Mail),
    ciudad: text(item.Ciudad ?? item.Localidad),
    provincia: text(item.Provincia ?? item.ProvinciaDesc ?? item.IDProvincia),
    raw: item,
    synced_at: new Date().toISOString(),
  };
}

export async function syncClients(company, environment, http, store, { deadline, now = Date.now, pause = 450 } = {}) {
  const key = `${company.key}:clientes`;
  const [saved] = await store.select(`contabilium_sync?select=*&company=eq.${encodeURIComponent(key)}`);
  const state = { company: key, cursor_date: null, window_days: null, page: 1, history_done: false, total_saved: 0, last_run_at: null, ...(saved || {}), last_error: null };
  if (!state.page || state.page < 1) state.page = 1;
  const persist = async () => { state.last_run_at = new Date(now()).toISOString(); await store.upsert('contabilium_sync', [state]); };
  const credentials = companyCredentials(environment, company.key);
  if (!credentials) { state.last_error = 'faltan las claves en Vercel'; await persist(); return state; }
  let accessToken;
  try { accessToken = await token(credentials, http); } catch (error) { state.last_error = String(error.message).slice(0, 300); await persist(); return state; }
  let fresh = 0;
  // Con la lista completa, primero las fichas que faltan; recién sin faltantes vuelve a releer la lista.
  let missing = state.history_done ? await missingClientIds(company.key, store).catch(() => []) : [];
  while (!missing.length && now() < deadline) {
    const query = new URLSearchParams({ filtro: '', page: String(state.page), pageSize: String(PAGE_SIZE) });
    let response;
    try {
      response = await http(`${API}/api/clientes/search?${query}`, { headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' }, signal: AbortSignal.timeout(REQUEST_TIMEOUT) });
    } catch { break; }
    if (response.status === 429) { await wait(3000); continue; }
    if (!response.ok) { state.last_error = `clientes, página ${state.page}: ${await errorText(response)}`.slice(0, 300); break; }
    const body = await response.json().catch(() => null);
    const items = Array.isArray(body?.Items) ? body.Items : (Array.isArray(body) ? body : []);
    const rows = items.map((item) => clienteRow(item, company.key)).filter(Boolean);
    await store.upsert('contabilium_clientes', rows);
    fresh += rows.length;
    const totalPages = number(body?.TotalPage ?? body?.totalPage);
    if (items.length >= PAGE_SIZE && (totalPages === null || state.page < totalPages)) {
      state.page += 1;
    } else {
      state.history_done = true;
      state.page = 1;
      break;
    }
    await persist();
    if (pause) await wait(pause);
  }
  // 22/10: la lista de Contabilium corta en 2.500 clientes; los que facturaron y no vinieron se piden de a uno
  // (GET /api/clientes/{id}). Si Contabilium no lo encuentra, queda una fila vacía para no volver a pedirlo.
  let missingLeft = null;
  if (state.history_done && now() < deadline) {
    if (!missing.length) missing = await missingClientIds(company.key, store).catch(() => []);
    missingLeft = missing.length;
    for (const id of missing) {
      if (now() >= deadline) break;
      let response;
      try {
        response = await http(`${API}/api/clientes/${encodeURIComponent(id)}`, { headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' }, signal: AbortSignal.timeout(REQUEST_TIMEOUT) });
      } catch { break; }
      if (response.status === 429) { await wait(3000); continue; }
      let row = null;
      if (response.ok) row = clienteRow(await response.json().catch(() => null), company.key);
      else if (response.status !== 404 && response.status !== 400) { state.last_error = `cliente ${id}: ${await errorText(response)}`.slice(0, 300); break; }
      await store.upsert('contabilium_clientes', [row ? { ...row, id: String(id) } : { company: company.key, id: String(id), raw: { notFound: true }, synced_at: new Date().toISOString() }]);
      fresh += 1;
      missingLeft -= 1;
      if (pause) await wait(Math.min(pause, 250));
    }
  }
  if (fresh) state.total_saved = await store.count(`contabilium_clientes?select=id&company=eq.${company.key}`).catch(() => state.total_saved);
  await persist();
  return { ...state, new_rows: fresh, missing_left: missingLeft };
}

// Clientes con comprobantes que todavía no tienen ficha copiada.
export async function missingClientIds(companyKey, store, pageSize = 1000) {
  const pageOf = async (path) => {
    const ids = new Set();
    for (let from = 0; from < 200000; from += pageSize) {
      const rows = await store.select(`${path}&offset=${from}&limit=${pageSize}`);
      for (const row of rows || []) if (row.cliente_id ?? row.id) ids.add(String(row.cliente_id ?? row.id));
      if (!rows || rows.length < pageSize) break;
    }
    return ids;
  };
  const used = await pageOf(`contabilium_comprobantes?select=cliente_id&company=eq.${companyKey}&cliente_id=not.is.null&order=id`);
  const have = await pageOf(`contabilium_clientes?select=id&company=eq.${companyKey}&order=id`);
  return [...used].filter((id) => !have.has(id));
}

async function syncStatus(store) {
  const rows = await store.select('contabilium_sync?select=*');
  return CONTABILIUM_COMPANIES.map((company) => ({ ...company, ...freshState(company.key), ...(rows.find((row) => row.company === company.key) || {}) }));
}

// Cron diario: cada empresa con su parte de los ~44 s (23/10: antes 50 s y hubo cortes a los 60 s).
// 28/11: vuelta de 12 meses de las facturas de Mercado Libre (crons contabilium-ml-N), empresa por empresa.
export async function contabiliumMlCron(request, environment = process.env, http = fetch, { now = Date.now, pause } = {}) {
  const secret = environment.CRON_SECRET;
  if (!secret || !safeEqual(request.headers?.authorization || '', `Bearer ${secret}`)) return { status: 401, body: { error: 'No autorizado.' } };
  const store = db(environment, http);
  const started = now();
  const results = [];
  for (const company of CONTABILIUM_COMPANIES) {
    if (now() > started + 44000) break;
    if (!companyCredentials(environment, company.key)) continue;
    try {
      const state = await syncCompany(company, environment, http, store, { deadline: started + 46000, now, pause, mlOnly: true });
      results.push({ company: company.key, ok: !state.last_error, cursor: state.cursor_date, done: state.history_done, newRows: state.new_rows, error: state.last_error || undefined });
      if (!state.history_done) break;
    } catch (error) {
      results.push({ company: company.key, ok: false, error: String(error?.message || error).slice(0, 200) });
    }
  }
  return { status: 200, body: { ok: results.every((row) => row.ok), results } };
}

export async function contabiliumCron(request, environment = process.env, http = fetch, { now = Date.now, pause } = {}) {
  const secret = environment.CRON_SECRET;
  if (!secret || !safeEqual(request.headers?.authorization || '', `Bearer ${secret}`)) return { status: 401, body: { error: 'No autorizado.' } };
  const store = db(environment, http);
  const started = now();
  const results = [];
  for (const [index, company] of CONTABILIUM_COMPANIES.entries()) {
    const deadline = started + ((index + 1) * 44000) / CONTABILIUM_COMPANIES.length;
    try {
      const state = await syncCompany(company, environment, http, store, { deadline, now, pause });
      results.push({ company: company.key, ok: !state.last_error, cursor: state.cursor_date, newRows: state.new_rows, error: state.last_error || undefined });
    } catch (error) {
      results.push({ company: company.key, ok: false, error: String(error?.message || error).slice(0, 200) });
    }
  }
  // Las fichas de clientes (CUIT, teléfono) avanzan con el tiempo que sobre.
  for (const company of CONTABILIUM_COMPANIES) {
    if (now() > started + 46000) break;
    try {
      const state = await syncClients(company, environment, http, store, { deadline: Math.min(started + 48000, now() + 12000), now, pause });
      results.push({ company: `${company.key}:clientes`, ok: !state.last_error, newRows: state.new_rows, error: state.last_error || undefined });
    } catch (error) {
      results.push({ company: `${company.key}:clientes`, ok: false, error: String(error?.message || error).slice(0, 200) });
    }
  }
  return { status: 200, body: { ok: results.every((row) => row.ok), results } };
}


// Stock de Contabilium (27/11, Felipe: «Stock V. Domínico Contabilium y Stock MDQ Contabilium, de Inventarios → Stock
// productos»). Solo LEE /api/conceptos/search (la lista de productos que ya usa la prueba de conexión) y guarda por código
// el stock total y, si viene, el de cada depósito, en crm_system_status key contabilium-stock (lo lee el equipo, escribe
// solo el servidor; sin tablas nuevas). SIN PROBAR contra Contabilium: no se sabe todavía con qué nombre vienen los
// campos de stock por depósito, así que se leen con tolerancia y se guardan las claves de la primera ficha (sampleKeys)
// para ajustar. Si no hay stock por depósito, la pantalla muestra «sin dato» en esas columnas.
export const STOCK_KEY = 'contabilium-stock';
const STOCK_PAGE = 50;
const plainText = (text = '') => String(text).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

export function depotKey(name = '') {
  const text = plainText(name);
  if (!text) return '';
  if (/berazategui/.test(text)) return 'old';
  if (/dominico|domínico|\bvd\b/.test(text)) return 'vd';
  if (/mar del plata|\bmdq\b|\bmdp\b/.test(text)) return 'mdq';
  return 'other';
}

const firstNumber = (...values) => {
  for (const value of values) {
    if (value === '' || value == null) continue;
    const parsed = Number(String(value).replace(',', '.'));
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
};

// Un concepto de Contabilium → { code, name, total, depots: { vd, mdq, old, other } } (null si no tiene código).
export function stockFromConcept(item = {}) {
  const code = String(item.Codigo ?? item.codigo ?? item.Sku ?? item.SKU ?? '').trim().toUpperCase().replace(/\s+/g, '');
  if (!code) return null;
  const total = firstNumber(item.Stock, item.StockActual, item.StockTotal, item.stock, item.StockDisponible);
  const lists = [item.Depositos, item.StockDepositos, item.StockPorDeposito, item.Stocks, item.Inventarios, item.depositos].filter(Array.isArray);
  const depots = {};
  for (const list of lists) {
    for (const entry of list) {
      const name = entry?.Deposito?.Nombre ?? entry?.NombreDeposito ?? entry?.Deposito ?? entry?.Nombre ?? entry?.nombre ?? '';
      const key = depotKey(typeof name === 'string' ? name : '');
      const qty = firstNumber(entry?.Stock, entry?.StockActual, entry?.Cantidad, entry?.cantidad, entry?.stock);
      if (!key || qty == null) continue;
      depots[key] = (depots[key] || 0) + qty;
    }
  }
  return { code, name: String(item.Nombre ?? item.nombre ?? '').trim(), total, depots };
}

// Stock por depósito por API (27/11, Felipe: «tiene que ser por la API y sincronizarse solo»). /api/conceptos/search
// trae solo el total; el stock por depósito sale de /api/inventarios/getDepositos (lista de depósitos con su Id) y
// /api/inventarios/getStockByDeposito?id=&page=&pageSize=50 (Codigo, StockActual, StockReservado), las mismas rutas que
// usa el proyecto contabilium-mcp. Solo interesan Villa Domínico y Mar del Plata. Avanza por tandas (la memoria queda en
// `pending`) y recién al terminar reemplaza `items`, así la pantalla nunca ve un stock a medias. Lo corren el botón
// «Traer stock de Contabilium» y los crons contabilium-stock-N. Solo lee.
const STOCK_DEPOTS = new Set(['vd', 'mdq']);
export function depotsFrom(body) {
  const list = Array.isArray(body) ? body : Array.isArray(body?.Items) ? body.Items : [];
  return list.map((entry) => ({ id: entry?.Id ?? entry?.ID ?? entry?.IdInventario ?? entry?.id, name: String(entry?.Nombre ?? entry?.nombre ?? entry?.Descripcion ?? ''), active: entry?.Activo !== false }))
    .filter((entry) => entry.id != null && entry.name);
}

export function stockRowFromDepot(item = {}) {
  const code = String(item.Codigo ?? item.codigo ?? item.Sku ?? item.SKU ?? '').trim().toUpperCase().replace(/\s+/g, '');
  if (!code) return null;
  const qty = firstNumber(item.StockActual, item.stockActual, item.Stock, item.stock, item.Cantidad);
  return { code, name: String(item.Nombre ?? item.nombre ?? item.Concepto ?? '').trim(), qty };
}

export async function syncStock(company, environment, http, store, { deadline, now = Date.now, pause = 450, retryWait = 4000 } = {}) {
  const sleep = (ms) => (ms > 0 ? new Promise((resolve) => setTimeout(resolve, ms)) : Promise.resolve());
  const credentials = companyCredentials(environment, company.key);
  if (!credentials) return { error: 'faltan las claves en Vercel', done: true, products: 0 };
  const rows = await store.select(`crm_system_status?select=detail&key=eq.${STOCK_KEY}`).catch(() => []);
  const detail = rows?.[0]?.detail && typeof rows[0].detail === 'object' ? rows[0].detail : {};
  const companies = detail.companies || {};
  const saved = companies[company.key] || {};
  const pending = saved.pending?.depots ? saved.pending : { depots: null, index: 0, page: 1, items: {} };
  let error = null;
  let finished = false;
  try {
    const accessToken = await token(credentials, http);
    // Contabilium permite ~25 pedidos cada 10 s (27/11 dio HTTP 429 sin pausa): pausa entre páginas y, ante un 429,
    // espera y reintenta (hasta 3 veces) en vez de cortar.
    const get = async (path) => {
      for (let attempt = 0; ; attempt += 1) {
        const response = await http(`${API}${path}`, { headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' }, signal: AbortSignal.timeout(REQUEST_TIMEOUT) });
        if (response.status === 429 && attempt < 3 && now() + retryWait < deadline) { await sleep(retryWait); continue; }
        if (!response.ok) throw new Error(`${path.split('?')[0]}: ${await errorText(response)}`);
        return response.json().catch(() => null);
      }
    };
    if (!pending.depots) {
      const all = depotsFrom(await get('/api/inventarios/getDepositos'));
      pending.allDepots = all.map((entry) => entry.name).slice(0, 20);
      pending.depots = all.filter((entry) => entry.active && STOCK_DEPOTS.has(depotKey(entry.name))).map((entry) => ({ id: entry.id, name: entry.name, key: depotKey(entry.name) }));
    }
    // Sin depósitos (28/11: POLIPLAST no tiene depósitos cargados en Contabilium, getDepositos devuelve []): se usa el stock
    // general de cada producto (/api/conceptos/search, campo Stock) y se guarda como d.gen («sin depósito»).
    if (!pending.depots.length) {
      while (!finished && now() < deadline) {
        const query = new URLSearchParams({ filtro: '', page: String(pending.page), pageSize: String(STOCK_PAGE) });
        const body = await get(`/api/conceptos/search?${query}`);
        const items = Array.isArray(body?.Items) ? body.Items : [];
        for (const item of items) {
          const row = stockFromConcept(item);
          if (!row || row.total == null) continue;
          pending.items[row.code] = { n: row.name, d: { gen: row.total } };
        }
        const totalPages = Number(body?.TotalPage ?? body?.totalPage);
        if (!items.length || items.length < STOCK_PAGE || (Number.isFinite(totalPages) && pending.page >= totalPages)) finished = true;
        else pending.page += 1;
        await sleep(pause);
      }
    }
    while (!finished && now() < deadline) {
      const depot = pending.depots[pending.index];
      const query = new URLSearchParams({ id: String(depot.id), page: String(pending.page), pageSize: String(STOCK_PAGE) });
      const body = await get(`/api/inventarios/getStockByDeposito?${query}`);
      const items = Array.isArray(body) ? body : Array.isArray(body?.Items) ? body.Items : [];
      if (!pending.sampleKeys && items[0]) pending.sampleKeys = Object.keys(items[0]).slice(0, 40);
      for (const item of items) {
        const row = stockRowFromDepot(item);
        if (!row || row.qty == null) continue;
        const current = pending.items[row.code] || { n: row.name, d: {} };
        current.d[depot.key] = (current.d[depot.key] || 0) + row.qty;
        if (!current.n && row.name) current.n = row.name;
        pending.items[row.code] = current;
      }
      const totalPages = Number(body?.TotalPage ?? body?.totalPage);
      const lastPage = !items.length || items.length < STOCK_PAGE || (Number.isFinite(totalPages) && pending.page >= totalPages);
      if (lastPage) {
        pending.index += 1;
        pending.page = 1;
        if (pending.index >= pending.depots.length) finished = true;
      } else pending.page += 1;
      await sleep(pause);
    }
  } catch (caught) {
    error = String(caught?.message || caught).slice(0, 200);
  }
  const at = new Date(now()).toISOString();
  const next = { ...saved, error, tried: at };
  if (finished) {
    next.items = pending.items;
    next.at = at;
    next.depots = (pending.depots || []).length ? pending.depots.map((entry) => entry.name) : ['SIN DEPÓSITO (stock general)'];
    next.allDepots = pending.allDepots || [];
    next.sampleKeys = pending.sampleKeys || [];
    delete next.pending;
  } else next.pending = pending;
  companies[company.key] = next;
  await store.upsert('crm_system_status', [{ key: STOCK_KEY, ok: !error, last_run_at: at, detail: { companies } }]);
  return { done: finished, depots: next.depots || (pending.depots || []).map((entry) => entry.name), allDepots: next.allDepots || pending.allDepots || [], products: Object.keys(finished ? next.items : pending.items).length, error };
}

// Recorre las empresas (el stock puede estar cargado en una sola) hasta el tiempo dado.
// 11/12 (consumo de Vercel): el stock lo piden los crons de Vercel (6 por día) y pg_cron (cada 3 h); cada vuelta usaba
// sus ~50 s aunque la empresa se hubiera terminado de leer hace minutos. Con `minAgeMs`, una empresa terminada hace menos
// de ese tiempo (y sin una lectura a medias) se saltea; si no queda ninguna para leer, la vuelta termina enseguida.
export const STOCK_MIN_AGE_MS = 90 * 60000;
export async function syncAllStock(environment, http, store, { deadline, now = Date.now, pause, retryWait, minAgeMs = 0 } = {}) {
  const results = [];
  // 30/11: primero la empresa con el stock más viejo (antes siempre arrancaba por POLIPLAST, que ahora lee el stock
  // general producto por producto, y FOAMFACTORY y POLIOCHO quedaban sin tiempo días enteros).
  const saved = await store.select(`crm_system_status?select=detail&key=eq.${STOCK_KEY}`).catch(() => []);
  const byCompany = saved?.[0]?.detail?.companies || {};
  const order = [...CONTABILIUM_COMPANIES].sort((a, b) => String(byCompany[a.key]?.at || '').localeCompare(String(byCompany[b.key]?.at || '')));
  for (const company of order) {
    if (now() > deadline - 3000) break;
    if (!companyCredentials(environment, company.key)) continue;
    const prev = byCompany[company.key] || {};
    if (minAgeMs && !prev.pending && prev.at && now() - Date.parse(prev.at) < minAgeMs) { results.push({ company: company.key, skipped: 'al día', done: true }); continue; }
    try {
      const state = await syncStock(company, environment, http, store, { deadline, now, pause, retryWait });
      results.push({ company: company.key, ...state });
      if (!state.done) break;
    } catch (error) {
      results.push({ company: company.key, error: String(error?.message || error).slice(0, 200) });
    }
  }
  return results;
}

export async function contabiliumStockCron(request, environment = process.env, http = fetch, { now = Date.now } = {}) {
  const secret = environment.CRON_SECRET;
  if (!secret || !safeEqual(request.headers?.authorization || '', `Bearer ${secret}`)) return { status: 401, body: { error: 'No autorizado.' } };
  const results = await syncAllStock(environment, http, db(environment, http), { deadline: now() + 48000, now, minAgeMs: STOCK_MIN_AGE_MS });
  return { status: 200, body: { ok: results.every((row) => !row.error), results } };
}

// Diagnóstico del stock por depósito (27/11): /api/conceptos/search trae solo el total (Stock, StockInventario). Contabilium
// muestra el stock por depósito en Reportes → Productos → Stock, pero la ruta de la API no está documentada a mano: se
// prueban rutas posibles con un producto que tenga stock y se guarda qué contestó cada una (estado y claves, sin datos de
// clientes) en crm_system_status key contabilium-stock-probe. Solo lee.
export const STOCK_PROBE_KEY = 'contabilium-stock-probe';
export function stockProbePaths(id = '', code = '') {
  const i = encodeURIComponent(id); const c = encodeURIComponent(code);
  return [
    `/api/conceptos/${i}`,
    `/api/conceptos/getStock?id=${i}`,
    `/api/conceptos/stock?id=${i}`,
    `/api/conceptos/${i}/stock`,
    `/api/conceptos/stockPorDeposito?id=${i}`,
    `/api/conceptos/getStockPorDeposito?id=${i}`,
    `/api/inventarios/getDepositos`,
    `/api/inventarios/depositos`,
    `/api/depositos/search?page=1&pageSize=10`,
    `/api/depositos`,
    `/api/inventarios/stock?page=1&pageSize=5`,
    `/api/inventarios/getStock?idConcepto=${i}`,
    `/api/inventarios/getStockByConcepto?idConcepto=${i}`,
    `/api/inventarios/search?page=1&pageSize=5&codigo=${c}`,
    `/api/reportes/stock?page=1&pageSize=5`,
    `/api/stock/search?page=1&pageSize=5`,
  ];
}
function shapeOf(value, depth = 0) {
  if (Array.isArray(value)) return value.length ? [`array(${value.length})`, depth < 2 ? shapeOf(value[0], depth + 1) : '…'] : 'array(0)';
  if (value && typeof value === 'object') {
    if (depth >= 2) return Object.keys(value).slice(0, 30);
    return Object.fromEntries(Object.entries(value).slice(0, 30).map(([key, item]) => [key, item && typeof item === 'object' ? shapeOf(item, depth + 1) : typeof item === 'number' ? item : typeof item]));
  }
  return typeof value;
}
export async function probeStock(company, environment, http, store, { now = Date.now } = {}) {
  const credentials = companyCredentials(environment, company.key);
  if (!credentials) return { error: 'faltan las claves en Vercel' };
  const accessToken = await token(credentials, http);
  const get = (path) => http(`${API}${path}`, { headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' }, signal: AbortSignal.timeout(REQUEST_TIMEOUT) });
  let sample = null;
  for (let page = 1; page <= 3 && !sample; page += 1) {
    const response = await get(`/api/conceptos/search?filtro=&page=${page}&pageSize=50`);
    if (!response.ok) break;
    const body = await response.json().catch(() => null);
    sample = (body?.Items || []).find((item) => Number(item.Stock) > 0 && item.Id) || null;
  }
  const results = [];
  if (sample) results.push({ path: '/api/conceptos/search (producto de ejemplo)', status: 200, shape: { Stock: sample.Stock, StockInventario: shapeOf(sample.StockInventario), Items: shapeOf(sample.Items) } });
  for (const path of stockProbePaths(sample?.Id || '', sample?.Codigo || '')) {
    try {
      const response = await get(path);
      const text = await response.text();
      let shape = text.slice(0, 120);
      try { shape = shapeOf(JSON.parse(text)); } catch { /* no es JSON */ }
      results.push({ path: path.replace(String(sample?.Id || ''), '{id}').replace(encodeURIComponent(sample?.Codigo || '') || '§', '{codigo}'), status: response.status, shape: response.ok ? shape : String(text).slice(0, 160) });
    } catch (caught) {
      results.push({ path, status: 0, shape: String(caught?.message || caught).slice(0, 120) });
    }
  }
  const at = new Date(now()).toISOString();
  await store.upsert('crm_system_status', [{ key: STOCK_PROBE_KEY, ok: results.some((row) => row.status === 200), last_run_at: at, detail: { at, company: company.key, product: sample ? { codigo: sample.Codigo, nombre: sample.Nombre } : null, results } }]);
  return { at, results };
}

export async function contabiliumAdmin(request, environment = process.env, http = fetch, { now = Date.now, pause } = {}) {
  const caller = await authenticatedCorporateUser(request, environment, http);
  if (!caller?.id) return { status: 401, body: { error: 'Sesión no autorizada.' } };
  if (!isAdminEmail(caller.email)) return { status: 403, body: { error: 'Solo un administrador puede usar Contabilium.' } };
  const op = request.body?.op;
  if (op === 'test') return { status: 200, body: { ok: true, companies: await testContabilium(environment, http) } };
  const store = db(environment, http);
  if (op === 'status') return { status: 200, body: { ok: true, companies: await syncStatus(store) } };
  if (op === 'sync') {
    const company = CONTABILIUM_COMPANIES.find((item) => item.key === request.body?.company);
    if (!company) return { status: 400, body: { error: 'Empresa inválida.' } };
    const state = await syncCompany(company, environment, http, store, { deadline: now() + 35000, now, pause });
    return { status: 200, body: { ok: !state.last_error, company: { ...company, ...state }, error: state.last_error || undefined } };
  }
  if (op === 'clients') {
    const company = CONTABILIUM_COMPANIES.find((item) => item.key === request.body?.company);
    if (!company) return { status: 400, body: { error: 'Empresa inválida.' } };
    const state = await syncClients(company, environment, http, store, { deadline: now() + 35000, now, pause });
    return { status: 200, body: { ok: !state.last_error, company: { ...company, ...state }, error: state.last_error || undefined } };
  }
  if (op === 'stock-probe') {
    const company = CONTABILIUM_COMPANIES.find((item) => item.key === (request.body?.company || 'POLIPLAST'));
    if (!company) return { status: 400, body: { error: 'Empresa inválida.' } };
    const result = await probeStock(company, environment, http, store, { now });
    return { status: 200, body: { ok: !result.error, ...result } };
  }
  if (op === 'costs') {
    const results = await syncCosts(environment, http, store, { deadline: now() + 40000, now });
    const done = results.length > 0 && results.every((row) => row.finished || row.error);
    return { status: 200, body: { ok: results.every((row) => !row.error), done: done || results.length === 0, results, saved: results.reduce((sum, row) => sum + (row.saved || 0), 0) } };
  }
  // 1/12: vendedores (IDVendedor → nombre). 'sellers-probe' prueba la API en solo lectura; 'sellers-set' carga uno a mano.
  if (op === 'sellers-probe') {
    const { probeSellers } = await import('./contabilium-sellers.mjs');
    const result = await probeSellers({ companies: CONTABILIUM_COMPANIES, credentialsOf: (key) => companyCredentials(environment, key), token, http, store, now });
    return { status: 200, body: { ok: true, ...result } };
  }
  if (op === 'sellers-set') {
    const { setSellerName } = await import('./contabilium-sellers.mjs');
    try { return { status: 200, body: { ok: true, ...(await setSellerName({ id: request.body?.id, name: request.body?.name, store, now })) } }; }
    catch (error) { return { status: 400, body: { error: error.message } }; }
  }
  // 1/12: ¿deja crear comprobantes? Solo lee (GET/OPTIONS a las rutas de creación y la forma de un comprobante real).
  if (op === 'create-probe') {
    const company = CONTABILIUM_COMPANIES.find((item) => item.key === (request.body?.company || 'POLIPLAST'));
    if (!company) return { status: 400, body: { error: 'Empresa inválida.' } };
    const { probeCreate } = await import('./contabilium-create-probe.mjs');
    const result = await probeCreate({ company, credentials: companyCredentials(environment, company.key), token, http, store, now });
    return { status: 200, body: { ok: !result.error, ...result } };
  }
  // 3/12 (OK de Felipe): UNA prueba de factura BORRADOR (POST /api/comprobantes/crear, POLIPLAST PV 0011). Solo un
  // administrador fijo, con la frase de confirmación; candado de una sola vez. Nunca llama a emitir. 'draft-test-read'
  // solo muestra lo guardado.
  if (op === 'draft-test' || op === 'draft-test-read') {
    const { isFixedAdmin } = await import('./admin-users.mjs');
    if (!isFixedAdmin(caller.email)) return { status: 403, body: { error: 'Solo Felipe puede correr la prueba de borrador.' } };
    const { runDraftTest, DRAFT_TEST_KEY } = await import('./contabilium-draft-test.mjs');
    if (op === 'draft-test-read') {
      const rows = await store.select(`crm_system_status?key=eq.${DRAFT_TEST_KEY}&select=detail`).catch(() => []);
      return { status: 200, body: { ok: true, ...(rows[0]?.detail || { attempted: false }) } };
    }
    const { fetchBnaRate } = await import('./bna-dollar.mjs');
    const moneda = request.body?.moneda === 'USD' ? 'USD' : 'ARS';
    const result = await runDraftTest({ credentials: companyCredentials(environment, 'POLIPLAST'), token, http, store, confirm: request.body?.confirm, now, overrides: { moneda }, dollar: () => fetchBnaRate(http), cuentaVentas: environment.CONTABILIUM_CUENTA_VENTAS || '' });
    return { status: result.error ? 400 : 200, body: result.error ? { error: result.error } : { ok: true, ...result } };
  }
  // 02/12: saldos al día. 'saldos-refresh' relee los comprobantes con saldo (solo lee Contabilium); 'cc-probe' prueba, en
  // solo lectura, si hay una ruta de cuenta corriente.
  if (op === 'saldos-refresh') {
    const { refreshOpenSaldos } = await import('./contabilium-saldos.mjs');
    // 04/12: con clienteIds (y company) relee solo los comprobantes de esos clientes (los que no coinciden con el reporte).
    const clienteIds = Array.isArray(request.body?.clienteIds) ? request.body.clienteIds : [];
    const company = CONTABILIUM_COMPANIES.some((item) => item.key === request.body?.company) ? request.body.company : '';
    const result = await refreshOpenSaldos(environment, http, store, { now, deadline: now() + 40000, limit: 60, company: clienteIds.length ? company : '', clienteIds });
    return { status: 200, body: { ok: !result.errores && !result.sinSaldo, ...result } };
  }
  if (op === 'cc-probe') {
    const { probeCuentaCorriente } = await import('./contabilium-saldos.mjs');
    const result = await probeCuentaCorriente(environment, http, store, { company: request.body?.company || 'POLIPLAST', now });
    return { status: 200, body: { ok: !result.error, ...result } };
  }
  // 3/12: cuentas corrientes de clientes y proveedores en las 4 empresas, solo GET (lib/contabilium-cuentas.mjs).
  if (op === 'cuentas-probe') {
    const { CUENTAS_KEY, probeCompany } = await import('./contabilium-cuentas.mjs');
    const company = CONTABILIUM_COMPANIES.find((item) => item.key === (request.body?.company || 'POLIPLAST'));
    if (!company) return { status: 400, body: { error: 'Empresa inválida.' } };
    try {
      const result = await probeCompany(company.key, environment, http, store, { deadline: now() + 40000, now });
      const previous = (await store.select(`crm_system_status?key=eq.${CUENTAS_KEY}&select=detail`).catch(() => []))?.[0]?.detail?.empresas || {};
      const at = new Date(now()).toISOString();
      await store.upsert('crm_system_status', [{ key: CUENTAS_KEY, ok: result.responden.length > 0, last_run_at: at, detail: { at, empresas: { ...previous, [company.key]: result } } }]).catch(() => {});
      return { status: 200, body: { ok: true, ...result } };
    } catch (error) { return { status: 502, body: { error: String(error?.message || error).slice(0, 200) } }; }
  }
  // 3/12: pasar a Contabilium un teléfono o mail que la app tiene y la ficha no. APAGADO hasta el OK de Felipe
  // (CONTABILIUM_CLIENT_WRITE=1 en Vercel). Solo completa campos vacíos; nunca pisa.
  if (op === 'client-contact-push') {
    const { pushClientContact, writeEnabled } = await import('./contabilium-client-write.mjs');
    if (!writeEnabled(environment)) return { status: 403, body: { error: 'Cargar datos en Contabilium está apagado hasta que Felipe dé el OK. Por ahora copiá la lista y cargalos a mano.' } };
    const company = CONTABILIUM_COMPANIES.find((item) => item.key === request.body?.company);
    const clienteId = String(request.body?.clienteId || '').trim();
    if (!company || !/^\d+$/.test(clienteId)) return { status: 400, body: { error: 'Empresa o cliente inválido.' } };
    const result = await pushClientContact({ company: company.key, clienteId, telefono: request.body?.telefono, email: request.body?.email, credentials: companyCredentials(environment, company.key), token, http });
    return { status: result.error ? 502 : 200, body: result.error ? { error: result.error } : result };
  }
  if (op === 'stock') {
    const results = await syncAllStock(environment, http, store, { deadline: now() + 40000, now });
    const done = results.length > 0 && results.every((row) => row.done || row.error);
    return { status: 200, body: { ok: results.every((row) => !row.error), done, results, products: results.reduce((sum, row) => sum + (row.products || 0), 0) } };
  }
  return { status: 400, body: { error: 'Acción inválida.' } };
}

// Costos por SKU (29/11, Felipe: «por ahora los costos que traiga Contabilium»): recorre /api/conceptos/search de cada
// empresa por tandas (memoria en crm_system_status key contabilium-costos) y guarda CostoInterno en product_costs con
// fuente 'contabilium'. No pisa los SKU que ya tienen costo de una compra o cargado a mano. Moneda según IDMoneda
// (mismos ids en dólares que los comprobantes). Guarda precio, rentabilidad y moneda en detail para controlar. Solo lee
// Contabilium.
export const COSTS_KEY = 'contabilium-costos';
const COST_USD_MONEDAS = new Set(['12756', '14654', '57213', '86154']);
// 4/12 (Felipe: «ISOPMTAM y 770IR salen "Sin rubro" y sí tienen»): los renglones de las facturas NUNCA traen rubro
// (0 de 46.391 en contabilium_items); el rubro está en la ficha del producto (concepto: IdRubro / IdSubrubro, o Rubro /
// SubRubro si vienen con nombre). Se guarda en product_costs.detail y el ranking lo usa si la factura no lo trae.
export function rubroOfConcept(item = {}) {
  const txt = (...values) => { for (const v of values) { const t = v && typeof v === 'object' ? (v.Nombre ?? v.nombre ?? '') : v; if (t != null && String(t).trim()) return String(t).trim().slice(0, 80); } return ''; };
  const rubro = txt(item.Rubro, item.NombreRubro, item.IdRubro, item.IDRubro);
  const subrubro = txt(item.SubRubro, item.Subrubro, item.NombreSubRubro, item.IdSubrubro, item.IDSubrubro);
  return { ...(rubro ? { rubro } : {}), ...(subrubro ? { subrubro } : {}) };
}

export function costFromConcept(item = {}, company = '') {
  const code = String(item.Codigo ?? item.codigo ?? '').trim().toUpperCase().replace(/\s+/g, '');
  const cost = Number(String(item.CostoInterno ?? item.Costo ?? '').replace(',', '.'));
  if (!code || !Number.isFinite(cost) || cost <= 0) return null;
  const moneda = String(item.IDMoneda ?? '');
  return {
    sku: code, name: String(item.Nombre ?? '').trim().slice(0, 200), cost, currency: COST_USD_MONEDAS.has(moneda) ? 'USD' : 'ARS',
    source: 'contabilium', company, updated_by: 'contabilium',
    detail: { precio: Number(item.Precio) || null, precioFinal: Number(item.PrecioFinal) || null, rentabilidad: Number(item.Rentabilidad) || null, moneda, stock: Number(item.Stock) || null, ...rubroOfConcept(item) },
    updated_at: new Date().toISOString(),
  };
}

/** Precio de venta de un concepto de Contabilium en esa empresa (pesos, con y sin IVA), o null. */
export function priceFromConcept(item = {}, company = '') {
  const sku = String(item.Codigo ?? item.codigo ?? '').trim().toUpperCase().replace(/\s+/g, '');
  const precioFinal = Number(item.PrecioFinal) || 0;
  if (!sku || !(precioFinal > 0)) return null;
  return { sku, company, nombre: String(item.Nombre ?? '').trim().slice(0, 200), precio: Number(item.Precio) || null, precio_final: precioFinal, updated_at: new Date().toISOString() };
}

export async function syncCosts(environment, http, store, { deadline, now = Date.now, pause = 450 } = {}) {
  const rows = await store.select(`crm_system_status?select=detail&key=eq.${COSTS_KEY}`).catch(() => []);
  const detail = rows?.[0]?.detail && typeof rows[0].detail === 'object' ? rows[0].detail : {};
  const companies = detail.companies || {};
  // 01/12 (Felipe): compra > Contabilium > a mano: solo el costo de compra no se pisa con el de Contabilium.
  const locked = new Set((await store.select('product_costs?select=sku&source=eq.compra&limit=5000').catch(() => [])).map((row) => row.sku));
  const results = [];
  for (const company of CONTABILIUM_COMPANIES) {
    if (now() > deadline - 4000) break;
    const credentials = companyCredentials(environment, company.key);
    if (!credentials) continue;
    const state = companies[company.key] || {};
    const today = arToday(now());
    if (state.doneOn === today) continue; // una vuelta completa por día y empresa
    let page = Number(state.page) || 1;
    let saved = Number(state.saved) || 0;
    let error = null;
    let finished = false;
    try {
      const accessToken = await token(credentials, http);
      while (now() < deadline - 3000) {
        const response = await http(`${API}/api/conceptos/search?filtro=&page=${page}&pageSize=50`, { headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' }, signal: AbortSignal.timeout(REQUEST_TIMEOUT) });
        if (!response.ok) throw new Error(`conceptos: ${await errorText(response)}`);
        const body = await response.json().catch(() => null);
        const items = Array.isArray(body?.Items) ? body.Items : [];
        const bySku = new Map(items.map((item) => costFromConcept(item, company.key)).filter((row) => row && !locked.has(row.sku)).map((row) => [row.sku, row]));
        // 01/12: el precio de venta de cada empresa (mismo SKU, mismo precio): se guarda aparte, para todos los SKU.
        const prices = [...new Map(items.map((item) => priceFromConcept(item, company.key)).filter(Boolean).map((row) => [row.sku, row])).values()];
        if (prices.length) await store.upsert('contabilium_precios', prices).catch(() => {}); // sin la tabla, sigue igual
        const costs = [...bySku.values()];
        if (costs.length) { await store.upsert('product_costs', costs); saved += costs.length; }
        const totalPages = Number(body?.TotalPage ?? body?.totalPage);
        if (!items.length || items.length < 50 || (Number.isFinite(totalPages) && page >= totalPages)) { finished = true; break; }
        page += 1;
        if (pause) await new Promise((resolve) => setTimeout(resolve, pause));
      }
    } catch (caught) { error = String(caught?.message || caught).slice(0, 200); }
    companies[company.key] = finished ? { doneOn: today, page: 1, saved: 0, lastSaved: saved, at: new Date(now()).toISOString(), error } : { ...state, page, saved, error, at: new Date(now()).toISOString() };
    results.push({ company: company.key, finished, saved, error });
    if (!finished) break;
  }
  await store.upsert('crm_system_status', [{ key: COSTS_KEY, ok: results.every((row) => !row.error), last_run_at: new Date(now()).toISOString(), detail: { companies } }]);
  return results;
}

export async function contabiliumCostsCron(request, environment = process.env, http = fetch, { now = Date.now } = {}) {
  const secret = environment.CRON_SECRET;
  if (!secret || !safeEqual(request.headers?.authorization || '', `Bearer ${secret}`)) return { status: 401, body: { error: 'No autorizado.' } };
  const results = await syncCosts(environment, http, db(environment, http), { deadline: now() + 48000, now });
  return { status: 200, body: { ok: results.every((row) => !row.error), results } };
}
