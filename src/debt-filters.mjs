// Gerencia → Saldos → «Nos deben» con filtros (7/12, Felipe: «filtrar por razón social, unidad y vendedor, combinados,
// con el total de lo filtrado»). Lógica pura. NO es otra cuenta de saldos: parte de clientBalances (src/client-balances.mjs)
// y del reparto por comercial de Ventas → Deudores (src/seller-balances.mjs withOwners), y solo filtra lo pendiente.
//  - Razón social: la empresa que facturó.
//  - Vendedor: el comercial del comprobante o, si lo facturó quien no es comercial, el de la ficha del cliente.
//  - Unidad: la marca del catálogo de los productos del comprobante (Grupo Poliplast, Resinplast, PURMAC, Penosil…).
//    Si una factura tiene productos de varias unidades, a cada unidad le toca su parte (según el neto de sus renglones).
//    Sin renglones o sin catálogo queda «Sin clasificar».
import { toUsd, BALANCE_BUCKETS } from './client-balances.mjs';
import { ownersOf, NO_SELLER } from './seller-balances.mjs';
import { isGerenciaExcluded } from './gerencia-vendedores.mjs';

export const SIN_UNIDAD = 'Sin clasificar';
const MIN = 0.005;
const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const code = (value = '') => String(value).trim().toUpperCase().replace(/\s+/g, '');
const bucketOf = (days) => (days <= 30 ? 'b30' : days <= 60 ? 'b60' : 'mas');

/** Clave de un comprobante para cruzar con sus renglones. */
export const compKey = (company, id) => `${String(company || '').toUpperCase()}|${String(id ?? '')}`;

/**
 * Renglones (contabilium_items: company, comprobante_id, codigo, nombre, neto, neto_usd) → Map compKey → { unidad: parte }
 * (las partes suman 1). unitOf(codigo) → unidad del catálogo o ''. Lo que no es producto (impuesto interno, envíos…)
 * no reparte.
 */
export function unitShares(lines = [], unitOf = () => '') {
  const acc = new Map();
  for (const line of lines) {
    if (!line || isGerenciaExcluded(line)) continue;
    const amount = Math.abs(Number(line.neto_usd ?? line.neto) || 0);
    if (!(amount > 0)) continue;
    const key = compKey(line.company, line.comprobante_id);
    const unidad = unitOf(code(line.codigo)) || SIN_UNIDAD;
    if (!acc.has(key)) acc.set(key, new Map());
    const map = acc.get(key);
    map.set(unidad, (map.get(unidad) || 0) + amount);
  }
  const out = new Map();
  for (const [key, map] of acc) {
    const total = [...map.values()].reduce((sum, n) => sum + n, 0);
    out.set(key, Object.fromEntries([...map.entries()].map(([unidad, n]) => [unidad, total > 0 ? n / total : 0])));
  }
  return out;
}

const sharesOf = (client, item, shares) => shares?.get?.(compKey(client.company, item.id)) || { [SIN_UNIDAD]: 1 };

/**
 * clients: clientBalances(...).clients, ya con owners (withOwners). filters: { company, unidad, seller } ('' = todos).
 * shares: unitShares(...). Devuelve { list, totals: { usd, clientes, comprobantes, b30, b60, mas, partial },
 * options: { companies, unidades, sellers } } con los clientes que deben algo de lo filtrado, de mayor a menor.
 * Cada cliente de la lista mantiene la forma que usa BalanceList (debeUsd, count, days, items…).
 */
export function filterDebtors(clients = [], { company = '', unidad = '', seller = '' } = {}, shares = null) {
  const options = { companies: new Set(), unidades: new Set(), sellers: new Set() };
  const totals = { usd: 0, clientes: 0, comprobantes: 0, b30: 0, b60: 0, mas: 0, partial: false };
  const list = [];
  for (const client of clients) {
    const pending = (client.items || []).filter((item) => !item.credit && item.pendiente > MIN);
    if (!pending.length) continue;
    const kept = [];
    let usd = 0; let days = 0; let partial = false; let stale = 0;
    const debe = { ARS: 0, USD: 0 };
    for (const item of pending) {
      const owners = ownersOf(item);
      const parts = sharesOf(client, item, shares);
      options.companies.add(client.company);
      for (const id of owners) options.sellers.add(id);
      for (const name of Object.keys(parts)) options.unidades.add(name);
      if (company && client.company !== company) continue;
      if (seller && !owners.includes(seller)) continue;
      const part = unidad ? Number(parts[unidad]) || 0 : 1;
      if (!(part > 0)) continue;
      // Un comprobante de dos comerciales (ficha 50/50) cuenta entero para cada uno al filtrar por vendedor: es la deuda
      // que cada uno tiene que seguir (igual que Ventas → Deudores). Sin filtro de vendedor, una sola vez.
      const value = toUsd(item.pendiente * part, item.currency, item.tc);
      debe[item.currency] += item.pendiente * part;
      if (value === null) { partial = true; totals.partial = true; } else { usd += value; totals[bucketOf(item.days)] += value; }
      days = Math.max(days, item.days);
      if (item.stale) stale += 1;
      kept.push(item);
    }
    if (!kept.length) continue;
    totals.usd += usd; totals.clientes += 1; totals.comprobantes += kept.length;
    const settled = (client.items || []).filter((item) => !(item.pendiente > MIN) || item.credit);
    list.push({ ...client, items: [...kept, ...settled], debeUsd: round2(usd), usdEq: round2(usd), usdEqPartial: partial, count: kept.length, days, stale, debe: { ARS: round2(debe.ARS), USD: round2(debe.USD) }, filtered: Boolean(company || unidad || seller) });
  }
  for (const key of ['usd', 'b30', 'b60', 'mas']) totals[key] = round2(totals[key]);
  list.sort((a, b) => b.debeUsd - a.debeUsd);
  const sortText = (a, b) => String(a).localeCompare(String(b), 'es');
  return {
    list, totals,
    options: {
      companies: [...options.companies].sort(sortText),
      unidades: [...options.unidades].sort((a, b) => (a === SIN_UNIDAD) - (b === SIN_UNIDAD) || sortText(a, b)),
      sellers: [...options.sellers].sort((a, b) => (a === NO_SELLER) - (b === NO_SELLER) || sortText(a, b)),
    },
  };
}

export const DEBT_BUCKETS = BALANCE_BUCKETS;
