// Costo de Contabilium por SKU de una publicación de Mercado Libre (1/12, Felipe: «que busque completo por SKU,
// también el de cada variación; si no lo encuentra, que diga por qué, no un 0»).
// Orden: SKU exacto → SKU de cada variación → pack armado con el SKU unitario (BASE-12 = 12 × BASE-1) y los demás
// componentes del kit («A-3+B-1»). Devuelve { cost: {ars|usd, source, via}, status } con status:
//   'ok' | 'sin-sku' (la publicación no tiene SKU ni en sus variaciones) | 'no-en-contabilium' (tiene SKU pero no hay costo).
export const normSku = (value) => String(value || '').trim().toUpperCase().replace(/\s+/g, '');

export function skusOfItem(item = {}) {
  const own = normSku(item.sku);
  const variations = (Array.isArray(item.variation_skus) ? item.variation_skus : []).map((entry) => normSku(entry?.sku)).filter(Boolean);
  return [...new Set([own, ...variations].filter(Boolean))];
}

function costValue(row) {
  if (!row) return null;
  const amount = Number(row.cost);
  if (!(amount > 0)) return null;
  return row.currency === 'ARS' ? { ars: amount } : { usd: amount };
}

// «PS-EMPU46M-12+-L47-1»: el componente que empieza con «-» hereda el prefijo del primero (PS-L47-1).
function components(sku) {
  const parts = sku.split('+').map((part) => part.trim()).filter(Boolean);
  const prefix = (parts[0] || '').split('-')[0];
  return parts.map((part) => (part.startsWith('-') && prefix ? `${prefix}${part}` : part)).map((part) => {
    const match = part.match(/^(.*)-(\d{1,3})$/);
    return match ? { base: match[1], qty: Number(match[2]) } : { base: part, qty: 1, whole: true };
  });
}

function fromParts(sku, costs) {
  const parts = components(sku);
  if (parts.length === 1 && parts[0].qty === 1) return null;
  let ars = 0;
  let usd = 0;
  for (const part of parts) {
    const unit = costValue(costs.get(part.whole ? part.base : `${part.base}-1`));
    if (!unit) return null;
    if (unit.ars != null) ars += unit.ars * part.qty; else usd += unit.usd * part.qty;
  }
  if (ars && usd) return null; // monedas mezcladas: no se suma
  return ars ? { ars } : { usd };
}

// `costs`: Map de SKU normalizado → fila de product_costs ({ cost, currency, source }).
export function costForItem(item, costs) {
  const skus = skusOfItem(item);
  if (!skus.length) return { cost: null, status: 'sin-sku' };
  for (const sku of skus) {
    const direct = costValue(costs.get(sku));
    if (direct) return { cost: { ...direct, source: costs.get(sku).source || 'contabilium', via: sku }, status: 'ok' };
  }
  for (const sku of skus) {
    const built = fromParts(sku, costs);
    if (built) return { cost: { ...built, source: 'contabilium', via: `${sku} (armado por unidad)` }, status: 'ok' };
  }
  return { cost: null, status: 'no-en-contabilium', skus };
}

export const COST_STATUS_LABEL = { 'sin-sku': 'Sin SKU', 'no-en-contabilium': 'SKU no está en Contabilium' };
