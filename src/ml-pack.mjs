// Presentación (pack) de una publicación de Mercado Libre, para no comparar precios de cosas distintas (1/12):
// en el catálogo de ML puede quedar nuestro pack x12 dentro de la página de producto de 1 unidad, y la competencia
// decía «estamos 1.850 % arriba» (PU-46 manual: nuestro pack x12 + limpiador $370.500 contra $19.000 la unidad).

// El SKU del pack lleva la cantidad al final del primer componente: PS-EMPU46M-12+-L47-1 → 12; PS-EMPU46M-1 → 1.
// Solo enteros de 2 a 100 (más grande suele ser un tamaño: RE-608-750 son 750 g).
export function packFromSku(sku = '') {
  const first = String(sku || '').split('+')[0].trim();
  const last = first.split('-').pop();
  if (!/^\d{1,3}$/.test(last || '')) return 1;
  const value = Number(last);
  return value >= 2 && value <= 100 ? value : 1;
}

// «x12», «pack 12», «pack x 6», «kit x3» en el título (no «x 750 ml»).
export function packFromTitle(title = '') {
  const match = String(title || '').match(/\b(?:x|pack|kit|caja)\s*x?\s*(\d{1,3})\b(?!\s*(?:ml|cc|g|gr|grs|kg|l|lt|lts|cm|mm|m|m2|mts|un\b))/i);
  if (!match) return 1;
  const value = Number(match[1]);
  return value >= 2 && value <= 100 ? value : 1;
}

export const packOf = (item = {}) => Math.max(packFromSku(item.sku), packFromTitle(item.title));

const LISTING_STATUS = { paused: 'pausada', under_review: 'en revisión', closed: 'finalizada', inactive: 'inactiva' };
export const listingStatusLabel = (status) => LISTING_STATUS[status] || '';

// Compara nuestro precio con el de otro. Si la presentación es distinta y la diferencia de precio lo explica,
// compara por unidad; si la diferencia es enorme sin explicación (más de 3 veces), no da un % engañoso.
export function comparePrice({ ours, theirs, ourPack = 1, theirPack = 1 }) {
  const a = Number(ours);
  const b = Number(theirs);
  if (!(a > 0) || !(b > 0)) return { pct: null, issue: null };
  const ratio = a / b;
  const packRatio = ourPack / theirPack;
  const pct = (x, y) => Math.round(((x - y) / y) * 1000) / 10;
  if (packRatio !== 1 && ratio >= packRatio * 0.4 && ratio <= packRatio * 2.5) {
    const ourUnit = a / ourPack;
    const theirUnit = b / theirPack;
    return { pct: pct(ourUnit, theirUnit), perUnit: true, ourUnit, theirUnit, issue: 'otra-presentacion', ourPack, theirPack };
  }
  if (ratio > 3 || ratio < 1 / 3) return { pct: null, issue: 'precio-raro', ratio: Math.round(ratio * 10) / 10, ourPack, theirPack };
  return { pct: pct(a, b), issue: null };
}

export function priceIssueText(result) {
  if (!result?.issue) return '';
  if (result.issue === 'otra-presentacion') {
    return `Otra presentación: la nuestra es ${result.ourPack > 1 ? `pack x${result.ourPack}` : 'x1'} y la otra ${result.theirPack > 1 ? `pack x${result.theirPack}` : 'x1'}; se compara por unidad${result.pct == null ? '' : ` (${result.pct > 0 ? `${result.pct} % más cara` : result.pct < 0 ? `${Math.abs(result.pct)} % más barata` : 'mismo precio'})`}.`;
  }
  return `Precio ${result.ratio > 1 ? `${result.ratio.toLocaleString('es-AR')} veces el de` : `${(Math.round((1 / result.ratio) * 10) / 10).toLocaleString('es-AR')} veces menor que`} la otra publicación: probablemente es otro producto o un pack. Revisá que esté en el producto de catálogo correcto.`;
}
