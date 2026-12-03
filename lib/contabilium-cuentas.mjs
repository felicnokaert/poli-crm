// Cuentas corrientes de clientes y de proveedores (03/12, Felipe: «fijate bien si los saldos son correctos, como cliente
// y como proveedor; tenemos 4 cuentas»). La app solo copia VENTAS de Contabilium: no hay ninguna ruta confirmada de
// cuenta corriente ni de compras/proveedores más allá de /api/proveedores/search (prueba del 30/11; el proyecto público
// contabilium-mcp también usa /api/proveedores/obtener?id=). Esta prueba, de SOLO LECTURA (solo GET), recorre las rutas
// candidatas en las 4 empresas y guarda en crm_system_status key contabilium-cuentas, por empresa y ruta: estado HTTP,
// cantidad de filas, nombres de campo y, si alguna trae saldos, los totales por cliente/proveedor (id, nombre, saldo en
// pesos y en dólares; nada más: ni CUIT, ni mails, ni teléfonos).
// Cron `contabilium-cuentas` (pg_cron: select public.crm_call_cron('contabilium-cuentas', 50000)); con &empresa=X prueba
// solo esa. Sin empresa, sigue por las que hace más que no se prueban hasta agotar el tiempo (Vercel corta a los 60 s).
import { safeEqual } from './safe-equal.mjs';
import { ITEM_COMPANIES, contabiliumToken, store as storeFor } from './contabilium-items.mjs';

export const CUENTAS_KEY = 'contabilium-cuentas';
const API = 'https://rest.contabilium.com';
const CALL_MS = 8000;
const PARALLEL = 4;
const MAX_PAGES = 10;
const MAX_ROWS = 400;
const USD_MONEDAS = new Set(['12756', '14654', '57213', '86154']);

/** Rutas candidatas. `confirmada` = ya se vio responder (30/11) o la usa contabilium-mcp; el resto es a prueba. */
export function cuentasPaths({ cliente = '', proveedor = '', desde = '2025-01-01', hasta = '2030-01-01' } = {}) {
  const c = encodeURIComponent(cliente); const p = encodeURIComponent(proveedor);
  const fechas = `fechaDesde=${desde}&fechaHasta=${hasta}&page=1&pageSize=50`;
  const rows = [
    // Clientes / cuenta corriente
    { grupo: 'clientes', path: `/api/clientes/search?filtro=&page=1&pageSize=50`, confirmada: true },
    cliente && { grupo: 'clientes', path: `/api/clientes/${c}` },
    cliente && { grupo: 'clientes', path: `/api/clientes/obtener?id=${c}` },
    cliente && { grupo: 'clientes', path: `/api/clientes/cuentaCorriente?id=${c}` },
    cliente && { grupo: 'clientes', path: `/api/clientes/getCuentaCorriente?id=${c}` },
    cliente && { grupo: 'clientes', path: `/api/clientes/saldo?id=${c}` },
    cliente && { grupo: 'clientes', path: `/api/cuentacorriente/search?idCliente=${c}&page=1&pageSize=50` },
    cliente && { grupo: 'clientes', path: `/api/reportes/cuentaCorriente?idCliente=${c}` },
    { grupo: 'clientes', path: `/api/cuentasCorrientes/search?page=1&pageSize=50` },
    { grupo: 'clientes', path: `/api/reportes/cuentaCorrienteClientes?page=1&pageSize=50` },
    { grupo: 'clientes', path: `/api/reportes/saldosClientes?page=1&pageSize=50` },
    { grupo: 'clientes', path: `/api/reportes/deudores?page=1&pageSize=50` },
    { grupo: 'clientes', path: `/api/cobranzas/search?${fechas}` },
    { grupo: 'clientes', path: `/api/recibos/search?${fechas}` },
    // Proveedores / compras
    { grupo: 'proveedores', path: `/api/proveedores/search?filtro=&page=1&pageSize=50`, confirmada: true },
    proveedor && { grupo: 'proveedores', path: `/api/proveedores/obtener?id=${p}`, confirmada: true },
    proveedor && { grupo: 'proveedores', path: `/api/proveedores/${p}` },
    proveedor && { grupo: 'proveedores', path: `/api/proveedores/cuentaCorriente?id=${p}` },
    proveedor && { grupo: 'proveedores', path: `/api/proveedores/getCuentaCorriente?id=${p}` },
    proveedor && { grupo: 'proveedores', path: `/api/proveedores/saldo?id=${p}` },
    { grupo: 'proveedores', path: `/api/compras/search?${fechas}` },
    { grupo: 'proveedores', path: `/api/comprobantesCompra/search?${fechas}` },
    { grupo: 'proveedores', path: `/api/comprobantesDeCompra/search?${fechas}` },
    { grupo: 'proveedores', path: `/api/gastos/search?${fechas}` },
    { grupo: 'proveedores', path: `/api/egresos/search?${fechas}` },
    { grupo: 'proveedores', path: `/api/pagos/search?${fechas}` },
    { grupo: 'proveedores', path: `/api/ordenesPago/search?${fechas}` },
    { grupo: 'proveedores', path: `/api/reportes/cuentaCorrienteProveedores?page=1&pageSize=50` },
    { grupo: 'proveedores', path: `/api/reportes/saldosProveedores?page=1&pageSize=50` },
  ];
  const hide = (path) => {
    let shown = path;
    // Solo donde va el id (…/{id} o …=id): nunca dentro de una fecha.
    const swap = (id, label) => { if (/^\d+$/.test(id)) shown = shown.replace(new RegExp(`([/=])${id}(?=$|[?&])`, 'g'), `$1${label}`); };
    swap(c, '{cliente}'); swap(p, '{proveedor}');
    return shown;
  };
  return rows.filter(Boolean).map((row) => ({ ...row, shown: hide(row.path) }));
}

/** «1.066.400,00», «1066400.5» o número → número; null si no es un importe. */
export function amountOf(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  const text = String(value ?? '').trim();
  if (!text) return null;
  const normalized = /^-?[\d.]+,\d+$/.test(text) ? text.replace(/\./g, '').replace(',', '.') : text;
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : null;
}

const SALDO_KEY = /saldo|deuda|adeudado|pendiente/i;
const listOf = (body) => (Array.isArray(body) ? body : Array.isArray(body?.Items) ? body.Items : Array.isArray(body?.items) ? body.items : null);
const keysOf = (value) => (value && typeof value === 'object' && !Array.isArray(value) ? Object.keys(value).slice(0, 60) : []);

/**
 * Saldo de UNA fila (cliente, proveedor o renglón de cuenta corriente): { id, nombre, ARS, USD, campos } o null si la
 * fila no trae ningún campo de saldo. Solo id, nombre e importes: nunca CUIT, mail ni teléfono.
 */
export function saldoRow(item = {}) {
  if (!item || typeof item !== 'object') return null;
  const campos = Object.keys(item).filter((key) => SALDO_KEY.test(key) && amountOf(item[key]) !== null);
  if (!campos.length) return null;
  const out = { id: String(item.Id ?? item.ID ?? item.IdCliente ?? item.IDCliente ?? item.IdProveedor ?? item.IDProveedor ?? ''), nombre: String(item.RazonSocial ?? item.NombreFantasia ?? item.Nombre ?? item.Cliente ?? item.Proveedor ?? '').slice(0, 80), ARS: 0, USD: 0, campos };
  const usdRow = USD_MONEDAS.has(String(item.IDMoneda ?? item.IdMoneda ?? ''));
  for (const key of campos) {
    const value = amountOf(item[key]);
    if (/dolar|dólar|usd|u\$s/i.test(key)) out.USD += value;
    else if (/peso|ars/i.test(key)) out.ARS += value;
    else if (usdRow) out.USD += value;
    else out.ARS += value;
  }
  out.ARS = Math.round(out.ARS * 100) / 100; out.USD = Math.round(out.USD * 100) / 100;
  return out;
}

/** Lo que se guarda de una respuesta: filas, campos y (si hay) saldos. */
export function summarizeBody(body) {
  const list = listOf(body);
  const sample = list ? list[0] : body;
  const saldos = (list || (body && typeof body === 'object' ? [body] : [])).map(saldoRow).filter(Boolean);
  return {
    filas: list ? (typeof body?.TotalItems === 'number' ? body.TotalItems : list.length) : (body && typeof body === 'object' ? 1 : 0),
    paginas: typeof body?.TotalPage === 'number' ? body.TotalPage : null,
    campos: keysOf(sample),
    camposArriba: list && !Array.isArray(body) ? keysOf(body) : [],
    saldos,
  };
}

async function getJson(http, url, accessToken) {
  try {
    const response = await http(url, { method: 'GET', headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' }, signal: AbortSignal.timeout(CALL_MS) });
    const text = await response.text().catch(() => '');
    if (!response.ok) return { status: response.status, error: /<html/i.test(text) ? 'html' : text.slice(0, 120) };
    try { return { status: response.status, body: JSON.parse(text) }; } catch { return { status: response.status, error: 'no es JSON' }; }
  } catch (caught) { return { status: 0, error: String(caught?.message || caught).slice(0, 120) }; }
}

/** Prueba una ruta; si es una lista con saldos, sigue las páginas (hasta MAX_PAGES / MAX_ROWS o el tiempo). */
export async function probePath(http, accessToken, route, { deadline = Infinity, now = Date.now } = {}) {
  const first = await getJson(http, `${API}${route.path}`, accessToken);
  const out = { grupo: route.grupo, path: route.shown || route.path, confirmada: Boolean(route.confirmada), status: first.status };
  if (first.error !== undefined) return { ...out, error: first.error };
  const summary = summarizeBody(first.body);
  Object.assign(out, { filas: summary.filas, campos: summary.campos, camposArriba: summary.camposArriba });
  let saldos = summary.saldos;
  if (saldos.length && /[?&]page=1(&|$)/.test(route.path) && summary.paginas > 1) {
    for (let page = 2; page <= Math.min(summary.paginas, MAX_PAGES) && saldos.length < MAX_ROWS && now() < deadline; page += 1) {
      const next = await getJson(http, `${API}${route.path.replace(/([?&])page=1(&|$)/, `$1page=${page}$2`)}`, accessToken);
      if (next.error !== undefined) break;
      saldos = saldos.concat(summarizeBody(next.body).saldos);
    }
  }
  const conCampo = saldos.length;
  saldos = saldos.filter((row) => Math.abs(row.ARS) > 0.005 || Math.abs(row.USD) > 0.005);
  if (conCampo) out.filasConCampoSaldo = conCampo;
  if (saldos.length) {
    out.saldos = saldos.slice(0, MAX_ROWS).map(({ id, nombre, ARS, USD }) => ({ id, nombre, ARS, USD }));
    out.camposSaldo = [...new Set(saldos.flatMap((row) => row.campos))];
    out.total = { ARS: Math.round(saldos.reduce((sum, row) => sum + row.ARS, 0) * 100) / 100, USD: Math.round(saldos.reduce((sum, row) => sum + row.USD, 0) * 100) / 100 };
    out.recortado = saldos.length > MAX_ROWS || (summary.paginas || 0) > MAX_PAGES;
  }
  return out;
}

const firstId = (body) => { const list = listOf(body); const item = list?.[0]; return item ? String(item.Id ?? item.ID ?? '') : ''; };

/** Una empresa: token, un cliente con saldo (de nuestra copia) y un proveedor (de la API) de ejemplo, y todas las rutas. */
export async function probeCompany(company, environment, http, db, { deadline = Infinity, now = Date.now } = {}) {
  const started = now();
  const accessToken = await contabiliumToken(environment, company, http);
  let cliente = '';
  try {
    const [row] = await db.select(`contabilium_comprobantes?select=cliente_id&company=eq.${encodeURIComponent(company)}&saldo=gt.0.5&tipo=like.FC*&numero=not.like.*-00000000&order=fecha.desc&limit=1`);
    cliente = String(row?.cliente_id || '');
  } catch { /* sin cliente de ejemplo: se prueban solo las rutas generales */ }
  const proveedores = await getJson(http, `${API}/api/proveedores/search?filtro=&page=1&pageSize=5`, accessToken);
  const proveedor = proveedores.body ? firstId(proveedores.body) : '';
  const hasta = new Date(now()).toISOString().slice(0, 10);
  const routes = cuentasPaths({ cliente, proveedor, desde: `${Number(hasta.slice(0, 4)) - 1}-01-01`, hasta });
  const results = new Array(routes.length);
  let next = 0;
  const worker = async () => {
    while (next < routes.length) {
      const index = next; next += 1;
      if (now() > deadline) { results[index] = { grupo: routes[index].grupo, path: routes[index].shown, status: null, error: 'sin tiempo' }; continue; }
      results[index] = await probePath(http, accessToken, routes[index], { deadline, now });
      if (results[index].status === 429) deadline = 0; // Contabilium pide calma: el resto queda para la próxima
    }
  };
  await Promise.all(Array.from({ length: PARALLEL }, worker));
  const responden = results.filter((row) => row.status >= 200 && row.status < 300);
  return {
    company,
    at: new Date(now()).toISOString(),
    ms: now() - started,
    ejemplo: { cliente: Boolean(cliente), proveedor: Boolean(proveedor) },
    responden: responden.map((row) => row.path),
    conSaldos: responden.filter((row) => row.saldos?.length).map((row) => row.path),
    results,
  };
}

/** Orden de las empresas: la pedida, o las que nunca se probaron / hace más que no se prueban. */
export function companiesToProbe(previous = {}, empresa = '') {
  const wanted = String(empresa || '').trim().toUpperCase();
  if (wanted) return ITEM_COMPANIES.includes(wanted) ? [wanted] : [];
  return [...ITEM_COMPANIES].sort((a, b) => String(previous?.[a]?.at || '').localeCompare(String(previous?.[b]?.at || '')));
}

export async function contabiliumCuentasCron(request, environment = process.env, http = fetch, { now = Date.now, db = null } = {}) {
  const secret = environment.CRON_SECRET;
  if (!secret || !safeEqual(request.headers?.authorization || '', `Bearer ${secret}`)) return { status: 401, body: { error: 'No autorizado.' } };
  const store = db || storeFor(environment, http);
  const started = now();
  const limit = started + 46000;
  let previous = {};
  try { previous = (await store.select(`crm_system_status?key=eq.${CUENTAS_KEY}&select=detail`))?.[0]?.detail?.empresas || {}; } catch { previous = {}; }
  const order = companiesToProbe(previous, request.query?.empresa);
  if (!order.length) return { status: 400, body: { error: 'Empresa inválida (POLIPLAST, COMARG, FOAMFACTORY o POLIOCHO).' } };
  const empresas = { ...previous };
  const done = [];
  for (const company of order) {
    if (done.length && now() > limit - 22000) break; // no empezar otra empresa sin tiempo para terminarla
    try { empresas[company] = await probeCompany(company, environment, http, store, { deadline: Math.min(limit, now() + 30000), now }); }
    catch (error) { empresas[company] = { company, at: new Date(now()).toISOString(), error: String(error?.message || error).slice(0, 200) }; }
    done.push(company);
    const at = new Date(now()).toISOString();
    const ok = Object.values(empresas).some((row) => row?.responden?.length);
    await store.upsert('crm_system_status', [{ key: CUENTAS_KEY, ok, last_run_at: at, detail: { at, empresas } }]).catch(() => {});
  }
  const resumen = done.map((company) => ({ company, error: empresas[company]?.error, responden: empresas[company]?.responden || [], conSaldos: empresas[company]?.conSaldos || [] }));
  return { status: 200, body: { ok: resumen.every((row) => !row.error), resumen, faltan: ITEM_COMPANIES.filter((company) => !empresas[company]) } };
}
