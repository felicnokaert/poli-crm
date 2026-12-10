// Alertas persistentes del CRM (24/10). Junta lo que ya se calcula por separado (Mercado Libre, Shopify, actualizaciones
// automáticas) en una sola lista con gravedad, y la compara con la de ayer para saber desde cuándo dura cada una.
// Solo avisa: no cambia nada en ningún canal. Reglas de autonomía de Felipe: precios, pausas y activaciones se aprueban a mano.
import { buildAlerts as mlSummaryAlerts, latestBySeller } from './ml-summary.mjs';
import { boardRows, periodTotals, summarize, issueLabel } from './shopify-board.mjs';
import { pendingOrders } from './shopify-operation.mjs';
import { priceCross, priceSummary } from './shopify-prices.mjs';
import { integrationsStatus, needsAttention } from './integrations-status.mjs';
import { evaluate, HEALTH_SOURCES, ageText } from './data-health.mjs';
import { channelStockAlerts } from './channel-stock.mjs';
import { fullAlerts } from './ml-full.mjs';
import { recentShippingChanges } from './ml-shipping-change.mjs';
import { catalogView } from './ml-catalog-view.mjs';
import { entregasTrabadosAlerts } from './entregas-trabados.mjs';
import { vercelUsageAlerts } from './vercel-usage.mjs';
import { estadoTalonario, talonarioDe } from './mastin-docs.mjs';

export const SEVERITY = { alta: 0, media: 1, baja: 2 };
export const SEVERITY_LABEL = { alta: 'Urgente', media: 'Importante', baja: 'Para mejorar' };

const money = (value) => Math.round(value).toLocaleString('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 });
const argentinaDay = (now) => new Date(now - 3 * 3600000).toISOString().slice(0, 10);

// Las de Mercado Libre vienen de ml-summary (mismas reglas que el Resumen): urgentes = alta, consejos = baja.
function mlAlerts({ mlItems, mlMetrics, mlNames }) {
  const metricsBySeller = Object.fromEntries(Object.entries(latestBySeller(mlMetrics)).map(([seller, row]) => [seller, row.data]));
  const nickname = mlNames || {};
  return mlSummaryAlerts({ metricsBySeller, items: mlItems, nickname }).map((alert) => ({
    type: `ml-${alert.key}`, entity_id: '', source: 'ml',
    severity: alert.level === 'urgent' ? 'alta' : 'baja',
    title: alert.text, detail: alert.detail || '',
    link: { view: 'mercadolibre', issue: alert.issue || '' },
  }));
}

// Chequeo diario de Mercado Libre (1/12, Felipe: «que arme la lista de lo que tenés que hacer vos»). Lo que pide una
// decisión de una persona: publicaciones de catálogo mal ubicadas (otra presentación o precio raro), las activas que
// perdemos el catálogo y las activas sin SKU (no se cruzan con Shopify, el cotizador ni Contabilium).
export function mlDailyCheck({ catalog = [], mlItems = [], mlNames = {} }) {
  const out = [];
  const active = new Set(mlItems.filter((item) => item.status === 'active').map((item) => String(item.id)));
  const view = catalogView(catalog, { items: mlItems, nickname: mlNames }).rows;
  const review = view.filter((row) => row.issue);
  const name = (row) => `${String(row.product_name).slice(0, 50)}${row.account ? ` (${row.account})` : ''}`;
  if (review.length) {
    out.push({
      type: 'ml-catalogo-revisar', entity_id: '', source: 'ml', severity: 'media',
      title: `${review.length} publicaci${review.length === 1 ? 'ón' : 'ones'} de catálogo para revisar (otra presentación o precio raro)`,
      detail: `Por ejemplo: ${review.slice(0, 3).map(name).join('; ')}. Un pack dentro de la página de 1 unidad no gana nunca: sacalo de ese producto de catálogo o corregí el precio.`,
      link: { view: 'mercadolibre', tab: 'competencia' },
    });
  }
  const losing = view.filter((row) => !row.issue && !row.ownWinner && row.status === 'competing' && active.has(String(row.item_id)));
  if (losing.length) {
    out.push({
      type: 'ml-catalogo-perdemos', entity_id: '', source: 'ml', severity: losing.length >= 5 ? 'media' : 'baja',
      title: `Perdemos el catálogo en ${losing.length} publicaci${losing.length === 1 ? 'ón activa' : 'ones activas'}`,
      detail: `Las que menos hay que bajar: ${[...losing].sort((a, b) => Math.abs(a.cut?.pct ?? 100) - Math.abs(b.cut?.pct ?? 100)).slice(0, 3).map((row) => `${name(row)}${row.cut ? ` (bajar ${Math.abs(row.cut.pct).toLocaleString('es-AR')} %)` : ''}`).join('; ')}. Los precios se cambian a mano.`,
      link: { view: 'mercadolibre', tab: 'competencia' },
    });
  }
  const noSku = mlItems.filter((item) => item.status === 'active' && !String(item.sku || '').trim() && !(Array.isArray(item.variation_skus) && item.variation_skus.some((entry) => entry?.sku)));
  if (noSku.length) {
    out.push({
      type: 'ml-sin-sku', entity_id: '', source: 'ml', severity: 'baja',
      title: `${noSku.length} publicaci${noSku.length === 1 ? 'ón activa' : 'ones activas'} de Mercado Libre sin SKU`,
      detail: 'Sin SKU no se cruzan con Shopify, el cotizador ni el costo de Contabilium. Cargalo en Mercado Libre (también en cada variación).',
      link: { view: 'mercadolibre', issue: 'sin-sku' },
    });
  }
  return out;
}

// Un competidor cambió de envío en los últimos 7 días (pasó a Full o a envío gratis): puede afectar nuestra posición.
function competitorShippingAlerts(rows, now) {
  return recentShippingChanges(rows, now).map((row) => ({
    type: 'ml-envio-competidor', entity_id: row.id, source: 'ml', severity: 'media',
    title: `${row.seller_nickname || 'Un competidor'} ${row.shipping_change}${row.title ? `: ${String(row.title).slice(0, 60)}` : ''}`,
    detail: 'Un envío mejor suele mejorar su posición y sus ventas. Mirá si conviene igualarlo.', link: { view: 'mercadolibre' },
  }));
}

function shopifyAlerts({ products, variants, orders, checkouts, days, now, mlItems = [] }) {
  const out = [];
  // Regla de precios: Shopify = Mercado Libre − 10 % (solo avisa cuántos productos activos se salieron).
  const prices = priceSummary(priceCross({ products, variants, mlItems }));
  if (prices.toChangeActive > 0) {
    out.push({
      type: 'shopify-precio-ml', entity_id: '', source: 'shopify', severity: prices.toChangeActive >= 10 ? 'media' : 'baja',
      title: `${prices.toChangeActive} variantes activas de Shopify fuera de la regla de precio (ML −10 %)`,
      detail: `${prices.lower} para bajar y ${prices.raise} para subir. Se ven en Productos y canales → Productos, filtro «Shopify fuera de la regla».`, link: { view: 'productos', filter: 'shopify-regla' },
    });
  }
  for (const order of pendingOrders(orders, now)) {
    const late = order.kind === 'retiro' ? `retiro sin retirar hace ${order.days} días` : order.hours >= 48 ? `sin despachar hace ${order.days} días` : `sin despachar hace ${order.hours} h`;
    out.push({
      type: 'shopify-pedido', entity_id: order.id, source: 'shopify',
      severity: 'baja', // 26/10 (Felipe): Brenda ve y despacha los pedidos; no son trabajo de Felipe ni van al plan del día
      title: `Pedido ${order.name}: ${late}`, detail: `Pagado, ${money(order.total || 0)}. Los pedidos los atiende Brenda; acá solo se ven.`,
      link: { view: 'shopify', tab: 'operacion' },
    });
  }
  // 30/11 (Felipe): sin aviso de carritos abandonados (no trae datos del comprador).
  const rows = boardRows(products, variants);
  const counts = summarize(rows).issueCounts;
  const rules = [['precio_cero', 'alta'], ['stock_cero', 'media'], ['sku_repetido', 'media'], ['sin_foto', 'baja'], ['sin_descripcion', 'baja'], ['sin_peso', 'baja']];
  for (const [key, severity] of rules) {
    if (!counts[key]) continue;
    out.push({
      type: `shopify-${key}`, entity_id: '', source: 'shopify', severity,
      title: `${counts[key]} producto${counts[key] === 1 ? '' : 's'} de Shopify · ${issueLabel(key).toLowerCase()}`, detail: 'Solo productos activos.',
      link: { view: 'shopify', tab: 'productos', issue: key },
    });
  }
  const week = periodTotals(days, 7, argentinaDay(now));
  if (week.previous.amount > 0 && week.amountChange !== null && week.amountChange <= -0.2) {
    out.push({
      type: 'shopify-caida', entity_id: '', source: 'shopify', severity: 'alta',
      title: `Ventas de Shopify: ${money(week.current.amount)} en 7 días (${Math.round(week.amountChange * 100)} % contra la semana anterior)`,
      detail: 'Puede ser una semana floja o un problema en el pago: mirá el embudo en Operación.', link: { view: 'shopify', tab: 'operacion' },
    });
  }
  return out;
}

// 9/12: «no corrió: día no hábil» o «frenado por consumo» son a propósito (no se avisan como falla).
const A_PROPOSITO = /d[ií]a no h[aá]bil|frenad[oa] por consumo|no h[aá]bil/i;
function integrationAlerts(statusRows, now) {
  return needsAttention(integrationsStatus(statusRows, { now })).filter((entry) => !A_PROPOSITO.test(`${entry.label} ${(entry.problems || []).join(' ')}`)).map((entry) => ({
    type: 'integracion', entity_id: entry.key, source: 'sistema', severity: 'alta',
    title: `${entry.name}: ${entry.label}`, detail: entry.problems?.[0] || 'Los datos de ese canal pueden estar viejos.', link: { view: 'settings', section: 'conexiones' },
  }));
}

// Datos viejos (24/10): la última fecha de cada fuente contra su plazo (mismo criterio que Configuración → Datos y conexiones → Conexiones).
// `latest` = { [id de fuente]: última fecha guardada }. Atrasada = media; muy atrasada = alta. Sin datos no se avisa (puede no estar configurada).
export function staleAlerts(latest = {}, now = Date.now()) {
  return HEALTH_SOURCES.flatMap((source) => {
    const result = evaluate({ at: latest[source.id] || null, maxHours: source.maxHours, dateOnly: source.dateOnly, optional: source.optional }, now);
    if (result.status !== 'late' && result.status !== 'old') return [];
    return [{
      type: 'datos-atrasados', entity_id: source.id, source: 'sistema', severity: result.status === 'old' ? 'alta' : 'media',
      title: `${source.group} · ${source.label}: sin actualizar, ${ageText(result.ageHours)}`,
      detail: 'Los números de esta fuente pueden estar viejos. Revisá Configuración → Datos y conexiones → Conexiones y apretá su botón de actualizar.', link: { view: 'settings', section: 'conexiones' },
    }];
  });
}

// Cuentas de Mercado Libre que dejaron de renovar el acceso: si hace más de 3 días que no se sincroniza, el permiso venció o se
// revocó y hay que reconectarla (Configuración → Datos y conexiones → Mercado Libre). El token dura 6 horas pero se renueva solo mientras la cuenta anda.
export function tokenAlerts(accounts = [], now = Date.now()) {
  return accounts.flatMap((account) => {
    const last = Math.max(Date.parse(account.last_sync_at || '') || 0, Date.parse(account.last_refresh_at || '') || 0);
    const stale = !last || now - last > 3 * 24 * 3600 * 1000;
    const expired = Date.parse(account.expires_at || '') < now - 24 * 3600 * 1000;
    if (!(stale && expired)) return [];
    return [{
      type: 'ml-token', entity_id: String(account.seller_id), source: 'mercadolibre', severity: 'alta',
      title: `Mercado Libre · ${account.nickname || account.seller_id}: hay que reconectar la cuenta`,
      detail: 'El acceso venció y no se pudo renovar. Configuración → Datos y conexiones → Mercado Libre → Conectar de nuevo (si no, se deja de actualizar).', link: { view: 'settings', section: 'mercadolibre' },
    }];
  });
}

// 9/12 (Felipe): talonarios impresos de MAS TIN (remito y LP). Menos de 60 días para vencer el CAI o menos de 30 números
// → media; 15 días o 10 números (o vencido) → alta. Lee crm_system_status 'mastin-docs' (sin nada guardado usa los datos
// de fábrica de los talonarios, sin último número: no avisa por números hasta que se cargue el primero).
export function mastinTalonarioAlerts(statusRows = [], now = Date.now()) {
  const docs = (statusRows || []).find((row) => row.key === 'mastin-docs')?.detail || {};
  const hoy = argentinaDay(now);
  return ['remito', 'lp'].flatMap((tipo) => {
    const est = estadoTalonario(talonarioDe(docs, tipo), hoy);
    if (est.nivel === 'ok') return [];
    return [{
      type: 'mastin-talonario', entity_id: tipo, source: 'mastin',
      severity: est.nivel === 'media' ? 'media' : 'alta',
      title: `MAS TIN: talonario de ${tipo === 'lp' ? 'LP (cuenta de venta y líquido producto)' : 'remitos'}`,
      detail: est.texto,
      link: { view: 'mastin', tab: tipo === 'lp' ? 'lp' : 'remitos' },
    }];
  });
}

// 10/12 (Felipe 4/12, caso LP 1209/1210 con T.C. 1615 en vez de 1618): una LP de MAS TIN guardada con el control en
// DIF avisa a administración (los últimos 30 días). El T.C. en DIF es alta; el resto, media. La nota dice qué y cuánto.
export function mastinLpDifAlerts(statusRows = [], now = Date.now()) {
  const docs = (statusRows || []).find((row) => row.key === 'mastin-docs')?.detail || {};
  const desde = argentinaDay(now - 30 * 86400000);
  return (docs.lps || []).filter((l) => Array.isArray(l.dif) && l.dif.length && String(l.fecha || '') >= desde).map((l) => ({
    type: 'mastin-lp-dif', entity_id: l.numero, source: 'mastin',
    severity: l.dif.some((n) => /T\.C\./.test(String(n)) || /dólar divisa/.test(String(n))) ? 'alta' : 'media',
    title: `MAS TIN: la LP ${l.numero} se guardó con diferencias`,
    detail: l.dif.slice(0, 4).join(' · '),
    link: { view: 'mastin', tab: 'lp' },
  }));
}

// Todas las alertas de hoy, ordenadas por gravedad. `data` trae lo leído de la base (ver lib/crm-alerts.mjs).
export function buildCrmAlerts(data = {}, now = Date.now()) {
  const list = [
    ...integrationAlerts(data.statusRows || [], now),
    ...staleAlerts(data.latest || {}, now),
    // 9/12: consumo del CPU gratis de Vercel (al 70 % avisa; al 85 % frena lo no urgente).
    ...vercelUsageAlerts(data.statusRows || [], now),
    ...mastinTalonarioAlerts(data.statusRows || [], now),
    ...mastinLpDifAlerts(data.statusRows || [], now),
    ...tokenAlerts(data.accounts || [], now),
    ...mlAlerts({ mlItems: data.mlItems || [], mlMetrics: data.mlMetrics || [], mlNames: data.mlNames }),
    ...competitorShippingAlerts(data.competitors || [], now),
    ...mlDailyCheck({ catalog: data.catalog || [], mlItems: data.mlItems || [], mlNames: data.mlNames || {} }),
    ...channelStockAlerts({ products: data.products || [], variants: data.variants || [], mlItems: data.mlItems || [] }),
    // 03/12 (Felipe): reponer Full (stock en Full bajo el mínimo del SKU o menos de 15 días al ritmo de 30 días).
    ...fullAlerts({ items: data.mlItems || [], economics: data.mlEconomics || [], nickname: data.mlNames || {}, minimos: data.fullMinimos || {} }),
    ...shopifyAlerts({ products: data.products || [], variants: data.variants || [], orders: data.orders || [], checkouts: data.checkouts || [], days: data.days || [], now, mlItems: data.mlItems || [] }),
    // 05/12 (Felipe): pedidos de Entregas trabados (impreso > 3 días hábiles, despachado > 5 sin entregar).
    ...entregasTrabadosAlerts(data.entregas || [], now),
  ];
  return list.sort((a, b) => SEVERITY[a.severity] - SEVERITY[b.severity]);
}

// Compara con lo guardado: las que siguen suman un día más, las nuevas arrancan hoy y las que ya no están se dan por resueltas.
export function reconcile(previous = [], next = [], nowISO = new Date().toISOString()) {
  const open = new Map(previous.filter((row) => !row.resolved_at).map((row) => [`${row.type}|${row.entity_id}`, row]));
  const upserts = next.map((alert) => {
    const before = open.get(`${alert.type}|${alert.entity_id}`);
    // 02/12 (QA): solo las columnas de la tabla, siempre las mismas (una clave de más en una sola alerta hace que la base rechace el lote entero).
    return { type: alert.type, entity_id: alert.entity_id ?? '', severity: alert.severity || 'baja', title: alert.title || '', source: alert.source || 'app', detail: alert.detail ?? '', link: alert.link || {}, first_seen: before?.first_seen || nowISO, last_seen: nowISO, runs_active: (before?.runs_active || 0) + 1, resolved_at: null };
  });
  const current = new Set(next.map((alert) => `${alert.type}|${alert.entity_id}`));
  const resolved = [...open.values()].filter((row) => !current.has(`${row.type}|${row.entity_id}`)).map((row) => ({ type: row.type, entity_id: row.entity_id }));
  return { upserts, resolved };
}

// Para el panel: agrupa por gravedad y calcula hace cuántos días está cada una.
// 9/12 (Felipe: «¿por qué sigue habiendo más de 30?»): los avisos de CALIDAD DE DATOS (precios que no coinciden, publicaciones
// sin descripción o SKU, catálogo, tipo de cambio) no son tareas del día: van aparte en «Para ordenar cuando haya tiempo».
// Arriba quedan solo los que piden actuar (pedidos, entregas, reponer, conexiones caídas).
export const DATOS_TYPES = /^(precio-|tc-distinto|ml-desc|ml-visitas|ml-sin-sku|ml-clip|ml-catalogo-|shopify-precio-ml|shopify-sin_|shopify-sku_repetido|sobreventa-shopify|reposicion-shopify|comprobante-inconsistente)/;
export const esDeDatos = (row = {}) => DATOS_TYPES.test(String(row.type || ''));
export function groupAlerts(rows = [], now = Date.now()) {
  const open = rows.filter((row) => !row.resolved_at).map((row) => ({ ...row, days: Math.max(0, Math.floor((now - Date.parse(row.first_seen)) / 86400000)) }));
  const ordenar = (list) => list.sort((a, b) => b.days - a.days || a.title.localeCompare(b.title, 'es'));
  const accion = open.filter((row) => !esDeDatos(row));
  const by = (severity) => ordenar(accion.filter((row) => row.severity === severity));
  const datos = ordenar(open.filter(esDeDatos));
  return { alta: by('alta'), media: by('media'), baja: by('baja'), datos, total: open.length, accion: accion.length };
}
