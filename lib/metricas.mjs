// Métricas primero (7/12) en el servidor: lee lo justo de la base para el árbol de métricas (src/metricas.mjs) y el
// público objetivo por línea, y guarda la foto en crm_system_status ('metricas-negocio' y 'publicos-objetivo').
// SOLO LEE tablas que la app ya usa (con la clave de servicio) y escribe únicamente esas dos claves. Sin IA, sin costo.
// Se refresca: en la primera vuelta del día de Sistemas y procesos (cron de la mesa chica, si la foto tiene más de
// FRESH_HOURS) o a mano (mesa-chica op 'metricas', administradores). RRHH nunca se guarda en la foto compartida.
import { serviceHeaders } from './corporate-auth.mjs';
import { AREA_KPI_GROUPS, FRESH_HOURS, KPI_GROUPS, METRICAS_KEY, PRIVATE_GROUPS, PUBLICOS_KEY, kpiValues, publicosObjetivo } from '../src/metricas.mjs';
import { SALUD_KEY, riskSnapshot } from '../src/client-health.mjs';

const DAY = 86400000;
const addDays = (today, n) => new Date(Date.parse(`${today}T12:00:00Z`) + n * DAY).toISOString().slice(0, 10);

async function pages(store, path, max = 10) {
  const out = [];
  for (let page = 0; page < max; page += 1) {
    const rows = await store.select(`${path}&limit=1000&offset=${page * 1000}`);
    out.push(...(rows || []));
    if (!rows || rows.length < 1000) break;
  }
  return out;
}
async function selectRecibos(environment, http, path) {
  const response = await http(`${environment.SUPABASE_URL}/rest/v1/${path}`, { headers: serviceHeaders(environment, { 'Accept-Profile': 'recibos' }) });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}
// Solo apodo y vendedor (nunca los tokens de ml_accounts).
const accountNames = async (store) => (await store.select('ml_accounts?select=seller_id,nickname&limit=50').catch(() => [])) || [];
const status = async (store, key) => (await store.select(`crm_system_status?select=detail,updated_at,last_run_at&key=eq.${key}`).catch(() => []))?.[0] || null;

/** Qué hay que leer para cada grupo. */
const NEEDS = {
  ventas: ['comps', 'clientes', 'quotes'],
  canales: ['mlMetrics', 'mlAds', 'mlHealth', 'mlQuestions', 'shopify'],
  marketing: ['mlAds', 'mlQuestions', 'waInbound', 'shopify', 'mlMetrics'],
  finanzas: ['debts', 'comps'],
  cobranzas: ['debts', 'comps', 'pagos'],
  compras: ['stock', 'ventasCodigo', 'orders', 'conciliacion'],
  produccion: ['produccion', 'produccionEventos', 'entregas'],
  rrhh: ['legajos', 'vacaciones'],
  coach: ['notes', 'desk'],
  sistemas: ['integraciones'],
};

/**
 * Lee lo que necesitan los grupos pedidos. once(key, load) permite reusar lo que el tablero de la mesa ya leyó
 * (misma clave → misma promesa). Cada lectura es tolerante: si falla queda null y la métrica dice «sin dato».
 */
export async function loadKpiData(store, { groups = Object.keys(KPI_GROUPS), today, environment = process.env, http = fetch, once = null } = {}) {
  const cache = new Map();
  const memo = once || ((key, load) => { if (!cache.has(key)) cache.set(key, load().catch(() => null)); return cache.get(key); });
  const soft = (key, load) => Promise.resolve(memo(`kpi:${key}`, load)).catch(() => null);
  const loaders = {
    comps: () => pages(store, `contabilium_comprobantes?select=company,id,tipo,fecha,cliente,cliente_id,total,neto,moneda,tc&fecha=gte.${addDays(today, -60)}&order=fecha.desc,id.asc`, 8),
    clientes: () => pages(store, 'clientes_compras?select=company,cliente_id,ultima_compra,compras_6m,compras_12m,compras_total&order=company,cliente_id', 8),
    quotes: () => store.select(`sales_quotes?select=id,quote_number,client_name,client_cuit,issued_at,created_at,status&created_at=gte.${addDays(today, -120)}&limit=3000`),
    debts: () => pages(store, 'contabilium_comprobantes?select=company,id,numero,cliente_id,cliente,tipo,fecha,total,saldo,moneda,tc,synced_at,asociado,vendedor,origen&saldo=neq.0&order=fecha.asc,id.asc', 6),
    pagos: () => selectRecibos(environment, http, `pagos?select=estado,created_at&created_at=gte.${addDays(today, -90)}&limit=3000`),
    mlMetrics: async () => {
      const rows = await store.select(`ml_account_metrics?select=seller_id,taken_on,data&taken_on=gte.${addDays(today, -3)}&order=taken_on.desc&limit=60`);
      const names = await accountNames(store);
      const nick = new Map(names.map((row) => [String(row.seller_id), row.nickname]));
      const latest = new Map();
      for (const row of rows || []) if (!latest.has(row.seller_id)) latest.set(row.seller_id, { ...row, nickname: nick.get(String(row.seller_id)) || '' });
      return [...latest.values()];
    },
    mlAds: async () => (await store.select('crm_system_status?select=detail&key=like.ml-ads:*&limit=20') || []).map((row) => ({ ...(row.detail || {}), nickname: row.detail?.nickname })),
    mlHealth: () => pages(store, 'ml_item_health?select=quality_level,px_color&order=id', 4),
    mlQuestions: () => pages(store, `ml_questions?select=asked_at,answered_at&asked_at=gte.${addDays(today, -30)}&order=id`, 3),
    waInbound: async () => { const rows = await store.select(`whatsapp_events?select=customer_wa_id&direction=eq.inbound&created_at=gte.${addDays(today, -30)}&limit=5000`); return new Set((rows || []).map((row) => row.customer_wa_id)).size; },
    shopify: () => store.select(`shopify_pedidos?select=created_at,cancelado&created_at=gte.${addDays(today, -30)}&limit=1000`),
    stock: async () => (await status(store, 'contabilium-stock'))?.detail || null,
    ventasCodigo: () => pages(store, 'contabilium_ventas_por_codigo?select=codigo,unidades_3m&unidades_3m=gt.0&order=codigo', 3),
    orders: () => store.select('purchase_orders?select=status,eta,is_test&limit=1000'),
    conciliacion: async () => (await status(store, 'stock-conciliacion'))?.detail || null,
    produccion: () => store.select(`produccion_ordenes?select=fecha_ingreso,fecha_prometida,entregado_at,estado&created_at=gte.${addDays(today, -200)}&limit=2000`),
    produccionEventos: () => store.select(`produccion_eventos?select=tipo,etapa,dias,estandar,motivo&created_at=gte.${addDays(today, -90)}&limit=5000`),
    entregas: () => store.select(`entregas_pedidos?select=estado,estado_desde,created_at,fecha_despacho&created_at=gte.${addDays(today, -60)}&limit=3000`),
    legajos: () => store.select('rrhh_legajos?select=estado,baja_fecha&limit=1000'),
    vacaciones: () => store.select(`rrhh_vacaciones?select=estado&hasta=gte.${addDays(today, -1)}&limit=2000`),
    notes: () => store.select(`team_shared_notes?select=outcome,noted_at&noted_at=gte.${addDays(today, -14)}&limit=2000`),
    desk: () => store.select('agent_items?select=estado,creado&estado=eq.pendiente&limit=2000'),
    integraciones: () => store.select('crm_system_status?select=key,ok,last_run_at,detail&key=like.integration:*&limit=300'),
  };
  const keys = [...new Set(groups.flatMap((group) => NEEDS[group] || []))];
  const values = await Promise.all(keys.map((key) => soft(key, loaders[key])));
  return Object.fromEntries(keys.map((key, index) => [key, values[index]]));
}

/** Valores de hoy de los grupos de un área (para su tablero). */
export async function areaKpis(area, { store, today, environment, http, once } = {}) {
  const groups = AREA_KPI_GROUPS[area] || [];
  if (!groups.length) return {};
  const data = await loadKpiData(store, { groups, today, environment, http, once });
  return kpiValues(groups, data, today);
}

/** Lee la foto guardada (o null). */
export async function readMetricas(store) {
  const [metricas, publicos] = await Promise.all([status(store, METRICAS_KEY), status(store, PUBLICOS_KEY)]);
  return { metricas: metricas?.detail || null, publicos: publicos?.detail || null };
}

/** Lo que lee el público objetivo: renglones directos de 12 meses (+ ML de las cuentas de hogar), comprobantes, clientes, ML. */
async function loadPublicData(store, today) {
  const since = addDays(today, -365);
  const soft = (promise) => promise.catch(() => []);
  const [items, hogar, comps, clientes, mlItems, questions] = await Promise.all([
    soft(pages(store, `contabilium_items?select=company,comprobante_id,codigo,nombre,neto_usd,signo,canal&fecha=gte.${since}&canal=eq.directo&order=company,comprobante_id,linea`, 15)),
    soft(pages(store, `contabilium_items?select=company,comprobante_id,codigo,nombre,neto_usd,signo,canal&fecha=gte.${since}&canal=eq.ml&company=eq.COMARG&order=comprobante_id,linea`, 4)),
    soft(pages(store, `contabilium_comprobantes?select=company,id,cliente_id,cliente,fecha&fecha=gte.${since}&order=fecha.asc,id.asc`, 8)),
    soft(pages(store, 'clientes_compras?select=company,cliente_id,provincia,ciudad&order=company,cliente_id', 8)),
    soft(pages(store, 'ml_items?select=id,title,sold_quantity,seller_id&status=eq.active&order=id', 4)),
    soft(pages(store, `ml_questions?select=item_id,question&asked_at=gte.${addDays(today, -90)}&order=id`, 4)),
  ]);
  // Las cuentas de hogar (COMARG, FOAMHOME, HOMEARG1) se marcan por vendedor de ML.
  const names = await accountNames(store);
  const hogarSellers = new Set(names.filter((row) => /COMARG|FOAMHOME|HOMEARG/i.test(String(row.nickname || ''))).map((row) => String(row.seller_id)));
  return { items: [...items, ...hogar], comps, clientes, mlItems: mlItems.map((row) => ({ ...row, hogar: hogarSellers.has(String(row.seller_id)) })), questions, today };
}

/** 05/12: Salud del cliente para la Mesa chica (Ventas y Cobranzas): ventas de 24 meses, saldos, cobros del año, fichas y BCRA. */
export async function loadHealthData(store, today) {
  const soft = (promise) => promise.catch(() => []);
  const [rows, saldoRows, pagadas, fichas, bcraRows] = await Promise.all([
    soft(pages(store, `contabilium_comprobantes?select=company,numero,cliente_id,cliente,tipo,fecha,total,moneda,tc&fecha=gte.${addDays(today, -731)}&or=(tipo.like.FC*,tipo.like.NC*,tipo.eq.COT)&numero=not.like.*-00000000&order=company,id`, 15)),
    soft(pages(store, 'contabilium_comprobantes?select=company,id,numero,cliente_id,cliente,tipo,fecha,total,saldo,moneda,tc,synced_at,asociado,vendedor,origen&saldo=neq.0&order=fecha.asc,id.asc', 6)),
    soft(pages(store, `contabilium_comprobantes?select=company,cliente_id,cliente,tipo,numero,fecha,saldo,synced_at,origen&saldo=eq.0&fecha=gte.${addDays(today, -365)}&or=(tipo.like.FC*,tipo.like.COT*,tipo.like.ND*)&order=company,id`, 8)),
    soft(pages(store, 'clientes_compras?select=company,cliente_id,razon_social,cuit&order=company,cliente_id', 12)),
    soft(pages(store, 'bcra_deudores?select=cuit,situacion_max,cheques_sin_pagar,estado,error&order=cuit', 3)),
  ]);
  return { rows, saldoRows, pagadas, fichas, bcraRows, today };
}

/** Calcula y guarda la foto de métricas (sin RRHH) y el público objetivo. */
export async function refreshMetricas(store, { today, environment = process.env, http = fetch, now = Date.now() } = {}) {
  const groups = Object.keys(KPI_GROUPS).filter((group) => !PRIVATE_GROUPS.has(group));
  const [data, publicData, healthData] = await Promise.all([loadKpiData(store, { groups, today, environment, http }), loadPublicData(store, today), loadHealthData(store, today).catch(() => null)]);
  const values = kpiValues(groups, data, today, now);
  const publicos = publicosObjetivo(publicData);
  const at = new Date(now).toISOString();
  let salud = null;
  try { salud = healthData ? riskSnapshot(healthData) : null; } catch { salud = null; }
  await store.upsert('crm_system_status', [
    { key: METRICAS_KEY, ok: true, last_run_at: at, detail: { at, today, values } },
    { key: PUBLICOS_KEY, ok: true, last_run_at: at, detail: { ...publicos, computedAt: at } },
    ...(salud ? [{ key: SALUD_KEY, ok: true, last_run_at: at, detail: { ...salud, at } }] : []),
  ]);
  return { ok: true, at, groups: groups.length, lines: publicos.lines.length };
}

/** Solo si la foto tiene más de FRESH_HOURS (lo llama la vuelta de Sistemas y procesos). */
export async function refreshMetricasIfStale(store, options = {}) {
  const now = options.now || Date.now();
  const row = await status(store, METRICAS_KEY);
  const at = Date.parse(row?.detail?.at || row?.last_run_at || '');
  if (Number.isFinite(at) && now - at < FRESH_HOURS * 3600000) return { ok: true, skipped: 'fresca' };
  return refreshMetricas(store, { ...options, now });
}
