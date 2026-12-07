// 7/12 (Felipe: «en Clientes falta identificado el vendedor, para filtrar si son míos, de Brenda o de quien sea, así
// cada uno le va poniendo los mails y teléfonos»). Vendedor de cada empresa de la cartera:
//  1) el que se le asignó a mano en la ficha (cliente_vendedores, el mismo de Gerencia);
//  2) si no, quien le facturó más veces en Contabilium en los últimos 24 meses (FC y COT).
// No cuentan quienes facturan pero no venden (Nicolás 18003 por POLIOCHO, Nahuel 27102: NO_COMERCIALES) ni el 0.
import { NO_COMERCIALES } from './commissions.mjs';

const digits = (value) => String(value ?? '').replace(/\D/g, '');
export const SIN_VENDEDOR = 'sin';

/** Cuenta, por ficha «EMPRESA:id», cuántas ventas hizo cada vendedor. */
export function salesBySeller(rows = []) {
  const byFicha = new Map();
  for (const row of rows) {
    const seller = String(row.vendedor ?? '').trim();
    if (!seller || seller === '0' || NO_COMERCIALES.has(seller)) continue;
    const key = `${row.company}:${row.cliente_id}`;
    const counts = byFicha.get(key) || new Map();
    counts.set(seller, (counts.get(seller) || 0) + 1);
    byFicha.set(key, counts);
  }
  return byFicha;
}

/** clientId → [ids de vendedor] (vacío = sin vendedor). manual: Map cliente_key → [ids]. */
export function sellerIndex(clients = [], { manual = new Map(), sales = new Map() } = {}) {
  const index = new Map();
  for (const client of clients) {
    const tax = digits(client.cuit);
    const fichas = client.contabilium?.fichas || [];
    const manualKeys = [tax.length === 11 ? `cuit:${tax}` : '', ...fichas.map((ficha) => `ficha:${String(ficha).toUpperCase()}`)].filter(Boolean);
    const fromManual = [...new Set(manualKeys.flatMap((key) => manual.get(key) || []))];
    if (fromManual.length) { index.set(client.id, fromManual); continue; }
    const totals = new Map();
    for (const ficha of fichas) for (const [seller, count] of sales.get(ficha) || []) totals.set(seller, (totals.get(seller) || 0) + count);
    const best = [...totals.entries()].sort((a, b) => b[1] - a[1])[0];
    index.set(client.id, best ? [best[0]] : []);
  }
  return index;
}

/** Opciones del filtro: los vendedores que aparecen, con cuántas empresas tiene cada uno. */
export function sellerFilterOptions(index = new Map(), names = {}) {
  const counts = new Map();
  let none = 0;
  for (const ids of index.values()) {
    if (!ids.length) none += 1;
    for (const id of ids) counts.set(id, (counts.get(id) || 0) + 1);
  }
  const options = [...counts.entries()]
    .map(([id, count]) => ({ id, label: names[id] || `Vendedor ${id}`, count }))
    .sort((a, b) => a.label.localeCompare(b.label, 'es'));
  return { options, none };
}

export function matchesSeller(ids = [], filter = '') {
  if (!filter) return true;
  if (filter === SIN_VENDEDOR) return !ids.length;
  return ids.includes(filter);
}
