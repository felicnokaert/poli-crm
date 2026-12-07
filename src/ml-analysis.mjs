// Mercado Libre → Resumen → Análisis (6/12, Felipe: «un tablero tipo Nubimetrics»). Lógica pura: por cuenta, las
// publicaciones ACTIVAS con sus ventas de 30 días (ml_item_economics: lo que de verdad se vendió, sin cancelaciones) y
// cómo se reparten: por categoría, envío gratis, logística (Full, Colecta, Flex…), exposición (Clásica / Premium) y la
// regla 80/20 (qué % de las publicaciones hace el 80 % de lo vendido). «Con descuento» NO está: Mercado Libre no nos
// manda el precio anterior de la publicación (lo decimos como «sin dato», nunca 0).
// Sin imports a propósito (lo usa la pantalla y las pruebas).

export const ANALYSIS_DAYS = 30;

const LISTING = { gold_pro: 'Premium', gold_special: 'Clásica', gold: 'Oro', silver: 'Plata', bronze: 'Bronce', free: 'Gratuita' };
export const listingLabel = (type) => LISTING[String(type || '')] || (type ? String(type) : 'Sin dato');

const LOGISTIC = { fulfillment: 'Full', cross_docking: 'Colecta', xd_drop_off: 'Drop off (Mercado Envíos)', self_service: 'Flex', default: 'Mercado Envíos 1', not_specified: 'A convenir' };
export function logisticLabel(item = {}) {
  const type = item.logistic_type || item.shipping?.logistic_type || '';
  return LOGISTIC[type] || (type ? String(type) : 'Sin dato');
}

/** Envío gratis: true / false / null (sin dato). */
export function freeShipping(item = {}) {
  const value = item.shipping?.free_shipping;
  return typeof value === 'boolean' ? value : null;
}

const num = (value) => (Number.isFinite(Number(value)) ? Number(value) : 0);

/** Una fila por publicación activa (de la cuenta elegida), con lo vendido en 30 días. */
export function analysisRows({ items = [], economics = [], seller = '', categories = {} } = {}) {
  const econ = new Map(economics.map((row) => [String(row.id), row]));
  return items
    .filter((item) => item && item.status === 'active' && (!seller || String(item.seller_id) === String(seller)))
    .map((item) => {
      const e = econ.get(String(item.id)) || {};
      const free = freeShipping(item);
      return {
        id: String(item.id),
        seller_id: String(item.seller_id || ''),
        title: item.title || item.id,
        permalink: item.permalink || '',
        sku: item.sku || '',
        price: num(item.price),
        currency: item.currency || 'ARS',
        revenue: num(e.revenue_30d),
        units: num(e.units_30d),
        listing: listingLabel(item.listing_type),
        logistic: logisticLabel(item),
        free,
        freeLabel: free === null ? 'Sin dato' : free ? 'Sí' : 'No',
        category: categories[item.category_id] || (item.category_id ? `Categoría ${item.category_id}` : 'Sin categoría'),
      };
    })
    .sort((a, b) => b.revenue - a.revenue || b.units - a.units || a.title.localeCompare(b.title, 'es'));
}

/** Reparto de lo vendido ($) por una clave. Hasta `max` porciones; el resto va a «Otras». Ordenado de mayor a menor. */
export function shareBy(rows = [], key, { max = 5, other = 'Otras' } = {}) {
  const totals = new Map();
  for (const row of rows) {
    const label = typeof key === 'function' ? key(row) : row[key];
    const entry = totals.get(label) || { label, value: 0, units: 0, count: 0 };
    entry.value += row.revenue;
    entry.units += row.units;
    entry.count += 1;
    totals.set(label, entry);
  }
  const list = [...totals.values()].filter((entry) => entry.value > 0).sort((a, b) => b.value - a.value);
  const total = list.reduce((sum, entry) => sum + entry.value, 0);
  let slices = list;
  if (list.length > max) {
    const rest = list.slice(max - 1);
    slices = [...list.slice(0, max - 1), { label: other, value: rest.reduce((s, e) => s + e.value, 0), units: rest.reduce((s, e) => s + e.units, 0), count: rest.reduce((s, e) => s + e.count, 0), other: true }];
  }
  return { total, slices: slices.map((entry) => ({ ...entry, share: total ? entry.value / total : 0 })) };
}

/**
 * Regla 80/20: cuántas publicaciones (las que más venden) hacen el 80 % de lo vendido, sobre las publicaciones activas.
 * { top, withSales, active, topShare (de las activas), revenueShare (≈ 0,8) }.
 */
export function pareto(rows = [], cut = 0.8) {
  const selling = rows.filter((row) => row.revenue > 0).sort((a, b) => b.revenue - a.revenue);
  const total = selling.reduce((sum, row) => sum + row.revenue, 0);
  let acc = 0;
  let top = 0;
  for (const row of selling) {
    if (total && acc / total >= cut) break;
    acc += row.revenue;
    top += 1;
  }
  return { top, withSales: selling.length, active: rows.length, topShare: rows.length ? top / rows.length : 0, revenueShare: total ? acc / total : 0, total };
}

/** Todo el análisis de una cuenta (o todas). */
export function mlAnalysis(input = {}) {
  const rows = analysisRows(input);
  const revenue = rows.reduce((sum, row) => sum + row.revenue, 0);
  const units = rows.reduce((sum, row) => sum + row.units, 0);
  const withSales = rows.filter((row) => row.revenue > 0).length;
  return {
    rows,
    totals: { revenue, units, active: rows.length, withSales, ticket: units ? revenue / units : null },
    category: shareBy(rows, 'category', { max: 6 }),
    free: shareBy(rows, 'freeLabel', { max: 3 }),
    logistic: shareBy(rows, 'logistic', { max: 5 }),
    listing: shareBy(rows, 'listing', { max: 3 }),
    pareto: pareto(rows),
    hasEconomics: Array.isArray(input.economics) && input.economics.length > 0,
  };
}

const cell = (value) => {
  const text = String(value ?? '');
  return /[";\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

/** CSV de la tabla (punto y coma, como lo abre Excel en castellano). */
export function analysisCsv(rows = [], nicknames = {}) {
  const head = ['Publicación', 'Título', 'SKU', 'Cuenta', 'Ventas 30 días ($)', 'Unidades 30 días', 'Precio', 'Envío gratis', 'Tipo', 'Logística', 'Categoría'];
  const body = rows.map((row) => [row.id, row.title, row.sku, nicknames[row.seller_id] || row.seller_id, Math.round(row.revenue), row.units, row.price, row.freeLabel, row.listing, row.logistic, row.category].map(cell).join(';'));
  return [head.join(';'), ...body].join('\n');
}
