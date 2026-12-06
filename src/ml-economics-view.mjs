// Ventas → Mercado Libre → "Stock y ganancia" (23/10). Por publicación activa, con lo vendido en 30 días:
//  - Reposición: ritmo de venta por día y para cuántos días alcanza el stock.
//  - Ganancia: lo que queda por unidad después de la comisión de ML y del envío (muestra de una venta), contra
//    el precio de lista vigente del cotizador (por SKU) y, si Felipe cargó el costo, el margen.
// Los precios de ML y de la lista son FINALES con IVA; el costo se carga + IVA (como la memoria de precios).
import { plain } from './knowledge-search.mjs';

export const RESTOCK_DAYS = 15;
const round = (value) => Math.round(value * 100) / 100;

// 28/11: la lista del cotizador está en USD y ML en pesos: se pasa a pesos con el dólar BNA (/api/dolar).
// Sin dólar, una lista en USD no se compara (antes daba «-99 %»). Un margen de más de 300 % o menos de -100 %
// casi siempre es un costo cargado en dólares o por pack: se marca «revisar costo» y no entra en los totales.
export const MARGIN_CHECK = { high: 300, low: -100 };
export function listInPesos(list, dollar) {
  if (!list || !(list.gross > 0)) return null;
  if (list.currency === 'USD') return dollar?.rate > 0 ? { ...list, gross: round(list.gross * dollar.rate), usd: list.gross, rate: dollar.rate } : null;
  return list;
}

// productCosts (29/11): costo en USD por SKU de product_costs (compra > Contabilium) para cuando no hay costo cargado a mano.
// statuses (02/12): por defecto solo las activas; Gerencia → Ganancia ML pasa null para ver todas.
export function economicsView({ items = [], economics = [], listPrices = {}, skus = {}, seller = '', vat = 0.21, dollar = null, productCosts = {}, costStatus = {}, statuses = ['active'] } = {}) {
  const byId = new Map(economics.map((row) => [String(row.id), row]));
  const rows = [];
  for (const item of items) {
    if (!item || (statuses && !statuses.includes(item.status)) || (seller && String(item.seller_id) !== String(seller))) continue;
    const e = byId.get(String(item.id)) || null;
    const units = Number(e?.units_30d) || 0;
    const perDay = units / 30;
    const stock = typeof item.available_quantity === 'number' ? item.available_quantity : null;
    const daysLeft = perDay > 0 && stock != null ? Math.floor(stock / perDay) : null;
    const unitPrice = units ? Number(e.revenue_30d) / units : (typeof item.price === 'number' ? item.price : null);
    const feePerUnit = units ? Number(e.fees_30d) / units : null;
    const shipping = e?.shipping_per_unit == null ? null : Number(e.shipping_per_unit);
    const net = unitPrice != null && feePerUnit != null ? unitPrice - feePerUnit - (shipping || 0) : null;
    const sku = skus[item.id] || '';
    const list = sku ? listInPesos(listPrices[sku] || null, dollar) : null;
    // 1/12: el costo viene buscado por publicación (`item:<id>`, SKU de variación y packs); si no, por SKU como antes.
    // 02/12 (Felipe, «ganancia real»): se usan los costos del sistema (v_costo_sku) y, si en la publicación se cargó un
    // costo a mano, ese GANA (es el más preciso: el de esa publicación). Si se edita un costo, todo se recalcula solo.
    const fallback = productCosts[`item:${item.id}`] || (sku ? productCosts[sku] : null);
    const skuCost = fallback?.ars != null ? round(fallback.ars) : fallback?.usd != null && dollar?.rate > 0 ? round(fallback.usd * dollar.rate) : null;
    const manual = e?.unit_cost != null ? Number(e.unit_cost) : null;
    const cost = manual != null ? manual : skuCost;
    const costSource = manual != null ? 'manual' : skuCost != null ? fallback.source || 'contabilium' : null;
    const manualIgnored = false;
    const systemCost = skuCost;
    // Sin comisión o sin envío medidos, la ganancia queda «sin medir» (nunca se cuenta como 0).
    const measured = net != null && shipping != null;
    const netWithoutVat = measured ? net / (1 + vat) : null;
    rows.push({
      item, sku, units, perDay: round(perDay), stock, daysLeft,
      restock: stock === 0 && units > 0 ? 'sin stock' : daysLeft != null && daysLeft <= RESTOCK_DAYS ? `${daysLeft} días` : '',
      unitPrice: unitPrice == null ? null : round(unitPrice),
      feePerUnit: feePerUnit == null ? null : round(feePerUnit),
      feePct: feePerUnit != null && unitPrice ? Math.round((feePerUnit / unitPrice) * 1000) / 10 : null,
      shipping,
      net: net == null ? null : round(net),
      netPct: net != null && unitPrice ? Math.round((net / unitPrice) * 1000) / 10 : null,
      list,
      vsList: net != null && list?.gross ? Math.round(((net - list.gross) / list.gross) * 1000) / 10 : null,
      cost, costSource, systemCost,
      costVia: costSource && costSource !== 'manual' ? fallback?.via || '' : '',
      costEstimated: Boolean(costSource && costSource !== 'manual' && fallback?.estimated),
      manualIgnored,
      marginMissing: cost != null && !measured ? (feePerUnit == null ? 'sin medir (sin ventas en 30 días)' : 'sin medir (falta el envío)') : '',
      costMissing: cost == null ? (costStatus[item.id] === 'sin-sku' || (!sku && !costStatus[item.id]) ? 'Sin SKU' : costStatus[item.id] === 'no-en-contabilium' ? 'SKU no está en Contabilium' : fallback?.usd != null && !(dollar?.rate > 0) ? 'Falta el dólar' : '') : '',
      margin: netWithoutVat != null && cost != null ? round(netWithoutVat - cost) : null,
      marginPct: netWithoutVat != null && cost != null && netWithoutVat > 0 ? Math.round(((netWithoutVat - cost) / netWithoutVat) * 1000) / 10 : null,
      revenue: units ? Number(e.revenue_30d) : 0,
    });
  }
  for (const row of rows) {
    const markup = row.margin != null && row.cost > 0 ? (row.margin / row.cost) * 100 : null;
    row.checkCost = row.marginPct != null && ((markup != null && markup > MARGIN_CHECK.high) || row.marginPct < MARGIN_CHECK.low);
  }
  const restock = rows.filter((row) => row.restock).sort((a, b) => (a.daysLeft ?? -1) - (b.daysLeft ?? -1) || b.units - a.units);
  const selling = rows.filter((row) => row.units > 0).sort((a, b) => b.revenue - a.revenue);
  const totals = selling.reduce((sum, row) => ({ revenue: sum.revenue + row.revenue, fees: sum.fees + (row.feePerUnit || 0) * row.units, shipping: sum.shipping + (row.shipping || 0) * row.units }), { revenue: 0, fees: 0, shipping: 0 });
  return {
    rows, restock, selling,
    belowList: selling.filter((row) => row.vsList != null && row.vsList < 0).sort((a, b) => a.vsList - b.vsList),
    totals: { ...totals, net: totals.revenue - totals.fees - totals.shipping, withShipping: selling.filter((row) => row.shipping != null).length, selling: selling.length },
  };
}

// Precio de lista para comparar: la lista minorista (no mayorista) desde 1 unidad.
export function retailPrice(entry) {
  const rows = entry?.rows || [];
  return rows.find((row) => !row.wholesale && row.from <= 1) || rows.find((row) => !row.wholesale) || null;
}

// 06/12: «cuánta comisión llevo este mes» es la comisión del vendedor (Ventas → Mis ventas), no la de Mercado Libre.
const SELLER_COMMISSION = /\b(mi comision|mis comisiones|comision (que )?llevo|llevo de comision|comision del mes|cuanta comision (llevo|tengo|cobro|voy))\b/;
const ML_WORDS = /\b(mercado ?libre|ml|publicaci\w*)\b/;
export const asksMlEconomics = (query) => {
  const text = plain(query);
  if (SELLER_COMMISSION.test(text) && !ML_WORDS.test(text)) return false;
  return /\b(stock|reponer|reposicion|sin stock|se termina|se acaba|ganancia\w*|rentab\w*|margen\w*|comision\w*|nos queda|me queda|deja plata|dejan plata|cuanto ganamos|cuanto gano|gano|ganamos)\b/.test(text);
};

export function economicsContext(view, nickname = {}, { max = 8 } = {}) {
  if (!view?.selling?.length) return '';
  const money = (value) => (typeof value === 'number' ? `$ ${Math.round(value).toLocaleString('es-AR')}` : '—');
  const name = (row) => `${String(row.item.title).slice(0, 60)} (${nickname[row.item.seller_id] || 'cuenta'})`;
  const lines = [`STOCK Y GANANCIA EN MERCADO LIBRE (ventas de 30 días; precios finales con IVA; comisión real de cada venta; envío de una venta de muestra): facturado ${money(view.totals.revenue)}, comisiones ${money(view.totals.fees)}, envíos ${money(view.totals.shipping)} (${view.totals.withShipping} de ${view.totals.selling} con envío medido), queda ${money(view.totals.net)}.`];
  if (view.restock.length) lines.push('- Para reponer (el stock alcanza 15 días o menos al ritmo de venta):', ...view.restock.slice(0, max).map((row) => `  · ${name(row)}: ${row.restock === 'sin stock' ? 'SIN STOCK' : `stock ${row.stock}, alcanza ${row.restock}`}, vende ${row.perDay}/día`));
  if (view.belowList.length) lines.push('- En ML queda menos que el precio de lista del cotizador:', ...view.belowList.slice(0, max).map((row) => `  · ${name(row)}: queda ${money(row.net)} por unidad (${row.netPct} % del precio) contra lista ${money(row.list.gross)} (${row.vsList} %)`));
  lines.push('- Las que más facturan:', ...view.selling.slice(0, 5).map((row) => `  · ${name(row)}: ${row.units} u., queda ${money(row.net)} por unidad (comisión ${row.feePct ?? '—'} %${row.shipping != null ? `, envío ${money(row.shipping)}` : ''})${row.margin != null && !row.checkCost ? `, margen ${money(row.margin)} + IVA (${row.marginPct} %)` : ''}`));
  return lines.join('\n');
}

// Gerencia → Ganancia ML (02/12): filtros de la tabla de TODAS las publicaciones.
// ventas: '' | 'con' | 'sin' · costo: '' | 'con' | 'sin' · estado: '' (todas) | 'active' | 'paused'…
export function filterEconomics(rows = [], { seller = '', ventas = '', costo = '', estado = '', query = '' } = {}) {
  const needle = String(query || '').trim().toLowerCase();
  return rows.filter((row) => (!seller || String(row.item.seller_id) === String(seller))
    && (!ventas || (ventas === 'con' ? row.units > 0 : row.units === 0))
    && (!costo || (costo === 'con' ? row.cost != null : row.cost == null))
    && (!estado || row.item.status === estado)
    && (!needle || `${row.item.title} ${row.item.id} ${row.sku} ${row.item.sku || ""}`.toLowerCase().includes(needle)))
    .sort((a, b) => b.revenue - a.revenue || (Number(b.item.sold_quantity) || 0) - (Number(a.item.sold_quantity) || 0));
}

// Totales de lo filtrado: facturado, comisiones, envíos y lo que queda (solo las que vendieron en 30 días).
export function economicsTotals(rows = []) {
  const selling = rows.filter((row) => row.units > 0);
  const totals = selling.reduce((sum, row) => ({ revenue: sum.revenue + row.revenue, fees: sum.fees + (row.feePerUnit || 0) * row.units, shipping: sum.shipping + (row.shipping || 0) * row.units }), { revenue: 0, fees: 0, shipping: 0 });
  // 02/12: ganancia sobre costo (sin IVA) de las que tienen costo y envío medidos; las que vendieron sin costo se cuentan aparte.
  const withMargin = selling.filter((row) => row.margin != null && !row.checkCost);
  const margin = withMargin.reduce((sum, row) => sum + row.margin * row.units, 0);
  return { ...totals, net: totals.revenue - totals.fees - totals.shipping, selling: selling.length, total: rows.length, margin, withMargin: withMargin.length, withoutCost: selling.filter((row) => row.cost == null).length };
}
