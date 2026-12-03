// Poliplast App (26/11): cotizador propio, adentro de la app. Usa el MISMO catálogo y las MISMAS listas que el
// cotizador de siempre (catalog_variants, price_lists, variant_prices; todo en USD) y suma como referencia lo que
// sale en Mercado Libre y Shopify por SKU. Una cotización NO es una venta: no guarda nada en Ventas.
// Reglas:
// - Importes de lista = FINALES con IVA; neto = importe / (1 + IVA). Sin IVA cargado en la lista se usa 21 %.
// - Minorista = lista que no dice mayorista/distribuidor; mayorista = la que sí. El tramo se elige por cantidad.
// - Mínimo mayorista por marca (wholesale_order_policies, ej. Penosil USD 1.800 neto): si no se llega, se avisa.
// - Forma de pago (payment_policies): descuento o recargo en %.

export const MODES = [['minorista', 'Minorista'], ['mayorista', 'Mayorista']];

// rows: las de currentListPrices (gross, net, vat, from, to, wholesale, currency, list).
// Regla ÚNICA de tramos (3/12, la usan Presupuestos, Mostrador y el motor de precios):
// - Se elige la lista (minorista o mayorista); si el producto no tiene precio en esa lista, cae en la que haya (fallback).
// - Tramo = el de «desde» más alto que no pase la cantidad. Si la cantidad cae en un hueco entre tramos (ej. 4,995 con
//   tramos 1–4,99 y 5+), sigue valiendo el tramo de abajo, nunca el más barato.
// - Si la cantidad NO llega al primer tramo con precio (0,5 kg con tramos desde 1), se cobra ese PRIMER tramo
//   (belowMin). Antes pickRow tomaba el tramo más barato: 0,5 kg de R-11 salía a precio de tambor.
export function pickRow(rows = [], mode = 'minorista', quantity = 1) {
  const wholesale = mode === 'mayorista';
  const candidates = rows.filter((row) => row.wholesale === wholesale);
  const pool = (candidates.length ? candidates : rows).filter((row) => Number(row.gross) > 0); // un precio 0 es «sin precio», nunca se cotiza gratis
  if (!pool.length) return null;
  const qty = Number(quantity) > 0 ? Number(quantity) : 1;
  const from = (row) => Number(row.from) || 0;
  const sorted = pool.slice().sort((a, b) => from(a) - from(b));
  const reached = sorted.filter((row) => qty >= from(row) - 1e-9);
  const inRange = reached.filter((row) => row.to == null || qty <= Number(row.to) + 1e-9);
  const chosen = inRange.length ? inRange[inRange.length - 1] : reached.length ? reached[reached.length - 1] : sorted[0];
  return { ...chosen, fallback: !candidates.length, belowMin: !reached.length };
}

// 02/12 (Felipe): la lista se elige ARRIBA para todo el presupuesto. Si un producto no tiene precio en esa lista
// (hay productos con precio de lista único), se avisa en su renglón con qué precio va. null = tiene precio en esa lista.
export function listGap(rows = [], mode = 'minorista') {
  if (!rows.length) return null;
  const wholesale = mode === 'mayorista';
  if (rows.some((row) => row.wholesale === wholesale)) return null;
  return wholesale ? 'No tiene precio mayorista: va con su precio de lista único.' : 'No tiene precio minorista: va con el mayorista.';
}

export function lineTotals(line) {
  const qty = Number(line.quantity) || 0;
  const row = line.row;
  if (!row) return { net: 0, gross: 0, vat: 0 };
  const net = row.net * qty;
  const gross = row.gross * qty;
  return { net, gross, vat: gross - net };
}

export function quoteTotals(lines = [], { payment = null } = {}) {
  const base = lines.reduce((acc, line) => {
    const total = lineTotals(line);
    return { net: acc.net + total.net, gross: acc.gross + total.gross };
  }, { net: 0, gross: 0 });
  const discount = Number(payment?.discount_percent) || 0;
  const surcharge = Number(payment?.surcharge_percent) || 0;
  const factor = 1 - discount / 100 + surcharge / 100;
  return { net: base.net * factor, gross: base.gross * factor, vat: (base.gross - base.net) * factor, factor, discount, surcharge };
}

// Avisos de mínimo mayorista por marca (neto USD, mezclando productos de la marca si la política lo permite).
export function wholesaleWarnings(lines = [], policies = []) {
  const out = [];
  for (const policy of policies.filter((item) => item.active !== false)) {
    const brand = String(policy.brand || '').toLowerCase();
    const mine = lines.filter((line) => line.mode === 'mayorista' && String(line.brand || '').toLowerCase().includes(brand));
    if (!mine.length) continue;
    const net = mine.reduce((sum, line) => sum + lineTotals(line).net, 0);
    const min = Number(policy.threshold_net_usd) || 0;
    if (net < min) out.push({ brand: policy.brand, net, min, missing: min - net });
  }
  return out;
}

export const usd = (value) => `USD ${Number(value || 0).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const ars = (value) => `$ ${Math.round(Number(value) || 0).toLocaleString('es-AR')}`;

export function whatsappText({ client = '', lines = [], totals, dollar = null, payment = null, validDays = 7, seller = '' }) {
  const head = [`*Presupuesto Grupo Poliplast*${client ? ` · ${client}` : ''}`];
  const body = lines.filter((line) => line.row).map((line) => `• ${line.quantity} × ${line.name}${line.sku ? ` (${line.sku})` : ''}: ${usd(line.row.gross)} c/u final · ${usd(lineTotals(line).gross)}`);
  const foot = [`*Total: ${usd(totals.gross)}* (IVA incluido; neto ${usd(totals.net)} + IVA)`];
  if (dollar?.rate) foot.push(`Equivale a ${ars(totals.gross * dollar.rate)} al dólar BNA ${ars(dollar.rate)}.`);
  if (payment?.name) foot.push(`Forma de pago: ${payment.name}${payment.customer_text ? ` (${payment.customer_text})` : ''}.`);
  foot.push(`Precios válidos por ${validDays} días, sujetos a stock.`);
  if (seller) foot.push(seller);
  return [...head, '', ...body, '', ...foot].join('\n');
}

// Referencia de canales por SKU: la publicación ACTIVA de ML que más vendió y la variante de Shopify.
export function channelRefs(sku, { mlItems = [], shopVariants = [] } = {}) {
  const key = String(sku || '').trim().toUpperCase().replace(/\s+/g, '');
  if (!key) return { ml: null, shopify: null };
  const ml = mlItems
    .filter((item) => item.status === 'active' && (String(item.sku || '').toUpperCase() === key || (item.variation_skus || []).some((variation) => String(variation?.sku || '').toUpperCase() === key)))
    .sort((a, b) => (b.sold_quantity || 0) - (a.sold_quantity || 0))[0] || null;
  const shopify = shopVariants.find((variant) => String(variant.sku || '').trim().toUpperCase() === key) || null;
  return {
    ml: ml ? { price: Number(ml.price), title: ml.title, permalink: ml.permalink, sold: ml.sold_quantity || 0 } : null,
    shopify: shopify ? { price: Number(shopify.price), compareAt: shopify.compare_at_price ? Number(shopify.compare_at_price) : null } : null,
  };
}

// Seguimiento a N días hábiles (sin sábados ni domingos), en fecha argentina.
export function businessDaysFromToday(days = 2, now = Date.now()) {
  let date = new Date(Number(now) - 3 * 3600000);
  let left = days;
  while (left > 0) {
    date = new Date(date.getTime() + 86400000);
    const weekday = date.getUTCDay();
    if (weekday !== 0 && weekday !== 6) left -= 1;
  }
  return date.toISOString().slice(0, 10);
}

// ⚠ Precio raro (26/11, misma regla que Productos: src/product-hub.mjs RARE_PRICE). Compara el precio minorista de lista en
// pesos (al dólar BNA) con Mercado Libre y Shopify: si un canal está a menos de la mitad o a más de 2,5 veces, casi seguro
// la lista está mal cargada o el SKU es de otro tamaño/pack. Devuelve null si cierra o si falta algún dato.
export const RARE_LOW = 0.5;
export const RARE_HIGH = 2.5;
export function rarePrice({ rows = [], refs = {} } = {}, rate = null) {
  const retail = pickRow(rows, 'minorista', 1);
  if (!retail || !rate) return null;
  const listArs = retail.gross * rate;
  if (!(listArs > 0)) return null;
  for (const [channel, ref] of [['Mercado Libre', refs.ml], ['Shopify', refs.shopify]]) {
    const price = Number(ref?.price);
    if (!(price > 0)) continue;
    const ratio = price / listArs;
    if (ratio < RARE_LOW || ratio > RARE_HIGH) return { channel, price, listArs, ratio: Math.round(ratio * 10) / 10 };
  }
  return null;
}
