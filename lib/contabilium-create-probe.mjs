// 1/12 (Felipe y el orquestador): ¿la API de Contabilium deja CREAR comprobantes? Prueba de SOLO LECTURA.
// Nunca hace POST salvo el /token de siempre: a cada ruta candidata le pide GET y OPTIONS. Un 405 («método no
// permitido») dice que la ruta existe y espera otro método (POST); un 404, que no existe; 401/403, que falta permiso.
// Además lee un comprobante real y guarda solo su forma (nombres de campo y tipos, sin valores) como molde del cuerpo.
// Resultado en crm_system_status key contabilium-create-probe.
export const CREATE_PROBE_KEY = 'contabilium-create-probe';
const API = 'https://rest.contabilium.com';
const QA_API = 'https://rest-qa.contabilium.com';
const TIMEOUT = 12000;

export const CREATE_PATHS = [
  '/api/comprobantes/crear',
  '/api/comprobantes/crearBorrador',
  '/api/comprobantes/borrador',
  '/api/comprobantes/emitir',
  '/api/comprobantes/emitirFE',
  '/api/comprobantes/autorizar',
  '/api/comprobantes/obtenerCAE',
  '/api/comprobantes/notaCredito',
  '/api/ordenesVenta/crear',
  '/api/ordenesVenta/emitirFE',
  '/api/presupuestos/crear',
  '/api/remitos/crear',
  '/notificador/ecommerce',
];

// Solo nombres de campo y tipos: nunca importes, clientes ni CUIT.
export function typeShape(value, depth = 0) {
  if (Array.isArray(value)) return value.length ? [depth < 3 ? typeShape(value[0], depth + 1) : 'object'] : [];
  if (value && typeof value === 'object') {
    if (depth >= 3) return 'object';
    return Object.fromEntries(Object.entries(value).slice(0, 60).map(([key, item]) => [key, item === null ? 'null' : typeShape(item, depth + 1)]));
  }
  return typeof value;
}

export function verdict(get, options) {
  const statuses = [get, options].map((row) => row?.status || 0);
  const allow = options?.allow || get?.allow || '';
  // 2/12: un «Allow» sin POST (GET,PUT,DELETE) con GET 400 es la ruta /{id} tomando el nombre como id: NO existe.
  if (/POST/i.test(allow)) return 'existe (espera POST)';
  if (allow && get?.status === 400) return 'no existe (lo toma como /{id})';
  if (get?.status === 405) return 'existe (espera POST)';
  if (statuses.includes(401) || statuses.includes(403)) return 'sin permiso';
  if (statuses.some((status) => status >= 200 && status < 300)) return 'responde';
  if (statuses.every((status) => status === 404)) return 'no existe';
  return 'no se sabe';
}

export async function probeCreate({ company, credentials, token, http, store, now = Date.now }) {
  if (!credentials) return { error: 'faltan las claves en Vercel' };
  const accessToken = await token(credentials, http);
  const headers = { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' };
  const call = async (url, method) => {
    if (method !== 'GET' && method !== 'OPTIONS') throw new Error('La prueba solo lee.');
    try {
      const response = await http(url, { method, headers, signal: AbortSignal.timeout(TIMEOUT) });
      const text = await response.text().catch(() => '');
      return { status: response.status, allow: response.headers?.get?.('allow') || '', text: text.slice(0, 200) };
    } catch (caught) { return { status: 0, text: String(caught?.message || caught).slice(0, 120) }; }
  };
  const routes = [];
  for (const path of CREATE_PATHS) {
    const get = await call(`${API}${path}`, 'GET');
    const options = await call(`${API}${path}`, 'OPTIONS');
    routes.push({ path, get: get.status, options: options.status, allow: options.allow || get.allow, verdict: verdict(get, options), message: get.status >= 400 ? get.text : '' });
  }
  // Molde: la forma del último comprobante (búsqueda y detalle).
  let template = null;
  try {
    const to = new Date(now()).toISOString().slice(0, 10);
    const from = new Date(now() - 15 * 86400000).toISOString().slice(0, 10);
    const list = await http(`${API}/api/comprobantes/search?fechaDesde=${from}&fechaHasta=${to}&page=1&pageSize=1`, { headers, signal: AbortSignal.timeout(TIMEOUT) });
    const body = list.ok ? await list.json().catch(() => null) : null;
    const first = body?.Items?.[0];
    if (first?.Id) {
      const detail = await http(`${API}/api/comprobantes/${encodeURIComponent(first.Id)}`, { headers, signal: AbortSignal.timeout(TIMEOUT) });
      template = { status: detail.status, shape: detail.ok ? typeShape(await detail.json().catch(() => null)) : null, listShape: typeShape(first) };
    } else template = { status: list.status, shape: null };
  } catch (caught) { template = { status: 0, error: String(caught?.message || caught).slice(0, 120) }; }
  // ¿Hay entorno de prueba? Solo se mira si el servidor responde; nunca se le mandan las claves.
  let qa;
  try { const response = await http(`${QA_API}/`, { method: 'GET', signal: AbortSignal.timeout(TIMEOUT) }); qa = { status: response.status }; }
  catch (caught) { qa = { status: 0, error: String(caught?.message || caught).slice(0, 120) }; }
  const at = new Date(now()).toISOString();
  const detail = { at, company: company.key, routes, template, qa };
  await store.upsert('crm_system_status', [{ key: CREATE_PROBE_KEY, ok: routes.some((row) => row.verdict === 'existe (espera POST)'), last_run_at: at, detail }]);
  return detail;
}
