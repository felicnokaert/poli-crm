// 10/12 (Felipe: «tiene que ser simple; mejor que Administrado y Real Trends»): Mercado Libre → «Hoy».
// Una sola mirada con 4 cosas y nada más: preguntas sin responder, reclamos abiertos, lo que se vende y está
// pausado sin stock, y el catálogo que perdimos. Cada bloque muestra cuántos y los 5 más importantes.
// Lógica pura (sin React ni Supabase): src/MlToday.jsx lee las tablas y llama a todayView.

const TOP = 5;
const HOUR = 3600 * 1000;

/** «hace 3 h», «hace 2 días». */
export function ago(iso, now = Date.now()) {
  const time = Date.parse(iso || '');
  if (!Number.isFinite(time)) return '';
  const hours = Math.max(0, (now - time) / HOUR);
  if (hours < 1) return 'hace menos de 1 h';
  if (hours < 24) return `hace ${Math.floor(hours)} h`;
  const days = Math.floor(hours / 24);
  return `hace ${days} día${days === 1 ? '' : 's'}`;
}

/** Preguntas pendientes, la más vieja primero (la que más espera). */
export function pendingQuestions(rows = [], seller = '') {
  return rows
    .filter((row) => row && row.status === 'pendiente' && (!seller || String(row.seller_id) === String(seller)))
    .sort((a, b) => String(a.asked_at || '').localeCompare(String(b.asked_at || '')));
}

/** Reclamos abiertos en Mercado Libre, el más viejo primero. */
export function openClaims(rows = [], nicknameBySeller = {}, seller = '') {
  const wanted = seller ? String(nicknameBySeller[seller] || '').toUpperCase() : '';
  return rows
    .filter((row) => row && row.estado_ml === 'opened' && (!wanted || String(row.cuenta || '').toUpperCase() === wanted))
    .sort((a, b) => String(a.fecha || '').localeCompare(String(b.fecha || '')));
}

/** Pausadas sin stock que se vendían: lo que hay que reponer. Las más visitadas primero. */
export function soldOutSelling(items = [], seller = '') {
  return items
    .filter((item) => item && item.status === 'paused' && item.available_quantity === 0 && Number(item.sold_quantity) > 0
      && (!seller || String(item.seller_id) === String(seller)))
    .sort((a, b) => (Number(b.visits_30d) || 0) - (Number(a.visits_30d) || 0) || (Number(b.sold_quantity) || 0) - (Number(a.sold_quantity) || 0));
}

/** Catálogo perdido: otro vendedor gana la compra. Las que más vendíamos primero. */
export function lostCatalog(rows = [], soldById = {}, seller = '') {
  return rows
    .filter((row) => row && row.status === 'competing' && (!seller || String(row.seller_id) === String(seller)))
    .sort((a, b) => (soldById[b.item_id] || 0) - (soldById[a.item_id] || 0));
}

/** Diferencia para ganar el catálogo: «bajar $ 1.200 (3 %)» o vacío si no hay dato. */
export function priceGap(row = {}) {
  const ours = Number(row.our_price);
  const win = Number(row.price_to_win);
  if (!(ours > 0) || !(win > 0) || win >= ours) return '';
  const diff = ours - win;
  return `bajar ${diff.toLocaleString('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 })} (${Math.round((diff / ours) * 100)} %)`;
}

/** Todo junto: { blocks: [{ key, title, count, top, empty, tab }], clean }. */
export function todayView({ questions = [], claims = null, items = [], catalog = [], nickname = {}, seller = '', now = Date.now() } = {}) {
  const soldById = Object.fromEntries(items.map((item) => [item.id, Number(item.sold_quantity) || 0]));
  const titleById = Object.fromEntries(items.map((item) => [item.id, item.title]));
  const q = pendingQuestions(questions, seller);
  const s = soldOutSelling(items, seller);
  const c = lostCatalog(catalog, soldById, seller);
  const blocks = [
    { key: 'preguntas', title: 'Preguntas sin responder', tab: 'responder', count: q.length, empty: 'Todo respondido.',
      top: q.slice(0, TOP).map((row) => ({ id: row.id, text: row.question, meta: [nickname[row.seller_id], ago(row.asked_at, now)].filter(Boolean).join(' · ') })) },
  ];
  if (claims) {
    const open = openClaims(claims, nickname, seller);
    blocks.push({ key: 'reclamos', title: 'Reclamos abiertos', tab: 'reclamos', count: open.length, empty: 'Sin reclamos abiertos.',
      top: open.slice(0, TOP).map((row) => ({ id: row.claim_id, text: row.resumen || row.motivo_cliente || `Reclamo ${row.claim_id}`, meta: [row.cuenta, ago(row.fecha, now)].filter(Boolean).join(' · ') })) });
  }
  blocks.push(
    { key: 'sin-stock', title: 'Pausadas sin stock que se venden', tab: 'publicaciones', count: s.length, empty: 'Nada para reponer.',
      top: s.slice(0, TOP).map((item) => ({ id: item.id, text: item.title, link: item.permalink, meta: [item.sku, nickname[item.seller_id], `${Number(item.visits_30d) || 0} visitas en 30 días`].filter(Boolean).join(' · ') })) },
    { key: 'catalogo', title: 'Catálogo que perdimos', tab: 'competencia', count: c.length, empty: 'Ganamos todos los catálogos.',
      top: c.slice(0, TOP).map((row) => ({ id: row.item_id, text: titleById[row.item_id] || row.product_name || row.item_id, link: row.permalink, meta: [row.winner_nickname ? `gana ${row.winner_nickname}` : '', priceGap(row)].filter(Boolean).join(' · ') })) },
  );
  return { blocks, clean: blocks.every((block) => block.count === 0) };
}
