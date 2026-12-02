import { comparePrice, listingStatusLabel, packFromTitle, packOf, priceIssueText } from './ml-pack.mjs';
// Competencia por catálogo (23/10): lo que guarda lib/ml-catalog.mjs en ml_catalog_status, listo para mostrar y
// para el asistente. Primero lo que perdemos (con cuánto habría que bajar), después lo que compartimos y ganamos.
const STATUS = {
  competing: { label: 'Perdemos', tone: 'bad', order: 0 },
  sharing_first_place: { label: 'Compartimos el 1.º', tone: 'warn', order: 1 },
  winning: { label: 'Ganamos', tone: 'good', order: 2 },
  listed: { label: 'Sin competir', tone: 'muted', order: 3 },
};
const statusOf = (value) => STATUS[value] || { label: 'Sin dato', tone: 'muted', order: 4 };
const pct = (part, whole) => (part != null && whole ? Math.round(((part - whole) / whole) * 1000) / 10 : null);
const REVIEW = { label: 'Revisar', tone: 'warn', order: 3.5 };
// 1/12 (Felipe: «el que dice que está ganando es una publicación nuestra»): ML no da el vendedor que gana, pero sí la
// publicación; si esa publicación es nuestra (otra cuenta u otra publicación de la misma), no «perdemos».
const OWN = { label: 'Gana otra publicación nuestra', tone: 'muted', order: 2.5 };

// 02/12 (Felipe: «el link de arriba tiene que ir SIEMPRE a NUESTRA publicación»): ml_catalog_status.permalink es la
// página del producto de catálogo (/p/MLA…), donde gana cualquiera. Nuestra publicación: la de ml_items o el MLA armado.
export function itemLink(id, item = null) {
  if (item?.permalink) return item.permalink;
  const match = /^([A-Z]{3})(\d+)$/.exec(String(id || '').trim());
  return match ? `https://articulo.mercadolibre.com.ar/${match[1]}-${match[2]}` : '';
}
// Tienda propia por SKU: shopify_products.handle → https://poliplaststore.com/products/<handle> (solo productos activos).
export const STORE_URL = 'https://poliplaststore.com/products/';
export function shopifyLinks(products = [], variants = []) {
  const handle = new Map(products.filter((product) => String(product.status || '').toUpperCase() === 'ACTIVE' && product.handle).map((product) => [String(product.id), product.handle]));
  const out = {};
  for (const variant of variants) {
    const sku = String(variant.sku || '').trim().toUpperCase();
    const found = handle.get(String(variant.product_id));
    if (sku && found && !out[sku]) out[sku] = `${STORE_URL}${found}`;
  }
  return out;
}

// `items` (ml_items con id, sku, title, status) sirve para saber la presentación y si nuestra publicación está
// pausada: un pack x12 dentro de la página de 1 unidad no «pierde», está mal ubicado (1/12).
export function catalogView(rows = [], { nickname = {}, items = [], shopify = {} } = {}) {
  const itemById = new Map(items.map((item) => [String(item.id), item]));
  const view = rows.map((row) => {
    const item = itemById.get(String(row.item_id)) || null;
    const ourPrice = row.our_price == null ? null : Number(row.our_price);
    const cheapest = row.cheapest_price == null ? null : Number(row.cheapest_price);
    const reference = cheapest ?? (row.winner_is_ours ? null : row.winner_price == null ? null : Number(row.winner_price));
    const check = comparePrice({ ours: ourPrice, theirs: reference, ourPack: item ? packOf(item) : 1, theirPack: packFromTitle(row.product_name) });
    const issue = check.issue ? priceIssueText(check) : '';
    const winnerItem = row.winner_item_id ? itemById.get(String(row.winner_item_id)) || null : null;
    const winsSelf = Boolean(row.winner_item_id) && String(row.winner_item_id) === String(row.item_id);
    const ownWinner = Boolean(winnerItem) && !winsSelf;
    const state = issue ? REVIEW : ownWinner && row.status !== 'winning' ? OWN : statusOf(row.status);
    const toWin = issue ? null : row.price_to_win == null ? null : Number(row.price_to_win);
    return {
      ...row,
      state,
      issue,
      listing: item ? listingStatusLabel(item.status) : '',
      account: nickname[row.seller_id] || '',
      ourLink: itemLink(row.item_id, item),
      shopifyLink: item?.sku ? shopify[String(item.sku).trim().toUpperCase()] || '' : '',
      ownWinner,
      winner: winsSelf ? 'esta publicación' : ownWinner ? `nosotros · ${nickname[winnerItem.seller_id] || 'otra cuenta'}${winnerItem.seller_id === row.seller_id ? ' (misma cuenta, otra publicación)' : ''}` : row.winner_is_ours ? `nosotros${nickname[row.winner_seller_id] ? ` (${nickname[row.winner_seller_id]})` : ''}` : row.winner_nickname || (row.winner_seller_id ? `vendedor ${row.winner_seller_id}` : row.winner_item_id ? 'otro vendedor' : ''),
      // Cuánto habría que bajar para ganar (solo si perdemos o compartimos y ML da el precio).
      cut: state.order <= 1 && toWin != null && ourPrice != null && toWin < ourPrice ? { amount: ourPrice - toWin, pct: pct(toWin, ourPrice) } : null,
      vsCheapest: issue ? null : cheapest != null && ourPrice != null ? pct(ourPrice, cheapest) : null,
    };
  });
  view.sort((a, b) => a.state.order - b.state.order || (a.cut?.pct ?? 0) - (b.cut?.pct ?? 0) || String(a.product_name).localeCompare(String(b.product_name)));
  const counts = { total: view.length, losing: 0, sharing: 0, winning: 0, alone: 0, review: 0, own: 0 };
  for (const row of view) {
    if (row.issue) counts.review += 1;
    else if (row.state === OWN) counts.own += 1;
    else if (row.status === 'competing') counts.losing += 1;
    else if (row.status === 'sharing_first_place') counts.sharing += 1;
    else if (row.status === 'winning') counts.winning += 1;
    else if (row.status === 'listed') counts.alone += 1;
  }
  return { rows: view, counts };
}

export function catalogContext(view, { max = 12 } = {}) {
  if (!view?.rows?.length) return '';
  const money = (value) => (value == null ? '—' : `$ ${Math.round(Number(value)).toLocaleString('es-AR')}`);
  const { counts } = view;
  const lines = [`CATÁLOGO DE MERCADO LIBRE (nuestras publicaciones que compiten en una misma página de producto; dato de Mercado Libre, se revisa una vez por día): ${counts.total} en total, perdemos ${counts.losing}, compartimos el primer lugar en ${counts.sharing}, ganamos ${counts.winning}${counts.alone ? `, sin competencia ${counts.alone}` : ''}.`];
  for (const row of view.rows.filter((entry) => entry.state.order <= 1).slice(0, max)) {
    lines.push(`- ${String(row.product_name).slice(0, 70)}${row.account ? ` (${row.account})` : ''}: ${row.state.label.toLowerCase()}; nuestro precio ${money(row.our_price)}${row.price_to_win != null ? `, precio para ganar ${money(row.price_to_win)}` : ''}${row.winner ? `, gana ${row.winner}${row.winner_price != null ? ` a ${money(row.winner_price)}` : ''}` : ''}.`);
  }
  return lines.join('\n');
}

// 30/11 (pedido del chat de Poliplast App): filtros por cuenta, estado y texto para «Catálogo: quién gana».
export function filterCatalog(rows = [], { account = '', state = '', text = '' } = {}) {
  const query = String(text || '').trim().toLowerCase();
  return rows.filter((row) => (!account || String(row.seller_id) === String(account))
    && (!state || (state === 'pierdo' ? row.state.order <= 1 : state === 'revisar' ? Boolean(row.issue) : state === 'propio' ? row.state === OWN : !row.issue && row.state !== OWN && row.status === state))
    && (!query || `${row.product_name} ${row.item_id} ${row.winner || ''}`.toLowerCase().includes(query)));
}

// Todas las ofertas de un mismo producto de catálogo, lado a lado y de la más barata a la más cara: las nuestras
// (de todas las cuentas que lo publican) y las de otros vendedores que guardó la revisión del catálogo.
export function catalogOffers(row, catalogRows = [], competitors = [], { nickname = {}, items = [] } = {}) {
  const itemById = new Map(items.map((item) => [String(item.id), item]));
  if (!row) return { offers: [], oursCount: 0 };
  const siblings = row.product_id ? catalogRows.filter((entry) => entry.product_id === row.product_id) : [row];
  const ourIds = new Set(siblings.map((entry) => entry.item_id));
  const offers = siblings.map((entry) => ({
    id: entry.item_id,
    ours: true,
    who: nickname[entry.seller_id] || `cuenta ${entry.seller_id}`,
    price: entry.our_price == null ? null : Number(entry.our_price),
    permalink: entry.ourLink || itemLink(entry.item_id, itemById.get(String(entry.item_id))),
    winner: entry.status === 'winning' || (entry.winner_item_id && entry.winner_item_id === entry.item_id),
  }));
  const seen = new Set(offers.map((offer) => offer.id));
  for (const item of competitors) {
    if (!ourIds.has(item.our_item_id) || seen.has(item.id) || item.added_by !== 'catalogo') continue;
    seen.add(item.id);
    offers.push({
      id: item.id,
      ours: false,
      who: item.seller_nickname || item.competitor_name || `vendedor ${item.seller_id || ''}`.trim(),
      price: item.price == null ? null : Number(item.price),
      permalink: item.permalink || itemLink(item.id),
      freeShipping: Boolean(item.free_shipping),
      full: item.logistic_type === 'fulfillment',
      winner: siblings.some((entry) => entry.winner_item_id && entry.winner_item_id === item.id),
    });
  }
  offers.sort((a, b) => (a.price ?? Infinity) - (b.price ?? Infinity));
  const cheapest = offers.find((offer) => offer.price != null)?.price ?? null;
  for (const offer of offers) offer.vsCheapest = cheapest && offer.price != null ? Math.round(((offer.price - cheapest) / cheapest) * 1000) / 10 : null;
  return { offers, oursCount: siblings.length };
}
