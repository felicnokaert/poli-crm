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
