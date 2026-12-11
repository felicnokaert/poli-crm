// Compras ↔ Contabilium (11/12, Felipe y Diego: «traer de Contabilium las órdenes de compra y las compras de cada
// empresa»). En el pasado las rutas de compras dieron 404 (lib/purchase-reader.mjs). Esto es SOLO LECTURA:
//  - probeCompras: prueba con GET las rutas posibles de órdenes de compra y comprobantes de compra en una empresa y deja
//    qué contestó cada una (estado, forma de la respuesta, total; sin importes ni datos) en crm_system_status key
//    'contabilium-compras-probe'. Si alguna devuelve una lista, la recuerda como la ruta buena de ese tipo.
//  - syncCompras: con la ruta buena (si la hay), copia las 4 empresas a la tabla espejo contabilium_compras
//    (migración 20261211_contabilium_compras.sql). Sin ruta buena o sin la tabla, no hace nada y lo dice.
// Nunca escribe en Contabilium.
import { ITEM_COMPANIES, contabiliumToken, store as serviceStore } from './contabilium-items.mjs';

const API = 'https://rest.contabilium.com';
export const PROBE_KEY = 'contabilium-compras-probe';
const CALL_MS = 9000;

const arDay = (now) => new Date(now - 3 * 3600000).toISOString().slice(0, 10);

/** Rutas que se prueban (GET). {desde} y {hasta} se completan con los últimos 60 días. */
export function comprasProbePaths(desde, hasta) {
  const q = (base) => `${base}${base.includes('?') ? '&' : '?'}page=1&pageSize=5`;
  const dates = `fechaDesde=${desde}&fechaHasta=${hasta}`;
  return [
    ['oc', q('/api/ordenesdecompra/search?filtro=')],
    ['oc', q(`/api/ordenesdecompra/search?filtro=&${dates}`)],
    ['oc', q('/api/ordenesCompra/search?filtro=')],
    ['oc', q('/api/ordenescompra/search?filtro=')],
    ['oc', q('/api/ordenDeCompra/search?filtro=')],
    ['oc', q('/api/ordenes/search?filtro=')],
    ['oc', q(`/api/comprobantes/search?filtro=&tipo=OC&${dates}`)],
    ['compra', q(`/api/compras/search?filtro=&${dates}`)],
    ['compra', q('/api/compras/search?filtro=')],
    ['compra', q(`/api/comprobantescompra/search?filtro=&${dates}`)],
    ['compra', q(`/api/comprobantesCompras/search?filtro=&${dates}`)],
    ['compra', q(`/api/gastos/search?filtro=&${dates}`)],
    ['compra', q(`/api/proveedores/comprobantes/search?filtro=&${dates}`)],
    ['pago', q(`/api/pagos/search?filtro=&${dates}`)],
    ['pago', q(`/api/ordenesdepago/search?filtro=&${dates}`)],
  ];
}

const listOf = (body) => (Array.isArray(body) ? body : Array.isArray(body?.Items) ? body.Items : Array.isArray(body?.items) ? body.items : null);

/** Forma de la respuesta sin datos: nombres de campo y tipos del primer elemento. */
export function shapeOf(body) {
  const list = listOf(body);
  const first = list ? list[0] : body;
  if (!first || typeof first !== 'object') return list ? 'lista vacía' : typeof body;
  return Object.keys(first).slice(0, 40).map((key) => `${key}:${Array.isArray(first[key]) ? 'lista' : first[key] === null ? 'null' : typeof first[key]}`).join(', ');
}

async function getJson(http, path, accessToken, ms = CALL_MS) {
  const response = await http(`${API}${path}`, { method: 'GET', headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' }, signal: AbortSignal.timeout(ms) });
  const text = await response.text().catch(() => '');
  let body = null;
  try { body = text ? JSON.parse(text) : null; } catch { body = null; }
  return { status: response.status, ok: response.ok, body, isJson: body !== null };
}

/** Prueba las rutas en UNA empresa (en paralelo, cada una con su tiempo). */
export async function probeCompras(environment = process.env, http = fetch, { company = 'POLIPLAST', db = null, now = Date.now } = {}) {
  const target = ITEM_COMPANIES.includes(company) ? company : 'POLIPLAST';
  const accessToken = await contabiliumToken(environment, target, http);
  const hasta = arDay(now());
  const desde = arDay(now() - 60 * 86400000);
  const results = await Promise.all(comprasProbePaths(desde, hasta).map(async ([kind, path]) => {
    const shown = path.replace(desde, '{desde}').replace(hasta, '{hasta}');
    try {
      const { status, ok, body, isJson } = await getJson(http, path, accessToken);
      const list = ok && isJson ? listOf(body) : null;
      return { kind, path: shown, template: path.replace(desde, '{desde}').replace(hasta, '{hasta}'), status, works: Boolean(list), count: list ? list.length : null, total: typeof body?.TotalItems === 'number' ? body.TotalItems : null, shape: ok ? (isJson ? shapeOf(body) : 'no es JSON') : null };
    } catch (caught) { return { kind, path: shown, status: 0, works: false, shape: String(caught?.message || caught).slice(0, 100) }; }
  }));
  const best = (kind) => results.find((row) => row.kind === kind && row.works && row.count) || results.find((row) => row.kind === kind && row.works) || null;
  const routes = { oc: best('oc')?.template || '', compra: best('compra')?.template || '', pago: best('pago')?.template || '' };
  const at = new Date(now()).toISOString();
  const detail = { at, company: target, results: results.map(({ template, ...row }) => row), routes };
  const store = db || (environment.SUPABASE_URL ? serviceStore(environment, http) : null);
  if (store) await store.upsert('crm_system_status', [{ key: PROBE_KEY, ok: Boolean(routes.oc || routes.compra), last_run_at: at, detail }]).catch(() => {});
  return detail;
}

const str = (value, max = 160) => String(value ?? '').trim().slice(0, max);
const numOf = (value) => { const parsed = Number(value); return Number.isFinite(parsed) ? parsed : null; };
const dayOf = (value) => { const text = str(value, 30); return /^\d{4}-\d{2}-\d{2}/.test(text) ? text.slice(0, 10) : null; };
const pick = (item, names) => { for (const name of names) if (item?.[name] != null && item[name] !== '') return item[name]; return null; };

/**
 * Una fila de Contabilium (forma desconocida: se lee con tolerancia) → fila del espejo. kind 'oc' | 'compra'.
 * Estado tal cual lo dice Contabilium (Pendiente, Aceptado, Pagado, Conciliado…).
 */
export function compraRow(item = {}, company = '', kind = 'compra') {
  const id = str(pick(item, ['Id', 'ID', 'id', 'IdComprobante', 'IDComprobante']), 40);
  if (!id) return null;
  const moneda = str(pick(item, ['Moneda', 'IDMoneda', 'IdMoneda']), 10);
  return {
    company, kind, id,
    numero: str(pick(item, ['Numero', 'NumeroComprobante', 'NroComprobante', 'Nro', 'NumeroOrden']), 40) || null,
    tipo: str(pick(item, ['Tipo', 'TipoFc', 'TipoComprobante']), 20) || null,
    fecha: dayOf(pick(item, ['FechaEmision', 'Fecha', 'FechaAlta', 'FechaComprobante'])),
    proveedor: str(pick(item, ['RazonSocial', 'Proveedor', 'NombreProveedor', 'Nombre']), 160) || null,
    cuit: str(pick(item, ['NroDoc', 'Cuit', 'CUIT', 'NroDocumento']), 20).replace(/\D/g, '') || null,
    moneda: /^(2|usd|u\$s|dolar)/i.test(moneda) ? 'USD' : moneda ? 'ARS' : null,
    tc: numOf(pick(item, ['TipoDeCambio', 'TipoCambio', 'Cotizacion', 'TC'])),
    total: numOf(pick(item, ['ImporteTotalNeto', 'Total', 'ImporteTotal', 'TotalComprobante'])),
    neto: numOf(pick(item, ['ImporteTotalBruto', 'Neto', 'Subtotal'])),
    estado: str(pick(item, ['Estado', 'EstadoOrden', 'Status']), 40) || null,
    orden_ref: str(pick(item, ['IdOrdenCompra', 'NumeroOrdenCompra', 'OrdenCompra']), 40) || null,
    raw: item,
    synced_at: new Date().toISOString(),
  };
}

/** Copia las 4 empresas con la ruta que encontró la prueba (hasta `pages` páginas de 50 por tipo y empresa). */
export async function syncCompras(environment = process.env, http = fetch, { db = null, now = Date.now, pages = 4, budgetMs = 45000 } = {}) {
  const store = db || serviceStore(environment, http);
  const [probe] = await store.select(`crm_system_status?select=detail&key=eq.${PROBE_KEY}&limit=1`).catch(() => []);
  const routes = probe?.detail?.routes || {};
  const kinds = ['oc', 'compra'].filter((kind) => routes[kind]);
  if (!kinds.length) return { ok: false, reason: 'Todavía no hay una ruta de Contabilium que devuelva órdenes de compra ni compras: tocá «Probar Contabilium» (si todas dan 404, Contabilium no las da por API).', saved: 0 };
  const deadline = now() + budgetMs;
  const hasta = arDay(now());
  const desde = arDay(now() - 365 * 86400000);
  const summary = [];
  let saved = 0;
  for (const company of ITEM_COMPANIES) {
    let accessToken;
    try { accessToken = await contabiliumToken(environment, company, http); } catch (error) { summary.push({ company, error: String(error?.message || error).slice(0, 120) }); continue; }
    for (const kind of kinds) {
      const rows = [];
      let error = '';
      for (let page = 1; page <= pages && now() < deadline; page += 1) {
        const path = routes[kind].replace('{desde}', desde).replace('{hasta}', hasta).replace(/page=\d+/, `page=${page}`).replace(/pageSize=\d+/, 'pageSize=50');
        try {
          const { ok, status, body } = await getJson(http, path, accessToken, 12000);
          if (!ok) { error = `HTTP ${status}`; break; }
          const list = listOf(body) || [];
          rows.push(...list.map((item) => compraRow(item, company, kind)).filter(Boolean));
          if (list.length < 50) break;
        } catch (caught) { error = String(caught?.message || caught).slice(0, 120); break; }
      }
      if (rows.length) {
        try { await store.upsert('contabilium_compras', rows); saved += rows.length; }
        catch (caught) { return { ok: false, reason: /does not exist|schema cache|could not find/i.test(String(caught?.message)) ? 'Falta aplicar la migración 20261211_contabilium_compras.sql (tabla espejo).' : String(caught?.message || caught), saved }; }
      }
      summary.push({ company, kind, rows: rows.length, error });
    }
  }
  return { ok: true, saved, summary };
}

/** Guarda la lista de proveedores (op 'proveedores') en el espejo contabilium_proveedores. Si falta la tabla, no pasa nada. */
export async function saveSupplierDirectory(environment = process.env, http = fetch, rows = [], { db = null } = {}) {
  if (!rows.length || !environment.SUPABASE_URL) return { saved: 0 };
  const store = db || serviceStore(environment, http);
  const at = new Date().toISOString();
  const out = rows.map((row) => ({ key: row.cuit || row.name.toLowerCase(), name: row.name, fantasia: row.fantasia || null, cuit: row.cuit || null, ciudad: row.ciudad || null, provincia: row.provincia || null, telefono: row.telefono || null, email: row.email || null, companies: row.companies || [row.company].filter(Boolean), synced_at: at }));
  try {
    for (let index = 0; index < out.length; index += 500) await store.upsert('contabilium_proveedores', out.slice(index, index + 500));
    return { saved: out.length };
  } catch { return { saved: 0 }; }
}

// ── «Traer todo de Contabilium» (11/12, Felipe: «UN botón, sin ir empresa por empresa») ─────────────────────────────
// Proveedores, órdenes de compra y compras de las 4 empresas, por tandas cortas (cada pedido < 45 s). El avance queda
// en crm_system_status key 'contabilium-compras-traer': cortar y volver a tocar sigue donde quedó. Lo que Contabilium
// no da por API (órdenes y compras dieron 404 en las pruebas) no se pide: se dice qué falta y por qué.
// Después lo mantiene al día comprasDiario (dentro del reloj existente 'contabilium-historico'): una empresa por vuelta,
// una vez por día, solo los últimos 10 días de órdenes y compras, y los proveedores una vez por semana.
export const TRAER_KEY = 'contabilium-compras-traer';
const FULL_SINCE = '2015-01-01';
const RECENT_DAYS = 10;
const KIND_TEXT = { proveedores: 'proveedores', oc: 'órdenes de compra', compra: 'compras' };

/** Pasos del plan: por empresa, proveedores y (si la prueba encontró la ruta) órdenes y compras. */
export function traerPlan(routes = {}) {
  const steps = [];
  for (const company of ITEM_COMPANIES) {
    steps.push({ id: `${company}:proveedores`, company, kind: 'proveedores' });
    for (const kind of ['oc', 'compra']) if (routes[kind]) steps.push({ id: `${company}:${kind}`, company, kind });
  }
  return steps;
}

/** Qué falta por API y por qué (texto para la pantalla). Vacío si las dos rutas andan. */
export function missingText(probe = null) {
  const routes = probe?.routes || {};
  const lacks = ['oc', 'compra'].filter((kind) => !routes[kind]);
  if (!lacks.length) return '';
  const names = lacks.map((kind) => KIND_TEXT[kind]).join(' ni ');
  if (!probe?.at) return `Todavía no se probó si Contabilium da ${names} por API.`;
  return `Contabilium no da ${names} por API: se probaron ${(probe.results || []).filter((row) => lacks.includes(row.kind)).length} rutas el ${new Date(probe.at).toLocaleDateString('es-AR')} y respondieron «no existe» (404) o sin lista. Se trajeron solo los proveedores; las órdenes y compras siguen cargándose en la app.`;
}

/** Resumen por paso para la pantalla («POLIPLAST: proveedores ✓, órdenes 3/5…»). */
export function traerSummary(state = {}, plan = []) {
  return plan.map((step) => {
    const info = state.steps?.[step.id] || {};
    return { id: step.id, company: step.company, kind: step.kind, label: KIND_TEXT[step.kind], done: Boolean(info.done), rows: info.rows || 0, page: info.page || 0, error: info.error || '' };
  });
}

/** Guarda proveedores de UNA empresa sumando la empresa a la lista de las que ya lo tenían (no la pisa). */
export async function saveSuppliersMerged(store, rows = [], company = '') {
  if (!rows.length) return 0;
  const existing = new Map();
  try {
    for (let offset = 0; offset < 10000; offset += 1000) {
      const page = await store.select(`contabilium_proveedores?select=key,companies&order=key&limit=1000&offset=${offset}`);
      for (const row of page || []) existing.set(row.key, row.companies || []);
      if (!page || page.length < 1000) break;
    }
  } catch { /* sin la tabla: se guarda igual (y falla abajo con el motivo) */ }
  const at = new Date().toISOString();
  const byKey = new Map();
  for (const row of rows) {
    const key = row.cuit || row.name.toLowerCase();
    const prev = byKey.get(key);
    byKey.set(key, prev ? { ...prev, telefono: prev.telefono || row.telefono || null, email: prev.email || row.email || null } : { key, name: row.name, fantasia: row.fantasia || null, cuit: row.cuit || null, ciudad: row.ciudad || null, provincia: row.provincia || null, telefono: row.telefono || null, email: row.email || null, companies: [...new Set([...(existing.get(key) || []), company])], synced_at: at });
  }
  const out = [...byKey.values()];
  for (let index = 0; index < out.length; index += 500) await store.upsert('contabilium_proveedores', out.slice(index, index + 500));
  return out.length;
}

/** Páginas de órdenes o compras de una empresa desde `page`, hasta el tiempo. Devuelve { rows, page, done, error }. */
async function pagesOf({ route, company, kind, accessToken, http, store, desde, hasta, page = 1, deadline, now, maxPages = 20 }) {
  let saved = 0;
  let current = page;
  for (let turn = 0; turn < maxPages && now() < deadline - 13000; turn += 1) {
    const path = route.replace('{desde}', desde).replace('{hasta}', hasta).replace(/page=\d+/, `page=${current}`).replace(/pageSize=\d+/, 'pageSize=50');
    const { ok, status, body } = await getJson(http, path, accessToken, 12000);
    if (!ok) return { saved, page: current, done: false, error: `HTTP ${status}` };
    const list = listOf(body) || [];
    const rows = list.map((item) => compraRow(item, company, kind)).filter(Boolean);
    if (rows.length) { await store.upsert('contabilium_compras', rows); saved += rows.length; }
    if (list.length < 50) return { saved, page: current, done: true, error: '' };
    current += 1;
  }
  return { saved, page: current, done: false, error: '' };
}

async function readState(store, key) {
  const [row] = await store.select(`crm_system_status?select=detail&key=eq.${key}&limit=1`).catch(() => []);
  return row?.detail && typeof row.detail === 'object' ? row.detail : null;
}
const saveState = (store, key, detail, ok = true) => { const at = new Date().toISOString(); return store.upsert('crm_system_status', [{ key, ok, detail, last_run_at: at, updated_at: at }]).catch(() => {}); };

/**
 * Una tanda de «Traer todo». op 'status' solo lee el avance (no llama a Contabilium). reset: empieza de cero.
 * Si nunca se probó qué rutas da Contabilium, la primera tanda hace la prueba (una empresa, ~10 s).
 */
export async function traerTodo(environment = process.env, http = fetch, { db = null, now = Date.now, reset = false, statusOnly = false, budgetMs = 40000 } = {}) {
  const store = db || serviceStore(environment, http);
  const started = now();
  const deadline = started + budgetMs;
  let probe = await readState(store, PROBE_KEY);
  let state = await readState(store, TRAER_KEY) || {};
  const view = () => {
    const plan = traerPlan(probe?.routes || {});
    const steps = traerSummary(state, plan);
    return { ok: true, startedAt: state.startedAt || '', finishedAt: state.finishedAt || '', done: Boolean(steps.length) && steps.every((step) => step.done), steps, missing: missingText(probe), probeAt: probe?.at || '', daily: state.daily || null };
  };
  if (statusOnly) return view();
  if (!probe?.at) {
    try { probe = await probeCompras(environment, http, { db: store, now }); }
    catch (error) { probe = { at: '', routes: {}, error: String(error?.message || error).slice(0, 120) }; }
  }
  const plan = traerPlan(probe?.routes || {});
  if (reset || !state.startedAt || (state.finishedAt && plan.every((step) => state.steps?.[step.id]?.done))) state = { startedAt: new Date(now()).toISOString(), steps: {}, daily: state.daily || null };
  const steps = { ...(state.steps || {}) };
  const hasta = arDay(now());
  const tokens = {};
  for (const step of plan) {
    if (steps[step.id]?.done) continue;
    if (now() > deadline - 15000) break;
    const info = { ...(steps[step.id] || {}) };
    try {
      if (step.kind === 'proveedores') {
        const { companySuppliers } = await import('./contabilium-proveedores.mjs');
        const result = await companySuppliers(step.company, environment, http, { deadline: deadline - 5000, now });
        if (result.complete) { info.rows = await saveSuppliersMerged(store, result.rows, step.company); info.done = true; info.error = ''; }
        else info.error = 'no alcanzó el tiempo: sigue en la próxima tanda';
      } else {
        tokens[step.company] ||= await contabiliumToken(environment, step.company, http);
        const result = await pagesOf({ route: probe.routes[step.kind], company: step.company, kind: step.kind, accessToken: tokens[step.company], http, store, desde: FULL_SINCE, hasta, page: info.page || 1, deadline, now });
        info.rows = (info.rows || 0) + result.saved;
        info.page = result.page;
        info.done = result.done;
        info.error = result.error;
      }
    } catch (error) {
      const text = String(error?.message || error);
      info.error = /does not exist|schema cache|could not find/i.test(text) ? 'falta aplicar la migración 20261211_contabilium_compras.sql' : text.slice(0, 120);
    }
    info.at = new Date(now()).toISOString();
    steps[step.id] = info;
    if (info.error && !info.done) break; // un error corta la tanda; la próxima reintenta ese paso
  }
  state = { ...state, steps };
  if (plan.every((step) => steps[step.id]?.done)) state.finishedAt = new Date(now()).toISOString();
  await saveState(store, TRAER_KEY, state, !Object.values(steps).some((info) => info.error && !info.done));
  return view();
}

/**
 * Mantenerlo al día (lo llama el reloj 'contabilium-historico', que ya corre). Una empresa por vuelta, una vez por día:
 * órdenes y compras de los últimos 10 días (si la API las da) y, una vez por semana, su lista de proveedores.
 * Si no queda tiempo (deadline), no hace nada.
 */
export async function comprasDiario(environment = process.env, http = fetch, { db = null, now = Date.now, deadline = now() + 20000 } = {}) {
  if (now() > deadline - 15000) return { skipped: 'sin tiempo' };
  const store = db || serviceStore(environment, http);
  const today = arDay(now());
  const state = await readState(store, TRAER_KEY) || {};
  const daily = { ...(state.daily || {}) };
  const company = ITEM_COMPANIES.find((name) => daily[name]?.day !== today);
  if (!company) return { skipped: 'al día' };
  const probe = await readState(store, PROBE_KEY);
  const routes = probe?.routes || {};
  const entry = { ...(daily[company] || {}), day: today };
  const done = [];
  try {
    const accessToken = await contabiliumToken(environment, company, http);
    const desde = arDay(now() - RECENT_DAYS * 86400000);
    for (const kind of ['oc', 'compra']) {
      if (!routes[kind] || now() > deadline - 13000) continue;
      const result = await pagesOf({ route: routes[kind], company, kind, accessToken, http, store, desde, hasta: today, page: 1, deadline, now, maxPages: 2 });
      done.push(`${KIND_TEXT[kind]} ${result.saved}`);
    }
    const weekAgo = arDay(now() - 7 * 86400000);
    if ((!entry.proveedores || entry.proveedores < weekAgo) && now() < deadline - 12000) {
      const { companySuppliers } = await import('./contabilium-proveedores.mjs');
      const result = await companySuppliers(company, environment, http, { deadline: deadline - 3000, now });
      if (result.complete) { await saveSuppliersMerged(store, result.rows, company); entry.proveedores = today; done.push(`proveedores ${result.rows.length}`); }
    }
    entry.error = '';
  } catch (error) { entry.error = String(error?.message || error).slice(0, 120); }
  daily[company] = entry;
  await saveState(store, TRAER_KEY, { ...state, daily });
  return { company, done, error: entry.error };
}
