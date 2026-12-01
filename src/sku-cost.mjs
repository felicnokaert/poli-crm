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

// Solo cantidades de pack conocidas: un número final puede ser un tamaño (RE-608-750 = 750 g) o kilos
// (KT-618-45 = 45 kg), no 750 o 45 unidades.
export const KNOWN_PACKS = new Set([2, 3, 4, 5, 6, 8, 10, 12, 20, 24, 25, 50]);
const titleSaysPack = (title, qty) => new RegExp(`(?:\\bx\\s*|\\bpack\\s*(?:x\\s*)?|\\bkit\\s*(?:x\\s*)?|\\bcombo\\s*(?:x\\s*)?)${qty}\\b(?!\\s*(?:ml|cc|g|gr|grs|kg|l|lt|lts|cm|mm|m|m2|mts))|\\b${qty}\\s*(?:unidades|unid|u)\\b`, 'i').test(String(title || ''));

function fromParts(sku, costs, title = '') {
  const parts = components(sku);
  if (parts.length === 1 && parts[0].qty === 1) return null;
  // Kit con «+»: cada cantidad tiene que ser 1 o un pack conocido. Un solo componente (BASE-N): además el título
  // tiene que decir el pack («x 12», «pack 12», «kit x3», «12 unidades»).
  if (parts.some((part) => !part.whole && part.qty !== 1 && !KNOWN_PACKS.has(part.qty))) return null;
  if (parts.length === 1 && !titleSaysPack(title, parts[0].qty)) return null;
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
    const built = fromParts(sku, costs, item.title);
    if (built) return { cost: { ...built, source: 'contabilium', via: `${sku} (estimado: armado con el costo por unidad)`, estimated: true }, status: 'ok' };
  }
  return { cost: null, status: 'no-en-contabilium', skus };
}

export const COST_STATUS_LABEL = { 'sin-sku': 'Sin SKU', 'no-en-contabilium': 'SKU no está en Contabilium' };
