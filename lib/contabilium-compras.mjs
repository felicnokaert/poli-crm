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
