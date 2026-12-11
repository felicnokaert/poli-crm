import { saveBnaDay } from './bna-dollar.mjs';
// Alertas persistentes (24/10): corre después de las actualizaciones del día y también a mano (Felipe). Lee lo que ya
// se copió en la base, arma la lista (src/crm-alerts.mjs), la compara con la de ayer y la guarda en crm_alerts.
import { db } from './mercadolibre.mjs';
import { authenticatedCorporateUser } from './corporate-auth.mjs';
import { isAdminEmail } from './admin-users.mjs';
import { buildCrmAlerts, reconcile } from '../src/crm-alerts.mjs';
import { HEALTH_SOURCES } from '../src/data-health.mjs';
import { alertasDePrecios, controlPrecios } from '../src/precio-control.mjs';
import { fetchBnaRate } from './bna-dollar.mjs';
import { tcAlerts } from '../src/control-tc.mjs';
import { controlesAlerts } from '../src/control-comprobantes.mjs';
import { controlesFromStore } from './contabilium-controles.mjs';
import { refreshCobranzaVencidos } from './cobranza-vencidos.mjs';
import { fullHistoryRows } from '../src/ml-full.mjs';

const PAGE = 1000;

// Trae todas las filas de a páginas (PostgREST corta en 1.000). Si la tabla todavía no existe, devuelve vacío.
async function readAll(store, table, columns, order = 'id') {
  const rows = [];
  for (let offset = 0; offset < 20000; offset += PAGE) {
    let page;
    try { page = await store.select(`${table}?select=${columns}&order=${order}&limit=${PAGE}&offset=${offset}`); } catch { return rows; }
    rows.push(...page);
    if (page.length < PAGE) break;
  }
  return rows;
}

// Última fecha guardada de cada fuente (una consulta corta por tabla; si la tabla no existe queda vacía).
async function latestDates(store) {
  const out = {};
  await Promise.all(HEALTH_SOURCES.map(async (source) => {
    try {
      const [row] = await store.select(`${source.table}?select=${source.column}&order=${source.column}.desc.nullslast&limit=1`);
      out[source.id] = row?.[source.column] || null;
    } catch { out[source.id] = null; }
  }));
  return out;
}

// 04/12 (tipo de cambio) + 05/12 (importes y punto de venta): los controles del agente contador, de 60 días.
async function exchangeRateAlerts(store, environment, http, now) {
  const result = await controlesFromStore(store, { environment, http, now });
  return [...tcAlerts(result.tc), ...controlesAlerts(result)];
}

export async function refreshAlerts(environment = process.env, http = fetch, store = db(environment, http), now = Date.now()) {
  const latest = await latestDates(store);
  const [mlItems, mlMetrics, accounts, products, variants, orders, checkouts, days, statusRows, previous, competitors, catalog] = await Promise.all([
    readAll(store, 'ml_items', 'id,seller_id,sku,variation_skus,title,price,status,clips_count,pictures_count,description_length,health,available_quantity,sold_quantity,visits_30d,item_updated_at,logistic_type,permalink'),
    readAll(store, 'ml_account_metrics', 'seller_id,taken_on,data', 'taken_on.desc'),
    readAll(store, 'ml_accounts', 'seller_id,nickname,expires_at,last_sync_at,last_refresh_at', 'seller_id'),
    readAll(store, 'shopify_products', 'id,title,handle,status,description_length,seo_title,seo_description,media_count,total_inventory,tracks_inventory'),
    readAll(store, 'shopify_variants', 'id,product_id,sku,price,inventory_quantity,inventory_policy,weight_grams'),
    readAll(store, 'shopify_orders', '*'),
    readAll(store, 'shopify_checkouts', '*'),
    readAll(store, 'shopify_daily', 'day,orders,amount', 'day'),
    readAll(store, 'crm_system_status', 'key,last_run_at,ok,detail', 'key'),
    readAll(store, 'crm_alerts', '*', 'type'),
    readAll(store, 'ml_competitor_items', 'id,seller_nickname,title,shipping_change,shipping_changed_at'),
    readAll(store, 'ml_catalog_status', 'item_id,seller_id,product_name,our_price,status,price_to_win,cheapest_price,winner_price,winner_is_ours', 'item_id'),
  ]);
  const mlNames = Object.fromEntries(accounts.map((row) => [String(row.seller_id), row.nickname]));
  // 03/12: Full (ventas de 30 días por publicación y mínimo en Full por SKU; si la columna no existe, readAll devuelve vacío).
  const [mlEconomics, fullMinRows] = await Promise.all([
    readAll(store, 'ml_item_economics', 'id,units_30d'),
    readAll(store, 'stock_sku_config', 'sku,full_minimo', 'sku'),
  ]);
  // 05/12: pedidos abiertos de Entregas que quedaron trabados (impreso o despachado). Sin la tabla, sigue sin ellos.
  const entregas = await readAll(store, 'entregas_pedidos', 'id,codigo,cliente,estado,estado_desde,fecha_despacho,deposito_salida&estado=in.(impreso,despachado)', 'codigo');
  const fullMinimos = Object.fromEntries(fullMinRows.filter((row) => row.full_minimo != null).map((row) => [String(row.sku).toUpperCase(), Number(row.full_minimo)]));
  const alerts = buildCrmAlerts({ mlEconomics, fullMinimos, mlItems, mlMetrics, mlNames, products, variants, orders, checkouts, days, statusRows, competitors, catalog, latest, accounts, entregas }, now);
  // 01/12 (Felipe): control de precios: mismo SKU, mismo precio; Contabilium contra la app; app más cara que ML/Shopify.
  try {
    const rate = await fetchBnaRate(http);
    const [lista, precios] = await Promise.all([readAll(store, 'v_precio_minorista', 'sku,nombre,precio_final_usd', 'sku'), readAll(store, 'contabilium_precios', 'sku,company,precio_final', 'sku')]);
    const ml = mlItems.flatMap((row) => [row.sku, ...(Array.isArray(row.variation_skus) ? row.variation_skus : [])].filter(Boolean).map((sku) => ({ sku, price: row.price, status: row.status })));
    if (lista.length) alerts.push(...alertasDePrecios(controlPrecios({ lista, contabilium: precios, ml, shopify: variants, rate: rate || 0 })));
  } catch { /* sin control de precios, el resto de las alertas sigue */ }
  // 04/12 (Felipe, agente contador): comprobantes en dólares y LP de 60 días con el TC distinto del BNA del día o de su factura.
  try { alerts.push(...await exchangeRateAlerts(store, environment, http, now)); } catch { /* sin el control, el resto sigue */ }
  // 05/12 (Felipe, cobranzas): clientes con facturas de más de 30 días → Entregas y Mostrador avisan que no sale sin
  // autorización (vista cobranza_frenos). Sin la migración, la foto igual se guarda y no se usa.
  try { await refreshCobranzaVencidos(store, now); } catch { /* sin la foto, el resto sigue */ }
  // 03/12 (Yuliani): foto diaria del stock y las vendidas de cada publicación en Full (tablero de reposición:
  // «vende menos» y «sin ventas hace 60 días»). Sin la tabla todavía, sigue igual.
  try {
    const fotos = fullHistoryRows(mlItems, new Date(now - 3 * 3600000).toISOString().slice(0, 10));
    for (let i = 0; i < fotos.length; i += 500) await store.upsert('ml_full_history', fotos.slice(i, i + 500));
  } catch { /* sin ml_full_history */ }
  const { upserts, resolved } = reconcile(previous, alerts, new Date(now).toISOString());
  await store.upsert('crm_alerts', upserts);
  for (const item of resolved) {
    await store.patch('crm_alerts', `type=eq.${encodeURIComponent(item.type)}&entity_id=eq.${encodeURIComponent(item.entity_id)}`, { resolved_at: new Date(now).toISOString() });
  }
  return { ok: true, active: upserts.length, resolved: resolved.length, high: upserts.filter((alert) => alert.severity === 'alta').length };
}

export async function alertsAdmin(request, environment = process.env, http = fetch) {
  const caller = await authenticatedCorporateUser(request, environment, http);
  if (!caller?.id) return { status: 401, body: { error: 'Sesión no autorizada.' } };
  if (!isAdminEmail(caller.email)) return { status: 403, body: { error: 'Solo un administrador puede actualizar las alertas.' } };
  try {
    return { status: 200, body: await refreshAlerts(environment, http) };
  } catch (error) {
    return { status: 502, body: { error: String(error?.message || error).slice(0, 300) } };
  }
}

export async function alertsCron(request, environment = process.env, http = fetch) {
  // 04/12: de paso guarda el dólar BNA del día para Cobros (recibos.tipo_cambio). Un fallo acá no frena las alertas.
  const dolar = await saveBnaDay(environment, http).catch(() => ({ ok: false }));
  // 5/12: de respaldo, manda los avisos que quedaron en espera por un día no hábil (si el cron de las 8 no corrió).
  const avisos = await import('./pending-notices-flush.mjs').then((m) => m.flushPendingNotices({ store: db(environment, http), environment, http })).catch((error) => ({ ok: false, error: String(error?.message || error).slice(0, 160) }));
  // 07/12: vistas de Gerencia → Explorar que alguien pidió recibir cada lunes (una vez por semana, primer día hábil).
  const explorar = await import('./explore-schedule.mjs').then((m) => m.sendDueSchedules({ environment, http })).catch((error) => ({ ok: false, error: String(error?.message || error).slice(0, 160) }));
  // 07/12: informes de tesorería de los lunes (tenencias y cheques, saldos P8, MAS TIN), primer día hábil de la semana.
  const tenencias = await import('./tesoreria-informes.mjs').then((m) => m.tenenciasSemanalSiToca({ environment, http })).catch((error) => ({ ok: false, error: String(error?.message || error).slice(0, 160) }));
  // 11/12: tareas automáticas por evento (presupuesto enviado, factura de compra, remito de MAS TIN). Apagado de fábrica.
  const tareas = await import('./tareas-evento.mjs').then((m) => m.runTareasEvento({ environment, http })).catch((error) => ({ ok: false, error: String(error?.message || error).slice(0, 160) }));
  // 11/12: recibos de sueldo que llegan por mail (apagado de fábrica; hasta 6 mails por pasada).
  const recibos = await import('./rrhh-recibos-mail.mjs').then((m) => m.runRecibosMail({ environment, http })).catch((error) => ({ ok: false, error: String(error?.message || error).slice(0, 160) }));
  try { return { status: 200, body: { ...(await refreshAlerts(environment, http)), dolar, avisos, explorar, tenencias, tareas, recibos } }; }
  catch (error) { return { status: 200, body: { ok: false, error: String(error?.message || error).slice(0, 300) } }; }
}
