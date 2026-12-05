// Saldos por comercial (03/12, hoja de ruta: «cada uno ve SUS deudores»). Lógica pura.
// NO es otra cuenta de saldos: parte de lo que ya calculó clientBalances (src/client-balances.mjs: notas de crédito,
// pagos de más y compensación entre pesos y dólares) y solo reparte lo que quedó pendiente según el vendedor de cada
// comprobante (IDVendedor de Contabilium). Lo de Mercado Libre no cuenta (lo cobra Mercado Libre, no el comercial).
import { sellerUsers } from './gerencia-model.mjs';
import { toUsd } from './client-balances.mjs';
import { money } from './billing-view.mjs';
import { clientSellerKeys, sellerOf } from './aviso-deudas.mjs';

export const NO_SELLER = 'sin-vendedor';
/** Antigüedad de lo que debe (desde la fecha del comprobante). */
export const SELLER_AGING = [['d30', '0 a 30 días'], ['d60', '31 a 60 días'], ['d90', '61 a 90 días'], ['mas', 'Más de 90 días']];
export const agingKey = (days) => (days <= 30 ? 'd30' : days <= 60 ? 'd60' : days <= 90 ? 'd90' : 'mas');
const round2 = (n) => Math.round(n * 100) / 100;
const plain = (text) => String(text || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const digits = (text) => String(text || '').replace(/\D/g, '');

/** Números de vendedor de Contabilium que son de esta persona (mail cargado o mismo nombre). names/emails:
 *  crm_system_status 'contabilium-vendedores'. Misma regla que Gerencia → Ventas → Por vendedor (sellerUsers). */
export function sellerIdsFor(email = '', { names = {}, emails = {}, fullName = '' } = {}) {
  const me = String(email || '').trim().toLowerCase();
  if (!me) return new Set();
  const mapped = sellerUsers({ names, emails, users: [{ email: me, full_name: fullName }] });
  return new Set([...mapped.entries()].filter(([, user]) => user.email === me).map(([id]) => id));
}

/**
 * 5/12 (testeo de Felipe): de quién es cada comprobante pendiente, con la MISMA regla que el aviso quincenal
 * (src/aviso-deudas.mjs): el vendedor del comprobante si es comercial (vendedor con mail); si lo facturó quien no es
 * comercial (POLIOCHO 0003, Nahuel) o salió sin vendedor, el/los comercial(es) cargados en la ficha del cliente
 * (cliente_vendedores). Si nada da un comercial, queda el número del comprobante (o «sin comercial»).
 * Devuelve los clientes con `owners` (números de vendedor) y `via` ('comprobante' | 'ficha' | '') en cada comprobante.
 *  directory: sellerDirectory (gerencia-model) · assignments: Map cliente_key → [{ vendedor }] · cuits: Map «EMPRESA|id» → CUIT
 */
export function withOwners(clients = [], { directory = new Map(), assignments = new Map(), cuits = new Map() } = {}) {
  return clients.map((client) => {
    const cuit = cuits?.get?.(client.key) || '';
    const fichaIds = [];
    const emails = new Set();
    for (const key of clientSellerKeys(client, cuit)) {
      for (const row of assignments?.get?.(key) || []) {
        const id = String(row.vendedor || '');
        const owner = sellerOf(id, directory);
        if (owner && !emails.has(owner.email)) { emails.add(owner.email); fichaIds.push(id); }
      }
    }
    const items = (client.items || []).map((item) => {
      const own = item.vendedor ? sellerOf(item.vendedor, directory) : null;
      if (own) return { ...item, owners: [String(item.vendedor)], via: 'comprobante' };
      if (fichaIds.length) return { ...item, owners: fichaIds, via: 'ficha' };
      return { ...item, owners: [String(item.vendedor || NO_SELLER)], via: '' };
    });
    return { ...client, items };
  });
}
/** Números de vendedor de un comprobante (con withOwners) o, sin reparto, el del comprobante. */
export const ownersOf = (item = {}) => (Array.isArray(item.owners) && item.owners.length ? item.owners : [String(item.vendedor || NO_SELLER)]);

/** Nombre a mostrar de un número de vendedor. */
export const sellerName = (id, names = {}) => (id === NO_SELLER ? 'Sin comercial en Contabilium' : names?.[id] || `Vendedor ${id}`);

/** Lo pendiente de un cliente que corresponde a ciertos vendedores (sellers = Set de ids; null = todos).
 *  Devuelve null si no le queda nada de esos vendedores. */
export function clientShare(client, sellers = null) {
  const items = (client?.items || []).filter((item) => !item.credit && item.pendiente > 0 && !item.ml && (!sellers || ownersOf(item).some((id) => sellers.has(id))));
  if (!items.length) return null;
  const debe = { ARS: 0, USD: 0 };
  const aging = { d30: 0, d60: 0, d90: 0, mas: 0 };
  let usdEq = 0; let partial = false; let days = 0; let stale = 0;
  const bySeller = new Map();
  for (const item of items) {
    debe[item.currency] += item.pendiente;
    const usd = toUsd(item.pendiente, item.currency, item.tc);
    if (usd === null) partial = true; else { usdEq += usd; aging[agingKey(item.days)] += usd; }
    days = Math.max(days, item.days);
    if (item.stale) stale += 1;
    for (const seller of ownersOf(item)) if (!sellers || sellers.has(seller)) bySeller.set(seller, (bySeller.get(seller) || 0) + (usd || 0));
  }
  const all = (client.items || []).filter((item) => !item.credit && item.pendiente > 0 && !item.ml);
  const owner = [...bySeller.entries()].sort((a, b) => b[1] - a[1])[0][0];
  return {
    key: client.key, company: client.company, clienteId: client.clienteId, cliente: client.cliente,
    debe: { ARS: round2(debe.ARS), USD: round2(debe.USD) }, usdEq: round2(usdEq), usdEqPartial: partial,
    aging: Object.fromEntries(Object.entries(aging).map(([key, value]) => [key, round2(value)])),
    days, stale, count: items.length, items, owner, sellers: [...bySeller.keys()],
    // Lo que el cliente debe en total (si parte es de otro comercial, se avisa) y si tiene algo a favor.
    total: client.debe, shared: all.length > items.length, hasFavor: Boolean(client.hasFavor), favor: client.favor,
    // 4/12 (Felipe: «Por cobrar solo en dólares»): lo mismo llevado a dólares con el dólar de cada comprobante.
    totalUsd: round2(Number(client.debeUsd) || 0), favorUsd: favorInUsd(client),
  };
}

/** Clientes con deuda de esos vendedores, mayor saldo (en dólares) primero, con totales y antigüedad. */
/** Pendiente de un comprobante en dólares, con el dólar de ese comprobante (null si está en pesos sin tipo de cambio). */
export function itemUsd(item = {}) {
  const usd = toUsd(Number(item.pendiente) || 0, item.currency, item.tc);
  return usd === null ? null : round2(usd);
}

/** Lo que el cliente tiene a favor, en dólares (notas de crédito y pagos de más sin aplicar). */
export function favorInUsd(client = {}) {
  let total = 0;
  for (const item of client.items || []) if (item.credit && item.pendiente > 0) total += toUsd(item.pendiente, item.currency, item.tc) || 0;
  return round2(total);
}

export function sellerDebtors(clients = [], sellers = null) {
  const list = [];
  for (const client of clients) {
    const share = clientShare(client, sellers);
    if (share) list.push(share);
  }
  list.sort((a, b) => b.usdEq - a.usdEq);
  const totals = { debe: { ARS: 0, USD: 0 }, usdEq: 0, partial: false, aging: { d30: 0, d60: 0, d90: 0, mas: 0 }, agingCount: { d30: 0, d60: 0, d90: 0, mas: 0 }, clientes: list.length, stale: 0 };
  for (const row of list) {
    totals.debe.ARS += row.debe.ARS; totals.debe.USD += row.debe.USD; totals.usdEq += row.usdEq; totals.partial = totals.partial || row.usdEqPartial; totals.stale += row.stale;
    for (const key of Object.keys(totals.aging)) totals.aging[key] += row.aging[key];
    for (const key of Object.keys(totals.agingCount)) if (row.aging[key] > 0) totals.agingCount[key] += 1;
  }
  totals.debe.ARS = round2(totals.debe.ARS); totals.debe.USD = round2(totals.debe.USD); totals.usdEq = round2(totals.usdEq);
  for (const key of Object.keys(totals.aging)) totals.aging[key] = round2(totals.aging[key]);
  return { list, totals };
}

/** Para el filtro de los administradores: cada vendedor con deudores, con cuántos clientes y cuánto (en dólares). */
export function sellerSummary(clients = [], names = {}) {
  const map = new Map();
  for (const client of clients) {
    for (const item of client.items || []) {
      if (item.credit || !(item.pendiente > 0) || item.ml) continue;
      for (const id of ownersOf(item)) {
        const entry = map.get(id) || { id, name: sellerName(id, names), usdEq: 0, clients: new Set() };
        entry.usdEq += toUsd(item.pendiente, item.currency, item.tc) || 0;
        entry.clients.add(client.key);
        map.set(id, entry);
      }
    }
  }
  return [...map.values()].map((entry) => ({ id: entry.id, name: entry.name, usdEq: round2(entry.usdEq), clientes: entry.clients.size }))
    .sort((a, b) => (a.id === NO_SELLER) - (b.id === NO_SELLER) || b.usdEq - a.usdEq);
}

/** Busca la ficha del cliente en la cartera: por ficha de Contabilium (EMPRESA:id), CUIT o nombre igual. */
export function fichaFinder(appClients = []) {
  const byFicha = new Map(); const byCuit = new Map(); const byName = new Map();
  for (const client of appClients) {
    if (!client?.id) continue;
    for (const ficha of client.contabilium?.fichas || []) if (!byFicha.has(ficha)) byFicha.set(ficha, client.id);
    const cuit = digits(client.cuit);
    if (cuit.length === 11 && !byCuit.has(cuit)) byCuit.set(cuit, client.id);
    for (const name of [client.company, client.legalName]) { const key = plain(name); if (key && !byName.has(key)) byName.set(key, client.id); }
  }
  return (row, cuit = '') => byFicha.get(`${row.company}:${row.clienteId}`) || byCuit.get(digits(cuit)) || byName.get(plain(row.cliente)) || '';
}

const shortDate = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '');
const MAX_LINES = 8;

/** Recordatorio de pago amable para copiar en WhatsApp (la app no envía nada). */
export function paymentReminder(row, { contact = '', sender = '' } = {}) {
  const greeting = contact ? `Hola ${String(contact).trim().split(/\s+/)[0]}, ¿cómo estás?` : '¡Hola! ¿Cómo estás?';
  const items = [...(row.items || [])].sort((a, b) => a.fecha.localeCompare(b.fecha));
  const lines = items.slice(0, MAX_LINES).map((item) => `• ${item.tipo} ${item.numero}${item.fecha ? ` del ${shortDate(item.fecha)}` : ''}: ${money(item.pendiente, item.currency)}`);
  if (items.length > MAX_LINES) lines.push(`• y ${items.length - MAX_LINES} comprobantes más`);
  const total = [row.debe.USD ? money(row.debe.USD, 'USD') : '', row.debe.ARS ? money(row.debe.ARS, 'ARS') : ''].filter(Boolean).join(' y ');
  return [
    greeting,
    `Te escribo${sender ? `, soy ${sender},` : ''} de Grupo Poliplast para recordarte ${items.length === 1 ? 'un comprobante que figura pendiente' : 'unos comprobantes que figuran pendientes'} en nuestra cuenta:`,
    ...lines,
    `Total pendiente: ${total}.`,
    'Si ya lo abonaste, avisame y lo verifico, así no te volvemos a escribir. Cualquier cosa que necesites, quedo a disposición. ¡Gracias!',
  ].join('\n');
}
