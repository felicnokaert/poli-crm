// Compras → «Importación» (7/12, pedido de Felipe con la planilla «Solicitud de Compras Importación» de Juan:
// «que sea automático, como todo lo que veas que lo completa a mano un humano»). Lógica pura, sin base ni pantalla.
//
// Cada solicitud es un producto que alguien quiere traer (a veces sin SKU, a veces con el link de un competidor en
// Mercado Libre). La persona escribe solo lo que sabe (SKU o nombre o link y, si quiere, la cantidad y una nota); el resto
// se completa solo al mostrarla:
//   foto: catálogo del cotizador → foto de nuestra publicación de ML que más vende → la de la publicación pegada;
//   descripción: catálogo → título de ML → lo que se deduce del texto del link;
//   link de ML: nuestra publicación ACTIVA que más vende con ese SKU (si pegaron la de un competidor, queda aparte);
//   cantidad sugerida: la de «Qué comprar» (src/purchase-needs.mjs) si hay demanda medida; si no, la que escribió la persona;
//   estado y fecha de ingreso: si está vinculada a una orden de compra salen de la orden (Pedido / En camino / Ingresado
//   con la fecha de la recepción); sin orden, a mano.
// Se guarda en crm_system_status key 'compras-importacion' (lib/purchase-import.mjs). Nunca le manda nada a un proveedor.
import { normCode } from './quote-stock.mjs';

export const IMPORT_KEY = 'compras-importacion';
export const IMPORT_STATES = [
  ['solicitud', 'Solicitud de compra'],
  ['cotizando', 'Cotizando'],
  ['pedido', 'Pedido'],
  ['en_camino', 'En camino'],
  ['ingresado', 'Ingresado'],
];
export const stateLabel = (id) => IMPORT_STATES.find(([key]) => key === id)?.[1] || id;
const STATE_IDS = new Set(IMPORT_STATES.map(([id]) => id));
const RANK = Object.fromEntries(IMPORT_STATES.map(([id], index) => [id, index]));
export const MAX_REQUESTS = 2000;

const DAY = 86400000;
const arToday = (now = Date.now()) => new Date(now - 3 * 3600000).toISOString().slice(0, 10);
const dayIndex = (day) => Math.floor(Date.parse(`${String(day).slice(0, 10)}T12:00:00Z`) / DAY);
const clip = (value, max) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const plain = (value) => String(value || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const isDay = (value) => /^\d{4}-\d{2}-\d{2}$/.test(String(value || '')) && !Number.isNaN(Date.parse(`${value}T12:00:00Z`));

/** SKU del catálogo: mayúsculas y sin espacios (como normCode). Vacío = producto nuevo «sin SKU». */
export const normSku = (value) => normCode(String(value || '').trim()).slice(0, 60);

const SLUG_STOP = new Set(['jm', 'up', 'pm', 'p']);
function titleFromSlug(slug = '') {
  const words = decodeURIComponent(String(slug)).replace(/[_+]/g, '-').split('-').map((word) => word.trim()).filter((word) => word && !SLUG_STOP.has(word.toLowerCase()));
  if (!words.length) return '';
  const text = words.join(' ').toLowerCase();
  return clip(text.charAt(0).toUpperCase() + text.slice(1), 140);
}

/**
 * Link de Mercado Libre → { id, kind, url, title }. kind 'item' = una publicación (MLA-123… en el camino o item_id/wid
 * en la dirección), 'catalog' = página de catálogo (/p/MLA…; no es una publicación: no se cruza con las nuestras).
 * El título sale del texto del link (articulo.mercadolibre.com.ar/MLA-123-rodillo-puntas-5-cm-_JM → «Rodillo puntas 5 cm»).
 * Devuelve null si no hay un ID de Mercado Libre.
 */
export function parseMlLink(input = '') {
  const text = String(input || '').trim();
  if (!text) return null;
  const urlMatch = text.match(/(?:https?:\/\/)?(?:[\w-]+\.)*mercadoli[bv]re\.com(?:\.[a-z]{2})?\/\S*/i);
  const url = urlMatch ? (/^https?:/i.test(urlMatch[0]) ? urlMatch[0] : `https://${urlMatch[0]}`).replace(/[)\].,;]+$/, '') : '';
  let path = url ? url.replace(/^https?:\/\/[^/]+/i, '') : text;
  const query = path.includes('?') ? path.slice(path.indexOf('?')) : '';
  path = path.replace(/[?#].*$/, '');
  const slugBefore = (index) => path.slice(0, index).split('/').filter(Boolean).filter((part) => !/^(up|p)$/i.test(part)).pop() || '';
  // Publicación elegida dentro de una página de catálogo o de producto (item_id:MLA…, wid=MLA…).
  const chosen = query.match(/(?:item_id|wid|itemId)(?:=|%3A|:)(MLA-?\d{6,})/i);
  const catalog = path.match(/\/(?:p|up)\/(MLAU?-?\d{5,})/i);
  if (chosen) return { id: `MLA${chosen[1].replace(/^MLA-?/i, '')}`, kind: 'item', url, title: titleFromSlug(catalog ? slugBefore(catalog.index) : '') };
  if (catalog) return { id: catalog[1].toUpperCase().replace('-', ''), kind: 'catalog', url, title: titleFromSlug(slugBefore(catalog.index)) };
  const item = path.match(/MLA-?(\d{6,})(?:-([^/]*))?/i);
  if (!item) return null;
  const slug = String(item[2] || '').replace(/-?_JM.*$/i, '').replace(/_[A-Z]{2,}.*$/, '');
  return { id: `MLA${item[1]}`, kind: 'item', url, title: titleFromSlug(slug) };
}

const num = (value) => {
  if (value === '' || value == null) return null;
  if (typeof value === 'number') return Number.isFinite(value) && value >= 0 ? value : null;
  let text = String(value).replace(/\s/g, '');
  if (text.includes(',')) text = text.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(text)) text = text.replace(/\./g, '');
  const parsed = Number(text);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
};

/** Fecha escrita (18/09/2026, 18/09/26, 2026-09-18) → AAAA-MM-DD, o '' si no se entiende. */
export function parseDay(value = '') {
  const text = String(value || '').trim();
  if (isDay(text)) return text;
  const match = text.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/);
  if (!match) return '';
  const year = match[3].length === 2 ? `20${match[3]}` : match[3];
  const day = `${year}-${match[2].padStart(2, '0')}-${match[1].padStart(2, '0')}`;
  return isDay(day) && new Date(`${day}T12:00:00Z`).getUTCDate() === Number(match[1]) ? day : '';
}

/**
 * Lo que guarda el servidor (también lo usa la pantalla antes de mandar). Valida y recorta; nunca precios.
 * input: { id?, sku, name, mlUrl, qty, status, orderId, ingreso, notes }.
 */
export function cleanRequest(input = {}, { who = '', now = Date.now(), previous = null } = {}) {
  const ml = parseMlLink(input.mlUrl || input.ml || '');
  const sku = normSku(input.sku);
  const name = clip(input.name, 200);
  if (!sku && !name && !ml) return { error: 'Escribí el SKU, el nombre o pegá el link de Mercado Libre.' };
  const status = STATE_IDS.has(input.status) ? input.status : (previous?.status || 'solicitud');
  const qty = num(input.qty);
  const ingreso = parseDay(input.ingreso);
  const at = new Date(now).toISOString();
  const id = clip(input.id, 40) || previous?.id || `imp-${now.toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  return {
    item: {
      id,
      sku,
      name,
      mlId: ml?.id || '',
      mlKind: ml?.kind || '',
      mlUrl: ml ? clip(ml.url || `https://articulo.mercadolibre.com.ar/${ml.id.replace(/^MLA/, 'MLA-')}`, 500) : '',
      mlTitle: ml?.title || '',
      qty: qty == null ? null : Math.round(qty * 100) / 100,
      status,
      orderId: clip(input.orderId, 60),
      ingreso,
      notes: clip(input.notes, 500),
      createdAt: previous?.createdAt || at,
      createdBy: previous?.createdBy || clip(who, 120),
      updatedAt: at,
      updatedBy: clip(who, 120),
    },
  };
}

/** Une una solicitud nueva o editada con la lista guardada (por id). Máximo MAX_REQUESTS (las más nuevas). */
export function upsertRequest(list = [], item) {
  const others = list.filter((entry) => entry && entry.id !== item.id);
  return [item, ...others].sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''))).slice(0, MAX_REQUESTS);
}

/**
 * Renglones pegados desde la planilla de Juan (columnas SKU, Descripción, Imagen, Cantidad, Link ML, Estado, Fecha de
 * ingreso, separadas por tabulación, «;» o «|»). No depende del orden: cada celda se reconoce por lo que es (link, fecha,
 * número, código o texto). La primera fila con «SKU» y «Descripción» se toma como encabezado y se saltea.
 */
export function parsePasted(text = '') {
  const out = [];
  for (const rawLine of String(text || '').split(/\r?\n/)) {
    if (!rawLine.trim()) continue;
    const cells = rawLine.split(/\t|\s*[;|]\s*/).map((cell) => cell.trim()).filter(Boolean);
    if (!cells.length) continue;
    if (/sku/i.test(cells.join(' ')) && /descrip/i.test(cells.join(' '))) continue;
    const entry = { sku: '', name: '', mlUrl: '', qty: null, status: '', ingreso: '', notes: '' };
    for (const cell of cells) {
      if (/mercadoli[bv]re|^MLA-?\d{6,}$/i.test(cell) && parseMlLink(cell)) { entry.mlUrl = cell; continue; }
      if (/^https?:\/\//i.test(cell)) continue; // foto u otro link: la foto sale sola
      const day = parseDay(cell);
      if (day) { entry.ingreso = day; continue; }
      const state = IMPORT_STATES.find(([id, label]) => plain(cell) === plain(label) || plain(cell) === id);
      if (state) { entry.status = state[0]; continue; }
      if (/^ingres[oó]\b/i.test(cell)) { const inner = parseDay(cell.replace(/^ingres[oó]\s*/i, '')); if (inner) { entry.ingreso = inner; entry.status = 'ingresado'; continue; } }
      if (/^\d+([.,]\d+)?$/.test(cell) && entry.qty == null) { entry.qty = num(cell); continue; }
      if (!entry.sku && !entry.name && /^[A-Z0-9][A-Z0-9._/-]*\d[A-Z0-9._/-]*$/.test(cell) && /[A-Z]/.test(cell) && cell.length <= 40) { entry.sku = cell; continue; }
      if (!entry.name) { entry.name = cell; continue; }
      entry.notes = entry.notes ? `${entry.notes} · ${cell}` : cell;
    }
    if (entry.ingreso) entry.status = 'ingresado'; // con fecha de ingreso ya llegó, diga lo que diga la columna Estado
    if (entry.sku || entry.name || entry.mlUrl) out.push(entry);
  }
  return out;
}

/** El texto de la caja de carga: SKU, nombre o link de ML (se reconoce solo). */
export function parseQuickInput(text = '') {
  const value = String(text || '').trim();
  if (!value) return { sku: '', name: '', mlUrl: '' };
  if (parseMlLink(value) && /mercadoli[bv]re|^MLA-?\d{6,}$/i.test(value)) return { sku: '', name: '', mlUrl: value };
  const [first, ...rest] = value.split(/\s+/);
  if (/^[A-Z0-9][A-Z0-9._/-]*\d[A-Z0-9._/-]*$/i.test(first) && /[A-Z]/i.test(first) && first === first.toUpperCase()) return { sku: first, name: rest.join(' '), mlUrl: '' };
  return { sku: '', name: value, mlUrl: '' };
}

/** SKU de una publicación (el de la publicación o el de cualquiera de sus variaciones). */
const listingSkus = (item = {}) => {
  const skus = new Set();
  if (item.sku) skus.add(normSku(item.sku));
  for (const variation of Array.isArray(item.variation_skus) ? item.variation_skus : []) if (variation?.sku) skus.add(normSku(variation.sku));
  return skus;
};

/** Nuestra publicación ACTIVA que más vende por SKU: Map SKU → ml_item. */
export function bestListingBySku(items = []) {
  const out = new Map();
  for (const item of items) {
    if (item?.status && item.status !== 'active') continue;
    for (const sku of listingSkus(item)) {
      const current = out.get(sku);
      if (!current || (Number(item.sold_quantity) || 0) > (Number(current.sold_quantity) || 0)) out.set(sku, item);
    }
  }
  return out;
}

/** Unidades vendidas por SKU en los últimos N días (renglones de Contabilium: FC y COT suman, NC restan). */
export function salesLastDays(lines = [], { days = 30, today = arToday() } = {}) {
  const from = dayIndex(today) - days;
  const out = new Map();
  for (const line of lines) {
    const code = normCode(line?.codigo);
    if (!code || !line.fecha || dayIndex(line.fecha) <= from) continue;
    const qty = Math.abs(Number(line.cantidad) || 0);
    const sign = Number(line.signo) || (/^NC/i.test(String(line.tipo || '')) ? -1 : 1);
    out.set(code, (out.get(code) || 0) + qty * (sign < 0 ? -1 : 1));
  }
  return out;
}

/**
 * Cantidad sugerida: si «Qué comprar» tiene demanda medida para el SKU, la suya (0 = cubierto); si no, la que escribió
 * la persona. La que escribe la persona siempre se puede usar para pedir (override) y se muestra al lado.
 */
export function suggestedQty(request = {}, needRow = null) {
  const manual = request.qty == null || request.qty === '' ? null : Number(request.qty);
  const measured = needRow && (Number(needRow.perMonth) > 0 || needRow.production);
  if (measured) {
    const auto = Number(needRow.suggested) || 0;
    return { qty: manual ?? auto, auto, manual, source: manual != null && manual !== auto ? 'a mano (Qué comprar dice otra)' : 'Qué comprar', covered: auto === 0, perMonth: needRow.perMonth };
  }
  return { qty: manual, auto: null, manual, source: manual != null ? 'a mano' : 'sin dato', covered: false, perMonth: null };
}

/**
 * Estado y fecha de ingreso de una solicitud. Con orden vinculada mandan la orden y sus recepciones:
 * borrador/pedida → Pedido, en_camino → En camino, recibida (o este SKU recibido completo) → Ingresado con la fecha de
 * la PRIMERA recepción que trajo el SKU (sin SKU, la última recepción de la orden). Una orden cancelada no cuenta.
 * Sin orden, queda lo que se marcó a mano. events: purchase_order_events con kind 'recibida'.
 */
export function effectiveStatus(request = {}, { orders = [], items = [], events = [] } = {}) {
  const order = request.orderId ? orders.find((entry) => entry.id === request.orderId) : null;
  const manual = { status: STATE_IDS.has(request.status) ? request.status : 'solicitud', ingreso: request.ingreso || '', ingresoSource: request.ingreso ? 'a mano' : '', order: null };
  if (!order || order.status === 'cancelada') return { ...manual, orderMissing: Boolean(request.orderId) && !order, orderCancelled: order?.status === 'cancelada' };
  const sku = normSku(request.sku);
  const lines = items.filter((item) => item.order_id === order.id && (!sku || normSku(item.sku) === sku));
  const ordered = lines.reduce((sum, item) => sum + (Number(item.quantity) || 0), 0);
  const received = lines.reduce((sum, item) => sum + Math.min(Number(item.received_qty) || 0, Number(item.quantity) || 0), 0);
  const receptions = events.filter((event) => event.order_id === order.id && event.kind === 'recibida')
    .filter((event) => !sku || (event.detail?.renglones || []).some((row) => normSku(row.sku) === sku && Number(row.qty) > 0))
    .map((event) => String(event.at || '').slice(0, 10)).filter(Boolean).sort();
  const skuDone = sku && lines.length ? ordered > 0 && received >= ordered : false;
  const arrived = order.status === 'recibida' || skuDone || (!lines.length && order.status === 'recibida_parcial' && !sku);
  if (arrived) {
    const day = receptions[receptions.length - 1] || String(order.updated_at || '').slice(0, 10);
    // Fecha de ingreso = cuando terminó de llegar (la última recepción con ese SKU).
    return { status: 'ingresado', ingreso: day || request.ingreso || '', ingresoSource: day ? `recepción de ${order.number || 'la orden'}` : 'a mano', order, partial: false };
  }
  const partial = received > 0 || order.status === 'recibida_parcial';
  const status = order.status === 'en_camino' || order.status === 'recibida_parcial' ? 'en_camino' : 'pedido';
  return { status, ingreso: '', ingresoSource: '', order, partial, partialText: partial && ordered ? `llegó ${received} de ${ordered}` : '', firstReception: receptions[0] || '' };
}

/** Órdenes que podrían ser la de esta solicitud: las que tienen el SKU (no práctica, no canceladas), la más nueva primero. */
export function candidateOrders(request = {}, { orders = [], items = [] } = {}) {
  const sku = normSku(request.sku);
  const valid = orders.filter((order) => !order.is_test && order.status !== 'cancelada');
  const withSku = sku ? new Set(items.filter((item) => normSku(item.sku) === sku).map((item) => item.order_id)) : new Set();
  const byDate = (a, b) => String(b.created_at || b.updated_at || '').localeCompare(String(a.created_at || a.updated_at || ''));
  const matching = valid.filter((order) => withSku.has(order.id)).sort(byDate);
  const rest = valid.filter((order) => !withSku.has(order.id)).sort(byDate);
  return { matching, rest };
}

/**
 * Las filas de la pantalla y del CSV: la solicitud con todo lo que se completa solo.
 * data: { catalogBySku: Map SKU → { name, photo }, bestBySku: Map SKU → ml_item (nuestra que más vende),
 *         mlById: Map id → ml_item (para un link pegado nuestro), needsBySku: Map SKU → fila de Qué comprar,
 *         stock: Map SKU → { vd, mdq, gen }, sales30: Map SKU → unidades, orders, items, events }.
 */
export function buildImportRows(requests = [], data = {}) {
  const { catalogBySku = new Map(), bestBySku = new Map(), mlById = new Map(), needsBySku = new Map(), stock = new Map(), sales30 = new Map() } = data;
  return requests.filter(Boolean).map((request) => {
    const pasted = request.mlId ? mlById.get(request.mlId) || null : null;
    const own = Boolean(pasted);
    let sku = normSku(request.sku);
    let skuSource = sku ? 'escrito' : '';
    if (!sku && pasted) {
      const skus = [...listingSkus(pasted)];
      if (skus.length === 1) { sku = skus[0]; skuSource = 'de nuestra publicación'; }
    }
    const catalog = sku ? catalogBySku.get(sku) || null : null;
    const best = sku ? bestBySku.get(sku) || null : null;
    const ourListing = best || pasted;
    const photo = catalog?.photo || ourListing?.picture_url || ourListing?.thumbnail || pasted?.picture_url || '';
    const photoSource = catalog?.photo ? 'catálogo' : ourListing && photo ? 'Mercado Libre' : '';
    const name = request.name || catalog?.name || ourListing?.title || request.mlTitle || '';
    const nameSource = request.name ? 'escrito' : catalog?.name ? 'catálogo' : ourListing?.title ? 'Mercado Libre' : request.mlTitle ? 'texto del link' : '';
    const competitorUrl = request.mlUrl && !own ? request.mlUrl : '';
    const ourUrl = ourListing?.permalink || (own ? request.mlUrl : '');
    const needRow = sku ? needsBySku.get(sku) || null : null;
    const suggestion = suggestedQty(request, needRow);
    const status = effectiveStatus(request, data);
    const stockRow = sku ? stock.get(sku) : null;
    const stockQty = stockRow ? (stockRow.vd || 0) + (stockRow.mdq || 0) + (stockRow.gen || 0) : null;
    return {
      ...request,
      sku, skuSource, noSku: !sku,
      inCatalog: Boolean(catalog),
      displayName: name, nameSource,
      photo, photoSource,
      ourUrl, ourTitle: ourListing?.title || '', ourSold: ourListing ? Number(ourListing.sold_quantity) || 0 : null,
      competitorUrl, competitorTitle: competitorUrl ? request.mlTitle : '', catalogPage: request.mlKind === 'catalog',
      suggestion,
      sold30: sku && sales30.has(sku) ? Math.round(sales30.get(sku) * 100) / 100 : sku ? 0 : null,
      stock: stockQty == null ? null : Math.round(stockQty * 100) / 100,
      effective: status,
    };
  });
}

/** Filtros de la lista: estado ('abiertas' = todo menos Ingresado), sin SKU, texto. Orden: estado y más nuevas arriba. */
export function filterImportRows(rows = [], { status = 'abiertas', text = '', onlyNoSku = false } = {}) {
  const words = plain(text).split(/\s+/).filter(Boolean);
  return rows.filter((row) => (status === 'abiertas' ? row.effective.status !== 'ingresado' : !status || row.effective.status === status)
    && (!onlyNoSku || row.noSku)
    && words.every((word) => plain(`${row.sku} ${row.displayName} ${row.notes} ${row.competitorTitle} ${row.effective.order?.number || ''} ${row.effective.order?.supplier || ''}`).includes(word)))
    .sort((a, b) => RANK[a.effective.status] - RANK[b.effective.status] || String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
}

export function statusCounts(rows = []) {
  const out = Object.fromEntries(IMPORT_STATES.map(([id]) => [id, 0]));
  for (const row of rows) out[row.effective.status] = (out[row.effective.status] || 0) + 1;
  out.abiertas = rows.length - out.ingresado;
  out.sinSku = rows.filter((row) => row.noSku).length;
  return out;
}

const fmtDay = (day) => (day ? `${day.slice(8, 10)}/${day.slice(5, 7)}/${day.slice(0, 4)}` : '');
const csvCell = (value) => {
  const text = String(value ?? '');
  return /[;"\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

/** Lo que va al proveedor (CSV y para imprimir): sin precios, sin ventas ni stock. */
export function supplierLines(rows = []) {
  return rows.map((row) => ({
    sku: row.sku || 'sin SKU',
    descripcion: row.displayName,
    cantidad: row.suggestion.qty == null ? '' : row.suggestion.qty,
    referencia: row.competitorUrl || row.ourUrl || '',
    foto: row.photo || '',
    notas: row.notes || '',
    estado: stateLabel(row.effective.status),
    ingreso: fmtDay(row.effective.ingreso),
  }));
}

/** CSV con «;» (Excel en español) y BOM para los acentos. */
export function importCsv(rows = []) {
  const head = ['SKU', 'Descripción', 'Cantidad', 'Link de referencia', 'Foto', 'Notas', 'Estado', 'Fecha de ingreso'];
  const body = supplierLines(rows).map((line) => [line.sku, line.descripcion, line.cantidad, line.referencia, line.foto, line.notas, line.estado, line.ingreso].map(csvCell).join(';'));
  return `﻿${[head.join(';'), ...body].join('\n')}`;
}

const esc = (value) => String(value ?? '').replace(/[&<>"]/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[char]));

/** Hoja para imprimir o guardar como PDF (sin precios). */
export function importPrintHtml(rows = [], { title = 'Solicitud de compra · Importación', today = arToday() } = {}) {
  const body = supplierLines(rows).map((line) => `<tr><td>${line.foto ? `<img src="${esc(line.foto)}" alt="">` : ''}</td><td><strong>${esc(line.sku)}</strong></td><td>${esc(line.descripcion)}${line.notas ? `<br><small>${esc(line.notas)}</small>` : ''}${line.referencia ? `<br><small>${esc(line.referencia)}</small>` : ''}</td><td class="n">${esc(line.cantidad)}</td></tr>`).join('');
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>${esc(title)}</title><style>
body{font-family:Arial,Helvetica,sans-serif;color:#111;margin:24px;font-size:12px}h1{font-size:18px;margin:0 0 4px}p{margin:0 0 14px;color:#555}
table{width:100%;border-collapse:collapse}th,td{border-bottom:1px solid #ccc;padding:6px;text-align:left;vertical-align:top}th{font-size:11px;text-transform:uppercase;color:#555}
td.n,th.n{text-align:right;white-space:nowrap}img{width:56px;height:56px;object-fit:contain}small{color:#555;word-break:break-all}
</style></head><body><h1>${esc(title)}</h1><p>Grupo Poliplast · ${fmtDay(today)} · ${rows.length} ${rows.length === 1 ? 'producto' : 'productos'}</p>
<table><thead><tr><th>Foto</th><th>SKU</th><th>Descripción</th><th class="n">Cantidad</th></tr></thead><tbody>${body}</tbody></table></body></html>`;
}
