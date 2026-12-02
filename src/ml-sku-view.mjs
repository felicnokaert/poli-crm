// Mercado Libre → SKU (02/12, Felipe: «unificar en UNA sola sección lo que está repartido»). Junta en una lista:
//  - sin SKU (con sugerencia sacada de otra publicación parecida, ver ml-sku-cleanup.mjs),
//  - mismo producto con SKU distinto (RE-608-0.750 y RE-608-750),
//  - SKU de ML que no está en el catálogo del cotizador,
//  - SKU repetido en la MISMA cuenta (el mismo SKU en varias cuentas es normal: cada cuenta publica lo suyo).
// Puro: no lee la base. Solo propone; los SKU se corrigen a mano en Mercado Libre.
import { normSku } from './ml-catalog-link.mjs';
import { skuCleanup } from './ml-sku-cleanup.mjs';

export const SKU_PROBLEMS = [
  ['sin-sku', 'Sin SKU', 'Cargar el SKU en Mercado Libre'],
  ['distinto', 'Mismo producto, SKU distinto', 'Unificar al SKU correcto'],
  ['sin-producto', 'SKU sin producto en el catálogo', 'Revisar el SKU o cargar el producto en el cotizador'],
  ['repetido', 'SKU repetido en la misma cuenta', 'Dejar una publicación o cambiar el SKU'],
];
export const problemLabel = (key) => SKU_PROBLEMS.find(([id]) => id === key)?.[1] || key;
const todo = (key) => SKU_PROBLEMS.find(([id]) => id === key)?.[2] || '';

const sold = (item) => Number(item?.sold_quantity) || 0;
// Todos los SKU de una publicación: el suyo o los de sus variaciones (cuando cada color/talle tiene el propio).
export function skusOf(item = {}) {
  const own = normSku(item.sku);
  if (own) return [own];
  const list = Array.isArray(item.variation_skus) ? item.variation_skus : [];
  return [...new Set(list.map((entry) => normSku(entry?.sku)).filter(Boolean))];
}

export function skuProblems({ items = [], catalogSkus = [], nickname = {} } = {}) {
  const active = items.filter((item) => item && item.status === 'active');
  const catalog = new Set(catalogSkus.map(normSku).filter(Boolean));
  const name = (item) => nickname[item.seller_id] || String(item.seller_id || '');
  const rows = [];
  const cleanup = skuCleanup(active.map((item) => ({ ...item, sku: skusOf(item)[0] || '' })));
  const byId = new Map(active.map((item) => [String(item.id), item]));

  // 1) Sin SKU (ni en la publicación ni en las variaciones).
  for (const row of cleanup.suggestions) {
    const item = byId.get(String(row.id));
    if (!item || skusOf(item).length) continue;
    rows.push({ key: `sin-sku|${item.id}`, problem: 'sin-sku', sku: '', suggested: row.suggestedSku, items: [item], account: name(item), sold: sold(item), todo: row.suggestedSku ? `Cargar ${row.suggestedSku}` : todo('sin-sku') });
  }
  // 2) Mismo producto, SKU distinto.
  for (const row of cleanup.similar) {
    const item = byId.get(String(row.otherId));
    if (!item) continue;
    rows.push({ key: `distinto|${row.otherSku}|${row.keepSku}`, problem: 'distinto', sku: row.otherSku, suggested: row.keepSku, items: [item], account: name(item), sold: row.otherSold + row.keepSold, todo: `Cambiar ${row.otherSku} por ${row.keepSku}` });
  }
  // 3 y 4) Por SKU: fuera del catálogo y repetidos en la misma cuenta.
  const bySku = new Map();
  for (const item of active) for (const sku of skusOf(item)) {
    if (!bySku.has(sku)) bySku.set(sku, []);
    bySku.get(sku).push(item);
  }
  for (const [sku, list] of bySku) {
    list.sort((a, b) => sold(b) - sold(a));
    const total = list.reduce((sum, item) => sum + sold(item), 0);
    if (catalog.size && !catalog.has(sku)) rows.push({ key: `sin-producto|${sku}`, problem: 'sin-producto', sku, suggested: '', items: list, account: [...new Set(list.map(name))].join(', '), sold: total, todo: todo('sin-producto') });
    const perAccount = new Map();
    for (const item of list) {
      const id = String(item.seller_id || '');
      if (!perAccount.has(id)) perAccount.set(id, []);
      perAccount.get(id).push(item);
    }
    for (const [, same] of perAccount) {
      if (same.length < 2) continue;
      rows.push({ key: `repetido|${sku}|${same[0].seller_id}`, problem: 'repetido', sku, suggested: '', items: same, account: name(same[0]), sold: same.reduce((sum, item) => sum + sold(item), 0), todo: `${same.length} publicaciones con el mismo SKU` });
    }
  }
  rows.sort((a, b) => b.sold - a.sold);
  const counts = Object.fromEntries(SKU_PROBLEMS.map(([key]) => [key, rows.filter((row) => row.problem === key).length]));
  return { rows, counts, active: active.length };
}

export function filterSkuProblems(rows = [], { problem = '', query = '', seller = '' } = {}) {
  const needle = String(query || '').trim().toLowerCase();
  return rows.filter((row) => (!problem || row.problem === problem)
    && (!seller || row.items.some((item) => String(item.seller_id) === String(seller)))
    && (!needle || `${row.sku} ${row.suggested} ${row.items.map((item) => `${item.id} ${item.title}`).join(' ')}`.toLowerCase().includes(needle)));
}

const cell = (value) => `"${String(value ?? '').replace(/"/g, '""')}"`;
// Hoja para corregir en Mercado Libre (una fila por publicación).
export function skuProblemsCsv(rows = []) {
  const head = ['Problema', 'Cuenta', 'Publicación', 'MLA', 'SKU actual', 'SKU sugerido', 'Qué hacer', 'Vendidas', 'Link'];
  const lines = [];
  for (const row of rows) for (const item of row.items) {
    lines.push([problemLabel(row.problem), row.account, item.title, item.id, row.sku, row.suggested, row.todo, sold(item), item.permalink || ''].map(cell).join(','));
  }
  return `﻿${[head.map(cell).join(','), ...lines].join('\n')}`;
}
