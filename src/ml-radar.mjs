// Radar de oportunidades de Mercado Libre (03/12, Felipe: «lo replicable de Nubimetrics sin pagarles»).
// Solo con datos que YA guardamos:
//   · ml_trends: lo más buscado por categoría, una foto por día (clave category_id + taken_on: el historial ya existe).
//   · ml_catalog_status: catálogo (ganamos / perdemos / precio para ganar) — se lee con catalogView.
//   · ml_items: nuestras publicaciones (títulos y categoría) · ml_item_economics: ventas, comisión y envío de 30 días.
// Tres tipos de oportunidad, cada una con un puntaje 0–100, el porqué en palabras simples, qué hacer y el impacto:
//   publicar: una búsqueda que sube (o aparece) y ningún título nuestro la nombra (producto que no tenemos).
//   titulo:   la búsqueda crece y tenemos una publicación en esa categoría que casi la nombra (le faltan palabras).
//   catalogo: perdemos o compartimos el catálogo y el precio para ganar está cerca, contando lo que nos queda.
// No escribe nada en Mercado Libre: solo propone.
// 03/12 (Felipe: «que sea RADAR»): se ve en el módulo RADAR (canal Mercado Libre; 6/12 dejó de ser pestaña de Mercado Libre) y, resumido, en Gerencia → Canales.
// Cada oportunidad lleva `canal` ('ml' hoy) para sumar después Shopify o ventas directas con la misma tarjeta.
import { plain } from './knowledge-search.mjs';
import { catalogView } from './ml-catalog-view.mjs';

const DAY = 86400000;
export const RADAR_KINDS = {
  publicar: { label: 'Publicar', tone: 'good' },
  titulo: { label: 'Mejorar título', tone: 'warn' },
  catalogo: { label: 'Ganar catálogo', tone: 'bad' },
};
// Canales del radar (hoy solo Mercado Libre). Para sumar otro: agregarlo acá y que su función devuelva filas con ese canal.
export const RADAR_CANALES = { ml: 'Mercado Libre' };
export const MAX_CUT_PCT = 25; // más de 25 % de baja para ganar un catálogo no es «cerca»
const MIN_WORD = 3;

const pesos = (value) => (typeof value === 'number' && Number.isFinite(value) ? `$ ${Math.round(value).toLocaleString('es-AR')}` : '—');
const clamp = (value) => Math.max(0, Math.min(100, Math.round(value)));
export const impactLevel = (score) => (score >= 70 ? 'alto' : score >= 45 ? 'medio' : 'bajo');
const wordsOf = (text) => [...new Set(plain(text).split(/[^a-z0-9ñ]+/).filter((word) => word.length >= MIN_WORD))];

// Fotos de tendencias → por categoría la última y la de hace ~7 días (la más cercana de ese día o antes; si no hay tan
// vieja, la anterior a la última). Para cada palabra: puesto hoy, puesto antes, cuántos subió y si es nueva.
export function trendMoves(trends = [], { days = 7 } = {}) {
  const byCategory = new Map();
  for (const row of trends) {
    if (!row?.category_id || !row.taken_on) continue;
    if (!byCategory.has(row.category_id)) byCategory.set(row.category_id, []);
    byCategory.get(row.category_id).push(row);
  }
  const out = [];
  for (const [categoryId, rows] of byCategory) {
    rows.sort((a, b) => String(a.taken_on).localeCompare(String(b.taken_on)));
    const latest = rows.at(-1);
    const target = new Date(Date.parse(latest.taken_on) - days * DAY).toISOString().slice(0, 10);
    const older = rows.filter((row) => row.taken_on < latest.taken_on);
    const before = older.filter((row) => row.taken_on <= target).at(-1) || older[0] || null;
    const prevRank = new Map((before?.keywords || []).map((item) => [plain(item.keyword), Number(item.rank)]));
    for (const item of latest.keywords || []) {
      const rank = Number(item.rank);
      if (!item.keyword || !Number.isFinite(rank)) continue;
      const was = prevRank.has(plain(item.keyword)) ? prevRank.get(plain(item.keyword)) : null;
      out.push({
        categoryId, categoryName: latest.category_name || categoryId, keyword: String(item.keyword), url: item.url || '', rank,
        before: was, up: was == null ? null : was - rank, isNew: Boolean(before) && was == null,
        since: before?.taken_on || null, takenOn: latest.taken_on,
      });
    }
  }
  return out;
}

// ¿Qué publicación nuestra cubre la búsqueda? full = el título tiene todas las palabras; partial = la de la misma
// categoría que tiene más (al menos la mitad), con las palabras que le faltan.
export function coverage(keyword, items = [], categoryId = '') {
  const words = wordsOf(keyword);
  if (!words.length) return { full: true, partial: null };
  let partial = null;
  for (const item of items) {
    const title = plain(item.title);
    const has = words.filter((word) => title.includes(word));
    if (has.length === words.length) return { full: true, partial: null };
    if (categoryId && item.category_id === categoryId && has.length >= Math.ceil(words.length / 2) && (!partial || has.length > partial.has)) {
      partial = { item, has: has.length, missing: words.filter((word) => !title.includes(word)) };
    }
  }
  return { full: false, partial };
}

// Lo que queda por unidad de una publicación (venta − comisión − envío, sin el costo del producto) y, si se conoce el
// costo, la ganancia. Sin ventas de 30 días: null.
export function perUnit(economics = null) {
  const units = Number(economics?.units_30d) || 0;
  if (!units) return null;
  const revenue = Number(economics.revenue_30d) || 0;
  const fees = Number(economics.fees_30d) || 0;
  const shipping = Number(economics.shipping_per_unit) || 0;
  const queda = (revenue - fees) / units - shipping;
  const cost = economics.unit_cost == null || economics.unit_cost === '' ? null : Number(economics.unit_cost);
  return { units, revenue, price: revenue / units, queda, ganancia: Number.isFinite(cost) && cost > 0 ? queda - cost : null };
}

function trendOpportunities(moves, items, unitsByCategory) {
  const out = [];
  for (const move of moves) {
    const rising = move.up != null && move.up > 0;
    // Solo lo que se mueve (sube o aparece) o está muy arriba y no cae: el resto es ruido.
    if (!rising && !move.isNew && (move.rank > 5 || (move.up != null && move.up < 0 && move.rank > 3))) continue;
    const cover = coverage(move.keyword, items, move.categoryId);
    if (cover.full) continue;
    const rankScore = Math.max(0, 30 - (move.rank - 1) * 1.2);
    const moveScore = rising ? Math.min(30, move.up * 3) : move.isNew ? 20 : 0;
    const sold = unitsByCategory.get(move.categoryId) || 0;
    const relevance = Math.min(20, sold / 5);
    const motion = rising ? `subió ${move.up} ${move.up === 1 ? 'puesto' : 'puestos'} (del ${move.before}.º al ${move.rank}.º)` : move.isNew ? `es nueva entre las más buscadas (hoy ${move.rank}.º)` : `está ${move.rank}.ª entre las más buscadas`;
    const where = `en «${move.categoryName}»`;
    const sells = sold ? ` Ya vendemos en esa categoría (${sold} u. en 30 días).` : '';
    if (cover.partial) {
      const score = clamp(15 + rankScore + moveScore + relevance);
      out.push({
        id: `titulo:${move.categoryId}:${plain(move.keyword)}:${cover.partial.item.id}`, kind: 'titulo', score, impact: impactLevel(score),
        what: `«${move.keyword}»`,
        why: `La búsqueda ${motion} ${where} y nuestra publicación «${cover.partial.item.title}» casi la nombra: le falta ${cover.partial.missing.map((word) => `«${word}»`).join(', ')}.${sells}`,
        todo: `Sumar ${cover.partial.missing.map((word) => `«${word}»`).join(' y ')} al título (si el producto lo es de verdad).`,
        impactText: `Búsqueda n.º ${move.rank} de su categoría.`,
        link: cover.partial.item.permalink || move.url, itemId: cover.partial.item.id, sellerId: cover.partial.item.seller_id || '',
      });
      continue;
    }
    const score = clamp(20 + rankScore + moveScore + relevance);
    out.push({
      id: `publicar:${move.categoryId}:${plain(move.keyword)}`, kind: 'publicar', score, impact: impactLevel(score),
      what: `«${move.keyword}»`,
      why: `La búsqueda ${motion} ${where} y ningún título nuestro la nombra: puede ser un producto que no tenemos publicado.${sells}`,
      todo: 'Ver si lo vendemos (o podemos conseguirlo) y publicarlo; si ya lo tenemos, que el título use esas palabras.',
      impactText: `Búsqueda n.º ${move.rank} de su categoría${rising ? `, en alza` : move.isNew ? ', nueva' : ''}.`,
      link: move.url,
    });
  }
  return out;
}

function catalogOpportunities(catalogRows, items, economicsById, nickname) {
  const view = catalogView(catalogRows, { items, nickname });
  const out = [];
  for (const row of view.rows) {
    if (row.issue || row.ownWinner) continue; // mal ubicada (otro pack) o gana otra nuestra: no es una oportunidad
    if (row.status !== 'competing' && row.status !== 'sharing_first_place') continue;
    const eco = perUnit(economicsById.get(String(row.item_id)));
    const others = Number(row.others_count) || 0;
    const name = row.product_name || row.item_id;
    if (row.cut) {
      const cutPct = Math.abs(row.cut.pct || 0);
      if (cutPct > MAX_CUT_PCT) continue;
      const target = Number(row.price_to_win);
      const after = eco ? eco.queda - row.cut.amount : null;
      const net = eco?.ganancia != null ? eco.ganancia - row.cut.amount : null;
      const pays = net != null ? net > 0 : after != null ? after > 0 : null;
      let score = 50 - cutPct * 2 + (eco ? Math.min(25, eco.units / 2) : 0) + (others <= 2 ? 10 : 0);
      if (pays === true) score += 15;
      if (pays === false) score -= 30;
      const queda = net != null ? `nos quedarían ${pesos(net)} de ganancia por unidad` : after != null ? `nos quedarían ${pesos(after)} por unidad (antes del costo del producto)` : 'no sabemos cuánto queda (sin ventas medidas en 30 días)';
      out.push({
        id: `catalogo:${row.item_id}`, kind: 'catalogo', score: clamp(score), impact: impactLevel(clamp(score)),
        what: name,
        why: `${row.status === 'competing' ? 'Perdemos' : 'Compartimos'} el catálogo y el precio para ganarlo está cerca: ${pesos(row.our_price)} → ${pesos(target)} (−${cutPct.toLocaleString('es-AR')} %). Con ese precio ${queda}.${others <= 2 ? ` Hay pocas ofertas (${others} de otros vendedores).` : ''}`,
        todo: pays === false ? `No conviene bajar a ${pesos(target)}: perderíamos plata. Mejor revisar envío, cuotas o Full.` : `Bajar a ${pesos(target)} para ganar el catálogo${pays == null ? ' (antes, confirmar el costo)' : ''}.`,
        impactText: eco ? `En juego: ${eco.units} u. y ${pesos(eco.revenue)} en 30 días de esta publicación.` : 'Hoy no tiene ventas medidas: ganar el catálogo la pone primera.',
        link: row.ourLink, itemId: row.item_id, sellerId: row.seller_id || '', account: row.account,
      });
    } else if (others <= 2) {
      const score = clamp(35 + (eco ? Math.min(20, eco.units / 2) : 0));
      out.push({
        id: `catalogo:${row.item_id}`, kind: 'catalogo', score, impact: impactLevel(score),
        what: name,
        why: `${row.status === 'competing' ? 'Perdemos' : 'Compartimos'} un catálogo con pocas ofertas (${others} de otros vendedores) y Mercado Libre no da un precio para ganar: suele decidirse por envío, cuotas o reputación.`,
        todo: 'Revisar envío gratis/Full, cuotas y que la publicación esté completa para ganar el catálogo.',
        impactText: eco ? `En juego: ${eco.units} u. y ${pesos(eco.revenue)} en 30 días.` : 'Sin ventas medidas en 30 días.',
        link: row.ourLink, itemId: row.item_id, sellerId: row.seller_id || '', account: row.account,
      });
    }
  }
  return out;
}

// Todo junto. Devuelve { rows (de mayor a menor puntaje), counts por tipo, faltan: [qué datos faltan para medir bien] }.
export function mlRadar({ trends = [], catalog = [], items = [], economics = [], nickname = {}, max = 200 } = {}) {
  const active = items.filter((item) => !item.status || item.status === 'active');
  const economicsById = new Map(economics.map((row) => [String(row.id), row]));
  const unitsByCategory = new Map();
  for (const item of active) {
    const units = Number(economicsById.get(String(item.id))?.units_30d) || 0;
    if (item.category_id && units) unitsByCategory.set(item.category_id, (unitsByCategory.get(item.category_id) || 0) + units);
  }
  const moves = trendMoves(trends);
  const rows = [
    ...trendOpportunities(moves, active, unitsByCategory),
    ...catalogOpportunities(catalog, items, economicsById, nickname),
  ].map((row) => ({ canal: 'ml', ...row })).sort((a, b) => b.score - a.score || String(a.what).localeCompare(String(b.what)));
  const days = new Set(trends.map((row) => row.taken_on).filter(Boolean));
  const faltan = [];
  if (!active.length) faltan.push('No hay publicaciones activas leídas (Configuración → Datos y conexiones → Mercado Libre → Actualizar todo).');
  if (!trends.length) faltan.push('No hay tendencias guardadas: se traen solas cada día (o Mercado Libre → Mercado → Tendencias → Actualizar).');
  else if (days.size < 2) faltan.push('Hay tendencias de un solo día: todavía no se puede medir qué búsqueda sube.');
  if (!catalog.length) faltan.push('No hay datos de catálogo (Mercado Libre → Mercado → Competencia → «Catálogo: quién gana»).');
  if (!economics.length) faltan.push('No hay ventas por publicación de 30 días: no se puede calcular lo que queda al bajar el precio.');
  const counts = { total: rows.length, publicar: 0, titulo: 0, catalogo: 0, alto: 0 };
  for (const row of rows) { counts[row.kind] += 1; if (row.impact === 'alto') counts.alto += 1; }
  const latest = [...days].sort().at(-1) || null;
  return { rows: rows.slice(0, max), counts, faltan, latestTrend: latest, enough: active.length > 0 && (trends.length > 0 || catalog.length > 0) };
}

export function filterRadar(rows = [], { kind = '', text = '', canal = '' } = {}) {
  const query = plain(text).trim();
  return rows.filter((row) => (!canal || row.canal === canal) && (!kind || row.kind === kind) && (!query || plain(`${row.what} ${row.why}`).includes(query)));
}
