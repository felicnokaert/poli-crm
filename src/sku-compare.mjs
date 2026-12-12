// 11/12 (Felipe: «que Diego tenga una comparativa de los SKU de Mercado Libre, Shopify y Contabilium completa»):
// Contabilium como cuarta fuente de Productos. Lógica pura (test/productos-contabilium.test.mjs). Solo lee: nada de
// esto escribe en Contabilium, Mercado Libre ni Shopify.
//
// De Contabilium salen tres lecturas que ya usa la app:
//  - contabilium_precios (sku, company, nombre): el catálogo de productos de cada empresa.
//  - crm_system_status «contabilium-stock» (stockMap de quote-stock / contabiliumIndex de stock-sheet): stock por
//    empresa y depósito (vd, mdq, gen = sin depósito, POLIPLAST).
//  - vista contabilium_ventas_por_codigo: unidades del último mes y de 3 meses (FC y COT suman, NC restan).
import { normSku } from './product-hub.mjs';
import { looseSku } from './stock-reconcile.mjs';
import { isNotProduct } from './stock-sheet.mjs';

export const COMPANY_LABEL = { POLIPLAST: 'Poliplast', POLIOCHO: 'Poliocho', FOAMFACTORY: 'Foam Factory', COMARG: 'Comarg' };
export const companyLabel = (key) => COMPANY_LABEL[key] || key;

const plain = (text) => String(text || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const num = (value) => (value == null || value === '' || !Number.isFinite(Number(value)) ? null : Number(value));

/** Códigos que no son productos (impuestos, notas de crédito, redondeos, «..»): no entran en la comparativa. */
export function isJunkCode(sku, name = '') {
  const code = normSku(sku);
  if (code.length < 3 || !/[A-Z0-9]/.test(code)) return true;
  return Boolean(name) && isNotProduct(name);
}

/**
 * Junta las tres lecturas de Contabilium por SKU normalizado.
 * precios: [{sku, company, nombre}] · stockDetail: detail de 'contabilium-stock' · sales: filas de la vista.
 * Devuelve Map SKU → { sku, name, names: {EMPRESA: nombre}, companies, stock, u30, u90 }.
 */
export function contabiliumBySku({ precios = [], stockDetail = null, sales = [] } = {}) {
  const out = new Map();
  const entry = (sku) => {
    if (!out.has(sku)) out.set(sku, { sku, name: '', names: {}, companies: [], stock: null, u30: 0, u90: 0, lastSale: '' });
    return out.get(sku);
  };
  const addCompany = (row, company) => { if (company && !row.companies.includes(company)) row.companies.push(company); };
  for (const item of precios || []) {
    const sku = normSku(item?.sku);
    if (!sku) continue;
    const row = entry(sku);
    const name = String(item.nombre || '').trim();
    const company = String(item.company || '').trim().toUpperCase();
    addCompany(row, company);
    if (name && company && !row.names[company]) row.names[company] = name;
    if (name && !row.name) row.name = name;
  }
  for (const [company, data] of Object.entries(stockDetail?.companies || {})) {
    for (const [code, item] of Object.entries(data?.items || {})) {
      const sku = normSku(code);
      if (!sku) continue;
      const row = entry(sku);
      addCompany(row, company);
      const name = String(item?.n || '').trim();
      if (name && !row.names[company]) row.names[company] = name;
      if (name && !row.name) row.name = name;
      const d = item?.d || {};
      const vd = num(d.vd), mdq = num(d.mdq), gen = num(d.gen);
      if (vd == null && mdq == null && gen == null) continue;
      const stock = row.stock || (row.stock = { total: 0, vd: null, mdq: null, gen: null, byCompany: {} });
      const part = { vd, mdq, gen, total: (vd || 0) + (mdq || 0) + (gen || 0) };
      stock.byCompany[company] = part;
      if (vd != null) stock.vd = (stock.vd || 0) + vd;
      if (mdq != null) stock.mdq = (stock.mdq || 0) + mdq;
      if (gen != null) stock.gen = (stock.gen || 0) + gen;
      stock.total += part.total;
    }
  }
  for (const sale of sales || []) {
    const sku = normSku(sale?.codigo);
    if (!sku) continue;
    const row = entry(sku);
    row.u30 = Number(sale.unidades_1m) || 0;
    row.u90 = Number(sale.unidades_3m) || 0;
    row.lastSale = sale.ultima_venta || '';
    if (!row.name && sale.nombre) row.name = String(sale.nombre).trim();
    for (const company of Array.isArray(sale.empresas) ? sale.empresas : []) addCompany(row, String(company || '').toUpperCase());
  }
  for (const [sku, row] of out) {
    if (isJunkCode(sku, row.name)) out.delete(sku);
    else row.companies.sort();
  }
  return out;
}

/** Lo que la ficha de Productos muestra de Contabilium (o null si el SKU no está). */
export function contabiliumInfo(cb) {
  if (!cb) return null;
  return { name: cb.name, names: cb.names, companies: cb.companies, stock: cb.stock, u30: cb.u30, u90: cb.u90, lastSale: cb.lastSale };
}

// Variantes de un código sacando una letra: dos códigos están a «una letra» si comparten alguna (cambio, falta o sobra).
const deletionKeys = (code) => [code, ...Array.from(code, (_, i) => code.slice(0, i) + code.slice(i + 1))];

/**
 * Índice para encontrar SKU «casi iguales»: misma clave floja (0.750 = 750, sin guiones ni puntos, looseSku de Conciliar)
 * o una sola letra de diferencia en códigos de 6+ caracteres (error de tipeo).
 */
export function nearIndex(skus = []) {
  const loose = new Map();
  const typo = new Map();
  for (const sku of skus) {
    const key = looseSku(sku);
    if (key) { if (!loose.has(key)) loose.set(key, []); loose.get(key).push(sku); }
    if (sku.length >= 6) for (const del of deletionKeys(sku)) { if (!typo.has(del)) typo.set(del, new Set()); typo.get(del).add(sku); }
  }
  return {
    find(sku) {
      const found = new Set(loose.get(looseSku(sku)) || []);
      if (sku.length >= 6) for (const del of deletionKeys(sku)) for (const other of typo.get(del) || []) {
        // Mismo largo = una letra cambiada; largo ±1 = una letra de más o de menos. Los números distintos (-1 / -2)
        // son otra presentación, no un error: no cuentan.
        if (Math.abs(other.length - sku.length) <= 1 && !differsOnlyInNumber(sku, other)) found.add(other);
      }
      found.delete(sku);
      return [...found];
    },
  };
}

// «RE-608-1» y «RE-608-2», «FV-300-1M2» y «FV-300-10M2» o «BL-10LST-4» y «BL-10LST-8» difieren solo en números: son otra
// presentación (tamaño, pack), no un error de tipeo. Se comparan con los números tapados.
const skeleton = (code) => code.replace(/\d+/g, '#');
function differsOnlyInNumber(a, b) {
  return a !== b && skeleton(a) === skeleton(b);
}

const STOP = new Set(['de', 'del', 'la', 'el', 'los', 'las', 'para', 'con', 'sin', 'por', 'en', 'y', 'x', 'un', 'una', 'kit', 'pack']);
export const nameWords = (text) => new Set(plain(text).replace(/[^a-z0-9ñ]+/g, ' ').split(' ').filter((word) => word.length >= 3 && !STOP.has(word) && !/^\d+$/.test(word)));

/** Parecido de dos nombres (0 a 1): palabras en común sobre las del nombre más corto. */
export function nameSimilarity(a, b) {
  const left = nameWords(a);
  const right = nameWords(b);
  if (!left.size || !right.size) return null;
  let shared = 0;
  for (const word of left) if (right.has(word) || [...right].some((other) => other.length >= 5 && word.length >= 5 && (other.startsWith(word.slice(0, 5)) || word.startsWith(other.slice(0, 5))))) shared += 1;
  return shared / Math.min(left.size, right.size);
}

export const COMPARE_FILTERS = [
  ['todos', 'Todos'],
  ['falta-cb', 'Falta en Contabilium'],
  ['solo-cb', 'Solo en Contabilium'],
  ['nombre', 'Nombre distinto'],
  ['casi', 'SKU casi igual'],
  ['ok', 'Todo coincide'],
];

const SIMILAR_MIN = 0.34;

/**
 * Comparativa por SKU. hubRows: filas de Productos (buildProductHub: cotizador, ML, Shopify); cb: contabiliumBySku().
 * Cada fila: { sku, name, in: {cotizador, ml, shopify, contabilium}, names, cb, flags: Set, near: [SKU], notes: [texto] }.
 * «Solo en Contabilium» = vende (3 meses) o tiene stock en Contabilium y no está en ML ni en Shopify.
 */
export function buildSkuComparison(hubRows = [], cb = new Map()) {
  const rows = [];
  const bySku = new Map();
  for (const row of hubRows) {
    const shopTitle = row.shopify?.[0]?.title || '';
    const mlTitle = row.ml?.[0]?.title || '';
    const item = {
      sku: row.sku,
      name: row.name || '',
      in: { cotizador: Boolean(row.inQuoter), ml: (row.ml || []).length > 0, shopify: (row.shopify || []).length > 0, contabilium: false },
      names: { cotizador: row.inQuoter ? row.name : '', ml: mlTitle, shopify: shopTitle, contabilium: '' },
      units30ml: row.units30 || 0,
      cb: null, flags: new Set(), near: [], notes: [],
    };
    rows.push(item);
    bySku.set(row.sku, item);
  }
  for (const [sku, info] of cb) {
    let item = bySku.get(sku);
    if (!item) {
      item = { sku, name: info.name || sku, in: { cotizador: false, ml: false, shopify: false, contabilium: false }, names: { cotizador: '', ml: '', shopify: '', contabilium: '' }, units30ml: 0, cb: null, flags: new Set(), near: [], notes: [] };
      rows.push(item);
      bySku.set(sku, item);
    }
    item.in.contabilium = true;
    item.cb = contabiliumInfo(info);
    item.names.contabilium = info.name || '';
  }
  const cbIndex = nearIndex([...cb.keys()]);
  const channelIndex = nearIndex(rows.filter((row) => row.in.ml || row.in.shopify || row.in.cotizador).map((row) => row.sku));
  for (const item of rows) {
    const channel = item.in.ml || item.in.shopify;
    if (channel && !item.in.contabilium) {
      item.flags.add('falta-cb');
      const near = cbIndex.find(item.sku);
      if (near.length) { item.flags.add('casi'); item.near = near; item.notes.push(`En Contabilium hay ${near.join(', ')}: ¿es el mismo con el SKU mal escrito?`); }
    }
    if (item.in.contabilium && !channel) {
      const sells = (item.cb?.u90 || 0) > 0;
      const stock = (item.cb?.stock?.total || 0) > 0;
      if (sells || stock) {
        item.flags.add('solo-cb');
        const near = channelIndex.find(item.sku).filter((sku) => !cb.has(sku));
        if (near.length && !item.flags.has('casi')) { item.flags.add('casi'); item.near = near; item.notes.push(`En los canales figura ${near.join(', ')}: ¿es el mismo con el SKU mal escrito?`); }
      }
    }
    if (item.in.contabilium) {
      // Nombre: Contabilium contra el cotizador (los dos son catálogos nuestros); si no está en el cotizador, contra Shopify.
      const other = item.names.cotizador || item.names.shopify;
      const score = other ? nameSimilarity(item.names.contabilium, other) : null;
      if (score != null && score < SIMILAR_MIN) { item.flags.add('nombre'); item.notes.push(`Contabilium lo llama «${item.names.contabilium}» y ${item.names.cotizador ? 'el cotizador' : 'Shopify'} «${other}».`); }
      const companyNames = Object.entries(item.cb?.names || {});
      for (let i = 1; i < companyNames.length; i += 1) {
        const sim = nameSimilarity(companyNames[0][1], companyNames[i][1]);
        if (sim != null && sim < SIMILAR_MIN) { item.flags.add('nombre'); item.notes.push(`Nombre distinto entre empresas: ${companyLabel(companyNames[0][0])} «${companyNames[0][1]}» y ${companyLabel(companyNames[i][0])} «${companyNames[i][1]}».`); break; }
      }
    }
    const present = Object.values(item.in).filter(Boolean).length;
    if (item.in.contabilium && channel && !item.flags.has('nombre')) item.flags.add('ok');
    item.present = present;
  }
  // Primero lo que hay que arreglar: falta en Contabilium (lo que más vende en ML arriba), después el resto.
  const weight = (item) => (item.flags.has('falta-cb') ? 3 : item.flags.has('casi') ? 2 : item.flags.has('solo-cb') || item.flags.has('nombre') ? 1 : 0);
  return rows
    .filter((item) => item.present > 0 && (item.in.ml || item.in.shopify || item.in.contabilium || item.in.cotizador))
    .sort((a, b) => weight(b) - weight(a) || (b.units30ml + (b.cb?.u30 || 0)) - (a.units30ml + (a.cb?.u30 || 0)) || a.sku.localeCompare(b.sku));
}

export function filterComparison(rows = [], { filter = 'todos', query = '' } = {}) {
  const text = plain(query).trim();
  return rows.filter((item) => {
    if (text && !plain(`${item.sku} ${item.name} ${Object.values(item.names).join(' ')} ${item.near.join(' ')}`).includes(text)) return false;
    return filter === 'todos' ? true : item.flags.has(filter);
  });
}

export function comparisonCounts(rows = []) {
  const out = Object.fromEntries(COMPARE_FILTERS.map(([key]) => [key, 0]));
  out.todos = rows.length;
  for (const item of rows) for (const flag of item.flags) if (flag in out) out[flag] += 1;
  return out;
}

const csvCell = (value) => { const text = value == null ? '' : String(value); return /[";\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text; };
const mark = (value) => (value ? 'SI' : 'NO');

/** CSV con punto y coma (lo abre Excel en castellano). */
export function comparisonCsv(rows = []) {
  const head = ['SKU', 'Nombre', 'Cotizador', 'Mercado Libre', 'Shopify', 'Contabilium', 'Nombre en Contabilium', 'Empresas', 'Stock Contabilium', 'Vendidas Contabilium 30 d', 'Vendidas Contabilium 90 d', 'Vendidas ML 30 d', 'Estado', 'SKU parecidos', 'Notas'];
  const label = Object.fromEntries(COMPARE_FILTERS);
  const lines = rows.map((item) => [
    item.sku, item.name, mark(item.in.cotizador), mark(item.in.ml), mark(item.in.shopify), mark(item.in.contabilium),
    item.names.contabilium, (item.cb?.companies || []).map(companyLabel).join(' / '),
    item.cb?.stock ? item.cb.stock.total : '', item.cb ? item.cb.u30 : '', item.cb ? item.cb.u90 : '', item.units30ml,
    [...item.flags].map((flag) => label[flag] || flag).join(' / '), item.near.join(' / '), item.notes.join(' '),
  ].map(csvCell).join(';'));
  return [head.join(';'), ...lines].join('\n');
}
