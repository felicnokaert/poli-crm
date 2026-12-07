// Ventas → Mis ventas (5/12, testeo de Felipe: «a los comerciales Ventas les sale vacío»). Lógica pura (sin red).
// Son las ventas REALES de Contabilium del comercial, con la MISMA cuenta que Gerencia → Ventas → Por vendedor
// (src/gerencia-vendedores.mjs): dólares sin IVA, cada factura en pesos al dólar de esa factura, sin impuesto interno,
// envíos ni intereses, y lo facturado por quien no es vendedor (POLIOCHO 0003) repartido por la ficha del cliente
// (cliente_vendedores). Las ventas cargadas a mano siguen en su pestaña: no se tocan.
import { addCompanyUnidad, attributeRows, complianceLines, isGerenciaExcluded, sellerGoals } from './gerencia-vendedores.mjs';
import { defaultPick, pctChange, periodOptions, resolvePeriod } from './gerencia-model.mjs';
import { sellerIdsFor } from './seller-balances.mjs';

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

/**
 * Comerciales para elegir (solo administradores, Gerencia y Jefe de ventas): un renglón por persona (mail o
 * «cb:<IDVendedor>» si no tiene cuenta), con sus números de Contabilium. directory = sellerDirectory (gerencia-model).
 */
export function sellerOptions(directory = new Map()) {
  const map = new Map();
  for (const entry of directory.values()) {
    if (!entry || entry.isSeller === false) continue;
    const key = entry.key || `cb:${entry.id}`;
    const option = map.get(key) || { key, name: entry.name || key, ids: new Set() };
    option.ids.add(String(entry.id));
    map.set(key, option);
  }
  return [...map.values()].sort((a, b) => a.name.localeCompare(b.name, 'es'));
}

/** Números de vendedor de la persona que entró (mail cargado en Datos → Contabilium → Vendedores, o mismo nombre). */
export function myIds(email = '', { names = {}, emails = {}, fullName = '' } = {}) {
  return sellerIdsFor(email, { names, emails, fullName });
}

/**
 * Las ventas de unos números de vendedor. rows: filas de gerencia_ventas_clientes (o su respaldo). directory: para saber
 * quién es vendedor; assignments: assignmentsMap(cliente_vendedores). Devuelve los totales en la forma que entiende
 * complianceLines (usd, byCompany, byUnidad, byFamilia) y la lista de clientes, mayor venta primero.
 */
export function salesOf(rows = [], { ids = new Set(), directory = new Map(), assignments = new Map() } = {}) {
  const isSeller = (id) => directory.get?.(String(id))?.isSeller === true;
  const attributed = attributeRows(rows, { isSeller, assignments });
  const out = { usd: 0, byCompany: {}, byUnidad: {}, byFamilia: {}, byCompanyUnidad: {}, comprobantes: 0, atribuido: 0, clients: [] };
  const clients = new Map();
  for (const row of attributed) {
    if (!ids.has(String(row.vendedor))) continue;
    const usd = Number(row.usd) || 0;
    out.usd += usd;
    out.byCompany[row.company] = (out.byCompany[row.company] || 0) + usd;
    const unidad = row.unidad || 'Sin clasificar'; const familia = row.familia || 'Sin clasificar';
    out.byUnidad[unidad] = (out.byUnidad[unidad] || 0) + usd;
    out.byFamilia[familia] = (out.byFamilia[familia] || 0) + usd;
    addCompanyUnidad(out.byCompanyUnidad, row.company, unidad, usd);
    if (row.atribuido) out.atribuido += usd;
    const key = row.cliente_key || `${row.company}|${row.cliente}`;
    const client = clients.get(key) || { key, cliente: row.cliente || 'Sin nombre', usd: 0, perCompany: new Map(), atribuido: false };
    client.usd += usd;
    client.perCompany.set(row.company, Math.max(client.perCompany.get(row.company) || 0, Number(row.comprobantes) || 0));
    if (row.atribuido) client.atribuido = true;
    if (!client.cliente || client.cliente === 'Sin nombre') client.cliente = row.cliente || client.cliente;
    clients.set(key, client);
  }
  // Un comprobante con varios renglones aparece en varias filas (una por unidad/familia): para contar comprobantes
  // se toma el mayor de cada cliente y empresa, que es lo que trae la fila más completa. Es un número orientativo.
  const countOf = (client) => [...client.perCompany.values()].reduce((sum, n) => sum + n, 0);
  out.comprobantes = [...clients.values()].reduce((sum, client) => sum + countOf(client), 0);
  const roundMap = (map) => Object.fromEntries(Object.entries(map).map(([k, v]) => [k, round2(v)]));
  out.usd = round2(out.usd); out.atribuido = round2(out.atribuido);
  out.byCompany = roundMap(out.byCompany); out.byUnidad = roundMap(out.byUnidad); out.byFamilia = roundMap(out.byFamilia);
  out.byCompanyUnidad = Object.fromEntries(Object.entries(out.byCompanyUnidad).map(([company, map]) => [company, roundMap(map)]));
  out.clients = [...clients.values()].map(({ perCompany, ...client }) => ({ ...client, usd: round2(client.usd), comprobantes: countOf({ perCompany }), companies: [...perCompany.keys()] }))
    .filter((client) => Math.abs(client.usd) >= 0.5)
    .sort((a, b) => b.usd - a.usd);
  return out;
}

/** Cumplimiento del objetivo del período (los meses se suman). sellerKey = mail o «cb:<id>». */
export function goalLines(summary, meses = {}, sellerKey = '', period = {}) {
  if (!sellerKey || !period?.from) return [];
  return complianceLines(summary, sellerGoals(meses, sellerKey, period.from, period.to));
}

// ── 6/12 (Felipe): tablero más claro — cambio contra el período anterior, últimos meses, por cliente y por producto ──

/** Período elegido y el anterior del mismo tipo (mes → mes anterior; trimestre → trimestre anterior; año → año anterior).
 *  Si el elegido es el que corre (termina hoy), el anterior se recorta a los mismos días, para comparar parejo. */
export function periodPair(type = 'mes', index = 0, today) {
  const current = resolvePeriod(defaultPick(type, today, index), today);
  const full = resolvePeriod(defaultPick(type, today, index + 1), today);
  if (!current || !full) return { current, previous: null };
  let previous = full;
  if (current.to === today) {
    const days = Math.round((Date.parse(current.to) - Date.parse(current.from)) / 86400000);
    const cut = new Date(Date.parse(full.from) + days * 86400000).toISOString().slice(0, 10);
    if (cut < full.to) previous = { ...full, to: cut, partial: true };
  }
  return { current, previous };
}

/** Los últimos n meses (el más viejo primero) que terminan en el mes de `today`: [{ key, label, from, to }]. */
export function lastMonths(today, n = 6) {
  return periodOptions('mes', today).slice(0, n).reverse().map((option) => ({ key: option.value, label: option.label, from: option.from, to: option.to }));
}

/** Cambio de un número contra el anterior: { pct, diff, dir: 'up' | 'down' | 'same' | 'new' | null }. */
export function delta(current = 0, previous = 0) {
  const a = Number(current) || 0; const b = Number(previous) || 0;
  const diff = round2(a - b);
  if (!b && !a) return { pct: null, diff: 0, dir: null };
  if (!b) return { pct: null, diff, dir: 'new' };
  const pct = pctChange(a, b);
  return { pct, diff, dir: pct > 0 ? 'up' : pct < 0 ? 'down' : 'same' };
}

/** Ticket promedio: lo vendido ÷ comprobantes (0 si no hubo). */
export const ticketOf = (summary) => (summary?.comprobantes ? round2((Number(summary.usd) || 0) / summary.comprobantes) : 0);

/** Mapa { nombre: USD } → filas [{ label, usd, pct }] de mayor a menor (pct = parte del total positivo). */
export function shareRows(map = {}) {
  const entries = Object.entries(map || {}).filter(([, usd]) => Math.abs(Number(usd) || 0) >= 0.5);
  const total = entries.reduce((sum, [, usd]) => sum + Math.max(0, Number(usd) || 0), 0);
  return entries.map(([label, usd]) => ({ label, usd: round2(usd), pct: total > 0 ? Math.round((Math.max(0, usd) / total) * 1000) / 10 : 0 }))
    .sort((a, b) => b.usd - a.usd);
}

/** Clientes del período con lo que compraron en el anterior. Suma también los que compraron antes y ahora no
 *  (usd 0, «dejó de comprar»). Ordenados por lo vendido ahora. */
export function compareClients(current = [], previous = []) {
  const before = new Map((previous || []).map((client) => [client.key, client]));
  const rows = (current || []).map((client) => {
    const prev = before.get(client.key);
    return { ...client, prevUsd: round2(prev?.usd || 0), isNew: !prev, gone: false };
  });
  const seen = new Set(rows.map((row) => row.key));
  for (const prev of previous || []) {
    if (seen.has(prev.key)) continue;
    rows.push({ key: prev.key, cliente: prev.cliente, usd: 0, comprobantes: 0, prevUsd: round2(prev.usd), isNew: false, gone: true, companies: prev.companies || [] });
  }
  return rows.sort((a, b) => b.usd - a.usd || b.prevUsd - a.prevUsd);
}

/** Renglones de Contabilium (contabilium_items) → productos [{ codigo, nombre, usd, cantidad }] de mayor a menor.
 *  Misma regla que Gerencia: sin Mercado Libre, sin impuesto interno, ajustes, envíos ni intereses; NC restan; ND no suman. */
export function productsOf(items = [], { marked = null } = {}) {
  const map = new Map();
  for (const line of items || []) {
    if (line.canal === 'ml' || /^ND/i.test(String(line.tipo || '')) || isGerenciaExcluded(line, marked)) continue;
    const sign = Number(line.signo) || 1;
    const key = String(line.codigo || '').trim().toUpperCase() || `nombre:${String(line.nombre || '').trim().toLowerCase()}`;
    const row = map.get(key) || { key, codigo: String(line.codigo || '').trim(), nombre: String(line.nombre || '').trim() || 'Sin nombre', usd: 0, cantidad: 0 };
    row.usd += sign * (Number(line.neto_usd) || 0);
    row.cantidad += sign * (Number(line.cantidad) || 0);
    map.set(key, row);
  }
  return [...map.values()].map((row) => ({ ...row, usd: round2(row.usd), cantidad: round2(row.cantidad) }))
    .filter((row) => Math.abs(row.usd) >= 0.5)
    .sort((a, b) => b.usd - a.usd);
}

/** Alto de cada barra del gráfico de meses (0 a 100, el mayor = 100; negativos en 0). */
export function barHeights(values = []) {
  const max = Math.max(0, ...values.map((value) => Number(value) || 0));
  return values.map((value) => (max > 0 ? Math.max(0, Math.round(((Number(value) || 0) / max) * 100)) : 0));
}
