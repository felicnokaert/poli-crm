// Stock en Full de Mercado Libre (02/12). Puro y reutilizable: lo usa Mercado Libre → Publicaciones → Full y lo puede
// usar Logística (Stock → Full) con las mismas filas.
//
// De dónde sale el dato: cada publicación trae `shipping.logistic_type` ('fulfillment' = Full) e `inventory_id`
// (lib/mercadolibre.mjs los guarda en ml_items desde la migración 20261202_ml_items_full.sql). En una publicación de
// Full, `available_quantity` es lo que hay en los depósitos de Mercado Libre. Para el detalle (no disponible, en
// tránsito) existe GET /inventories/{inventory_id}/stock/fulfillment: si algún día se guarda en `full_stock`, manda.
// Compatible con las filas de Logística (src/logistica/stock-full.mjs filasFull): mismas columnas de ml_items.
//
// Fila de entrada (ml_items): { id, seller_id, title, permalink, sku, status, logistic_type, inventory_id,
//   available_quantity, full_stock? }
// economics: ml_item_economics ({ id, units_30d }).

export const FULL_COVER_DAYS = 30;
export const isFull = (item) => String(item?.logistic_type || '').toLowerCase() === 'fulfillment';
export const hasFullData = (items = []) => items.some((item) => isFull(item));

const num = (value) => (value == null || value === '' || Number.isNaN(Number(value)) ? null : Number(value));

// Una fila por publicación en Full: stock en Full, vendidas 30 días, ritmo por día y días de cobertura.
export function fullStockRows({ items = [], economics = [], nickname = {}, seller = '' } = {}) {
  const sold = new Map(economics.map((row) => [String(row.id), Number(row.units_30d) || 0]));
  const rows = [];
  for (const item of items) {
    if (!isFull(item) || (seller && String(item.seller_id) !== String(seller))) continue;
    const stock = num(item.full_stock ?? item.available_quantity);
    const units30 = sold.get(String(item.id)) || 0;
    const perDay = units30 / 30;
    const days = stock == null ? null : perDay > 0 ? Math.floor(stock / perDay) : null;
    rows.push({
      id: String(item.id),
      sellerId: String(item.seller_id || ''),
      account: nickname[item.seller_id] || String(item.seller_id || ''),
      sku: String(item.sku || ''),
      title: String(item.title || item.id),
      permalink: item.permalink || '',
      status: item.status || '',
      stock,
      units30,
      perDay: Math.round(perDay * 100) / 100,
      days,
      // sin-stock: 0 en Full y vende · corto: alcanza menos de FULL_COVER_DAYS · sin-ventas: hay stock y no vende.
      state: stock === 0 && units30 > 0 ? 'sin-stock' : days != null && days < FULL_COVER_DAYS ? 'corto' : stock > 0 && units30 === 0 ? 'sin-ventas' : 'ok',
    });
  }
  const order = { 'sin-stock': 0, corto: 1, ok: 2, 'sin-ventas': 3 };
  return rows.sort((a, b) => order[a.state] - order[b.state] || (a.days ?? Infinity) - (b.days ?? Infinity) || b.units30 - a.units30);
}

// Resumen por cuenta: publicaciones en Full, unidades en Full, sin stock y cortas.
export function fullByAccount(rows = []) {
  const out = new Map();
  for (const row of rows) {
    const entry = out.get(row.sellerId) || { sellerId: row.sellerId, account: row.account, items: 0, units: 0, empty: 0, short: 0 };
    entry.items += 1;
    entry.units += row.stock || 0;
    if (row.state === 'sin-stock') entry.empty += 1;
    if (row.state === 'corto') entry.short += 1;
    out.set(row.sellerId, entry);
  }
  return [...out.values()].sort((a, b) => b.units - a.units);
}

// Texto de cobertura para mostrar («12 días», «sin stock», «sin ventas»).
export function coverText(row) {
  if (row.state === 'sin-stock') return 'sin stock';
  if (row.days == null) return row.units30 ? '—' : 'sin ventas';
  return `${row.days} días`;
}

// 03/12 (Felipe): ALERTA «Reponer Full». Una publicación en Full avisa si:
//  - se quedó sin stock en Full y vendió en los últimos 30 días (alta),
//  - el stock en Full está por debajo del mínimo cargado para ese SKU (stock_sku_config.full_minimo) (media),
//  - al ritmo de los últimos 30 días alcanza menos de FULL_ALERT_DAYS días (media).
// Sin ventas y sin mínimo no avisa (no hay cómo saber si falta). Pura: la usa el cron de alertas (crm_alerts) y las pantallas.
export const FULL_ALERT_DAYS = 15;
const normSku = (sku) => String(sku || '').trim().toUpperCase();

/** minimos: Map o { SKU: número } con el mínimo en Full por SKU. → filas con { motivo, nivel } (las que hay que reponer). */
export function fullToRestock({ items = [], economics = [], nickname = {}, minimos = {} } = {}) {
  const min = minimos instanceof Map ? minimos : new Map(Object.entries(minimos || {}).map(([k, v]) => [normSku(k), v]));
  const out = [];
  for (const row of fullStockRows({ items, economics, nickname })) {
    if (row.status === 'closed' || row.stock == null) continue;
    const minimo = num(min.get(normSku(row.sku)));
    let motivo = '';
    let nivel = 'media';
    if (row.stock === 0 && row.units30 > 0) { motivo = 'sin stock en Full y vendió en 30 días'; nivel = 'alta'; }
    else if (minimo != null && minimo > 0 && row.stock < minimo) motivo = `quedan ${row.stock} en Full y el mínimo es ${minimo}`;
    else if (row.days != null && row.days < FULL_ALERT_DAYS) motivo = `alcanza ${row.days} día${row.days === 1 ? '' : 's'} al ritmo de 30 días`;
    if (motivo) out.push({ ...row, minimo, motivo, nivel });
  }
  return out.sort((a, b) => (a.nivel === 'alta' ? 0 : 1) - (b.nivel === 'alta' ? 0 : 1) || (a.days ?? Infinity) - (b.days ?? Infinity));
}

/** Alertas para crm_alerts (type 'full-reponer', una por publicación). */
export function fullAlerts(data = {}) {
  return fullToRestock(data).map((row) => ({
    type: 'full-reponer',
    entity_id: row.id,
    severity: row.nivel,
    source: 'mercadolibre',
    title: `Reponer Full: ${row.title.slice(0, 70)}`,
    detail: `${row.account}${row.sku ? ` · ${row.sku}` : ''} · ${row.motivo} (vendió ${row.units30} en 30 días)`,
    link: { view: 'stock', tab: 'full', item: row.id },
  }));
}

// 03/12 (Yuliani, por audio; Felipe): TABLERO DE REPOSICIÓN de Full, como el de Mercado Libre (Publicaciones → Full /
// Gestión de envíos): por publicación en Full, en cuántas semanas se acaba al ritmo de venta, cuánto mandar ahora y cada
// cuántas semanas, y alertas: sin stock, se acaba, vende menos, mucho stock y sin ventas hace X días.
// El ritmo sale de las vendidas de 30 días (ml_item_economics). «Vende menos» y «sin ventas hace 60 días» necesitan la
// foto diaria (ml_full_history: día, publicación, stock y vendidas acumuladas), que guarda el cron de alertas desde el
// 03/12: hasta tener 7 días de fotos esas dos se calculan con lo que haya.
export const FULL_REGLAS = { punto: 3, envio: 4, mucho: 12, sinVentas: 30 };
const DAY = 86400000;
const diasEntre = (a, b) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / DAY);

/** Días sin vender según la foto diaria: desde el primer día en que las vendidas acumuladas ya eran las de hoy.
 *  → { dias, desdeRegistro } (desdeRegistro: no vendió en todo lo que hay registrado) o null sin fotos. */
export function diasSinVenta(fotos = [], vendidasHoy, hoy) {
  const orden = [...fotos].filter((f) => f.sold_total != null).sort((a, b) => String(b.day).localeCompare(String(a.day)));
  if (!orden.length || vendidasHoy == null) return null;
  let desde = null;
  for (const f of orden) { if (Number(f.sold_total) === Number(vendidasHoy)) desde = f.day; else break; }
  if (!desde) return { dias: 0, desdeRegistro: false };
  return { dias: diasEntre(desde, hoy), desdeRegistro: desde === orden[orden.length - 1].day };
}

/** Vendidas en los últimos 7 días según la foto diaria (null si no hay foto de hace 7 días o más). */
export function vendidas7(fotos = [], vendidasHoy, hoy) {
  const viejas = fotos.filter((f) => f.sold_total != null && diasEntre(f.day, hoy) >= 7).sort((a, b) => String(b.day).localeCompare(String(a.day)));
  if (!viejas.length || vendidasHoy == null) return null;
  return Math.max(0, Number(vendidasHoy) - Number(viejas[0].sold_total));
}

/** Plan de reposición de Full. history: filas de ml_full_history. reglas: semanas para el punto de reposición, semanas
 *  que cubre cada envío, más de cuántas semanas es «mucho stock» y días sin ventas para avisar. */
export function fullPlan({ items = [], economics = [], nickname = {}, seller = '', minimos = {}, history = [], hoy, reglas = {} } = {}) {
  const r = { ...FULL_REGLAS, ...reglas };
  const day = hoy || new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10);
  const min = minimos instanceof Map ? minimos : new Map(Object.entries(minimos || {}).map(([k, v]) => [normSku(k), v]));
  const fotos = new Map();
  for (const f of history) { const k = String(f.id); if (!fotos.has(k)) fotos.set(k, []); fotos.get(k).push(f); }
  const vendidasDe = new Map(items.map((i) => [String(i.id), num(i.sold_quantity)]));
  const filas = [];
  for (const row of fullStockRows({ items, economics, nickname, seller })) {
    if (row.status === 'closed' || row.stock == null) continue;
    const porSemana = Math.round((row.units30 / 30) * 7 * 10) / 10;
    const semanas = porSemana > 0 ? Math.round((row.stock / porSemana) * 10) / 10 : null;
    const minimo = num(min.get(normSku(row.sku)));
    const porEnvio = porSemana > 0 ? Math.ceil(porSemana * r.envio) : 0;
    let reponer = 0;
    if (porSemana > 0 && semanas < r.punto) reponer = Math.max(0, Math.ceil(porSemana * (r.punto + r.envio)) - row.stock);
    if (minimo != null && minimo > 0 && row.stock < minimo) reponer = Math.max(reponer, minimo - row.stock);
    const enSemanas = semanas != null && semanas >= r.punto ? Math.round((semanas - r.punto) * 10) / 10 : null;
    const propias = fotos.get(row.id) || [];
    const sinVenta = diasSinVenta(propias, vendidasDe.get(row.id), day);
    const v7 = vendidas7(propias, vendidasDe.get(row.id), day);
    const alertas = [];
    if (row.stock === 0 && row.units30 > 0) alertas.push('sin-stock');
    else if (semanas != null && semanas < r.punto) alertas.push('se-acaba');
    if (minimo != null && minimo > 0 && row.stock < minimo) alertas.push('bajo-min');
    if (v7 != null && porSemana >= 2 && v7 < porSemana * 0.5) alertas.push('vende-menos');
    if (row.stock > 0 && ((semanas != null && semanas > r.mucho) || (row.units30 === 0 && row.stock >= 20))) alertas.push('mucho');
    const diasSin = row.units30 === 0 ? Math.max(30, sinVenta?.dias || 0) : sinVenta?.dias || 0;
    if (row.stock > 0 && row.units30 === 0 && diasSin >= r.sinVentas) alertas.push('sin-ventas');
    filas.push({ ...row, porSemana, semanas, minimo, reponer, porEnvio, cada: r.envio, enSemanas, v7, diasSin, diasSinDesdeRegistro: Boolean(sinVenta?.desdeRegistro), alertas });
  }
  const peso = (f) => (f.alertas.includes('sin-stock') ? 0 : f.reponer > 0 ? 1 : f.alertas.includes('vende-menos') ? 2 : f.alertas.includes('mucho') ? 3 : f.alertas.includes('sin-ventas') ? 4 : 5);
  filas.sort((a, b) => peso(a) - peso(b) || (a.semanas ?? Infinity) - (b.semanas ?? Infinity) || b.units30 - a.units30);
  const cuenta = (k) => filas.filter((f) => f.alertas.includes(k)).length;
  return {
    filas,
    resumen: { total: filas.length, reponer: filas.filter((f) => f.reponer > 0).length, unidadesReponer: filas.reduce((s, f) => s + f.reponer, 0), sinStock: cuenta('sin-stock'), seAcaba: cuenta('se-acaba'), venderMenos: cuenta('vende-menos'), mucho: cuenta('mucho'), sinVentas: cuenta('sin-ventas'), bajoMin: cuenta('bajo-min') },
    reglas: r,
    conHistoria: history.length > 0,
  };
}

/** «en 2,5 semanas», «sin stock», «sin ventas». */
export function semanasTexto(f) {
  if (f.stock === 0) return f.units30 > 0 ? 'sin stock' : 'vacío';
  if (f.semanas == null) return 'sin ventas';
  if (f.semanas > 52) return 'más de un año';
  return `${String(f.semanas).replace('.', ',')} sem.`;
}

/** Filas de la foto diaria (ml_full_history) para un día: una por publicación en Full que no está cerrada. */
export function fullHistoryRows(items = [], day) {
  return items.filter((i) => isFull(i) && i.status !== 'closed').map((i) => ({ day, id: String(i.id), seller_id: String(i.seller_id || ''), stock: num(i.full_stock ?? i.available_quantity), sold_total: num(i.sold_quantity) }));
}
