// Gerencia → Ventas → Por vendedor (04/12, Felipe: «ponete en el lugar de un gerente: la respuesta clara y acotada»).
// Lógica pura (sin red). Todo en DÓLARES y NETO:
//  - Cada renglón ya viene en dólares con el tipo de cambio de SU comprobante (contabilium_items.neto_usd = pesos ÷ tc).
//  - Un comprobante sin renglones se pasa con SU tipo de cambio: neto ÷ tc (neto = sin IVA).
//  - Nunca suman: impuesto interno ni ajustes (src/non-product.mjs) ni envíos, fletes, intereses, recargos ni
//    percepciones (la misma regla que la base de comisiones, src/commissions.mjs isNotSaleLine). Las notas de débito
//    (ND) no suman: no traen renglones y son intereses o diferencias.
//  - Por razón social (Poliocho, Poliplast, Foam Factory, COMARG) y por unidad / familia del catálogo.
// POLIOCHO (punto de venta 0003) lo factura una persona que no es vendedora (Francisco, IDVendedor 18003) o sale sin
// vendedor: esas ventas se reparten entre el/los vendedor/es del cliente según el % de la ficha (tabla
// cliente_vendedores). Sin la tabla o sin vendedor cargado en la ficha, quedan en «Otros» como hasta ahora.
// 11/12: si a una venta 0003 se le asignó el vendedor real (Ventas → Ventas 0003, tabla comprobante_vendedor), la base ya
// la trae con ese vendedor (contabilium_comprobantes.vendedor) y NO entra en este reparto: manda la asignación por venta.
import { isNotSale } from './non-product.mjs';
import { isNotSaleLine } from './commissions.mjs';
import { isDraftComprobante } from './contabilium-draft.mjs';
import { kindOf } from './billing-view.mjs';
import { toUsd } from './client-balances.mjs';

export const RAZONES = [['POLIOCHO', 'Poliocho'], ['POLIPLAST', 'Poliplast'], ['FOAMFACTORY', 'Foam Factory'], ['COMARG', 'COMARG']];
export const RAZON_LABEL = Object.fromEntries(RAZONES);
// 7/12 (Felipe: «un árbol: razón social → sus unidades»): el objetivo por unidad se carga DENTRO de cada razón social
// («vendedor|ru:poliplast.purmac»). Los objetivos viejos «vendedor|un:…» (unidad sin razón social) se siguen midiendo.
export const GOAL_DIMS = [['total', 'Total del vendedor'], ['rs', 'Razón social'], ['ru', 'Unidad (dentro de cada razón social)'], ['fa', 'Familia']];
export const SIN_CLASIFICAR = 'Sin clasificar';
const USD_MONEDAS = new Set(['12756', '14654', '57213']);
const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

/** ¿El renglón NO suma en las ventas netas de Gerencia? */
export const isGerenciaExcluded = (line = {}, marked = null) => isNotSale(line, marked) || isNotSaleLine(line);

/** Neto en dólares de un comprobante SIN renglones, con su propio tipo de cambio. null si está en pesos sin tc.
 *  Las notas de débito no suman (intereses o diferencias): devuelve 0. Las notas de crédito restan. */
export function compNetUsd(comp = {}) {
  const kind = kindOf(comp.tipo);
  if (kind === 'otros' || /^ND/i.test(String(comp.tipo || ''))) return 0;
  const neto = Math.abs(Number(comp.neto ?? comp.total) || 0);
  const usd = toUsd(neto, USD_MONEDAS.has(String(comp.moneda ?? '')) || String(comp.moneda).toUpperCase() === 'USD' ? 'USD' : 'ARS', comp.tc);
  if (usd === null) return null;
  return round2((kind === 'creditos' ? -1 : 1) * usd);
}

const digits = (value) => String(value || '').replace(/\D/g, '');
/** Clave del cliente (la misma que arma la base): 'cuit:<11>' o 'ficha:<EMPRESA>:<id>'. */
export function clientKeyOf({ company = '', clienteId = '', cuit = '' } = {}) {
  const tax = digits(cuit);
  if (tax.length === 11) return `cuit:${tax}`;
  return `ficha:${String(company).toUpperCase()}:${String(clienteId || '0').replace(/[^0-9A-Za-z-]/g, '') || '0'}`;
}
/** Claves de un cliente de la cartera (ficha de la app): su CUIT o, sin CUIT, cada ficha de Contabilium que tenga. */
export function clientKeysOfAppClient(client = {}) {
  const tax = digits(client.cuit);
  if (tax.length === 11) return [`cuit:${tax}`];
  return [...new Set((client.contabilium?.fichas || []).map((ficha) => { const [company, id] = String(ficha).split(':'); return company && id ? clientKeyOf({ company, clienteId: id }) : ''; }).filter(Boolean))];
}

const sellerOf = (comp = {}) => { const id = String(comp.vendedor ?? comp.raw?.IDVendedor ?? '').trim(); return id && id !== '0' ? id : 'sin-vendedor'; };
const ML_ORIGIN = /mercado\s*(libre|pago)/i;

/** Respaldo sin la función de la base: comprobantes + renglones → las mismas filas que gerencia_ventas_clientes
 *  ({ company, vendedor, cliente_key, cliente, unidad, familia, comprobantes, usd }). Sin Mercado Libre.
 *  familyOf(codigo) → { unidad, familia } (opcional). cuitOf(company, clienteId) → CUIT (opcional). */
export function clientRowsFromSales({ comprobantes = [], items = [] } = {}, { marked = null, familyOf = null, cuitOf = null } = {}) {
  const linesOf = new Map();
  for (const item of items) {
    const key = `${item.company}|${item.comprobante_id}`;
    if (!linesOf.has(key)) linesOf.set(key, []);
    linesOf.get(key).push(item);
  }
  const acc = new Map();
  const add = (comp, unidad, familia, usd) => {
    const cliente_key = clientKeyOf({ company: comp.company, clienteId: comp.cliente_id, cuit: cuitOf?.(comp.company, comp.cliente_id) || '' });
    const vendedor = sellerOf(comp);
    const key = [comp.company, vendedor, cliente_key, unidad, familia].join('|');
    const row = acc.get(key) || { company: comp.company, vendedor, cliente_key, cliente: comp.cliente || '', unidad, familia, comprobantes: 0, usd: 0, ids: new Set() };
    row.usd += usd; row.ids.add(comp.id); row.comprobantes = row.ids.size;
    acc.set(key, row);
  };
  for (const comp of comprobantes) {
    if (isDraftComprobante(comp) || comp.canal === 'ml' || ML_ORIGIN.test(String(comp.origen || ''))) continue;
    const lines = linesOf.get(`${comp.company}|${comp.id}`) || [];
    if (!lines.length) {
      const usd = compNetUsd(comp);
      if (usd) add(comp, '', '', usd);
      continue;
    }
    for (const line of lines) {
      if (line.canal === 'ml' || isGerenciaExcluded(line, marked)) continue;
      const fam = familyOf?.(line.codigo) || {};
      add(comp, fam.unidad || '', fam.familia || '', (Number(line.signo) || 1) * (Number(line.neto_usd) || 0));
    }
  }
  return [...acc.values()].map(({ ids, ...row }) => ({ ...row, usd: round2(row.usd) }));
}

/** Reparte el % entre n vendedores (partes iguales, el resto de centavos al primero): 2 → [50, 50]; 3 → [33.34, 33.33, 33.33]. */
export function evenSplit(n) {
  const count = Math.max(0, Math.floor(n));
  if (!count) return [];
  const base = Math.floor((100 / count) * 100) / 100;
  const out = Array.from({ length: count }, () => base);
  out[0] = round2(100 - base * (count - 1));
  return out;
}

/** Filas de cliente_vendedores → Map cliente_key → [{ vendedor, pct }] con los % llevados a 100. */
export function assignmentsMap(rows = []) {
  const map = new Map();
  for (const row of rows || []) {
    const key = String(row?.cliente_key || '');
    const vendedor = String(row?.vendedor || '').trim();
    const pct = Number(row?.pct);
    if (!key || !/^\d+$/.test(vendedor) || !(pct > 0)) continue;
    if (!map.has(key)) map.set(key, []);
    map.get(key).push({ vendedor, pct });
  }
  for (const [key, list] of map) {
    const total = list.reduce((sum, item) => sum + item.pct, 0);
    map.set(key, list.map((item) => ({ ...item, share: total > 0 ? item.pct / total : 0 })));
  }
  return map;
}

/** Reparte lo facturado por quien NO es vendedor (o sin vendedor) entre el/los vendedor/es del cliente.
 *  isSeller(id) → boolean. Devuelve las filas con `vendedor` ya cambiado y `desde` (quién lo facturó). */
export function attributeRows(rows = [], { isSeller = () => true, assignments = new Map() } = {}) {
  const out = [];
  for (const row of rows) {
    const id = String(row.vendedor || 'sin-vendedor');
    const owners = id === 'sin-vendedor' || !isSeller(id) ? assignments.get(row.cliente_key) : null;
    if (!owners?.length) { out.push(row); continue; }
    for (const owner of owners) {
      out.push({ ...row, vendedor: owner.vendedor, usd: round2((Number(row.usd) || 0) * owner.share), desde: id, atribuido: true });
    }
  }
  return out;
}

/**
 * Tabla «Por vendedor». rows: filas ya repartidas (attributeRows). directory: sellerDirectory (IDVendedor → { key, name,
 * isSeller }). Devuelve [{ id, key, name, usd, byCompany, byUnidad, byFamilia, comprobantes, clients, atribuido, parts }]
 * ordenadas por venta; al final «Otros» (quien no es vendedor y sin vendedor, con sus partes).
 */
export function sellerBoard(rows = [], directory = new Map()) {
  const sellers = new Map();
  const others = { id: 'otros', key: 'otros', name: 'Otros', last: true, parts: new Map() };
  const blank = (extra) => ({ usd: 0, byCompany: {}, byUnidad: {}, byFamilia: {}, byCompanyUnidad: {}, comprobantes: 0, clientKeys: new Set(), atribuido: 0, ...extra });
  Object.assign(others, blank());
  for (const row of rows) {
    const id = String(row.vendedor || 'sin-vendedor');
    const entry = directory.get?.(id);
    const seller = entry && entry.isSeller !== false ? entry : null;
    let target;
    if (seller) {
      const key = seller.key || `cb:${id}`;
      if (!sellers.has(key)) sellers.set(key, blank({ id: key, key, name: seller.name, ids: new Set() }));
      target = sellers.get(key);
      target.ids.add(id);
    } else {
      target = others;
      const part = others.parts.get(id) || { id, name: id === 'sin-vendedor' ? 'Sin vendedor' : entry?.name || `Vendedor ${id}`, usd: 0 };
      part.usd += Number(row.usd) || 0;
      others.parts.set(id, part);
    }
    const usd = Number(row.usd) || 0;
    target.usd += usd;
    target.byCompany[row.company] = (target.byCompany[row.company] || 0) + usd;
    const unidad = row.unidad || SIN_CLASIFICAR; const familia = row.familia || SIN_CLASIFICAR;
    target.byUnidad[unidad] = (target.byUnidad[unidad] || 0) + usd;
    target.byFamilia[familia] = (target.byFamilia[familia] || 0) + usd;
    addCompanyUnidad(target.byCompanyUnidad, row.company, unidad, usd);
    target.comprobantes += Number(row.comprobantes) || 0;
    if (row.cliente_key) target.clientKeys.add(row.cliente_key);
    if (row.atribuido) target.atribuido += usd;
  }
  const roundMap = (map) => Object.fromEntries(Object.entries(map).map(([k, v]) => [k, round2(v)]));
  const finish = ({ clientKeys, ids, ...entry }) => ({ ...entry, usd: round2(entry.usd), atribuido: round2(entry.atribuido), byCompany: roundMap(entry.byCompany), byUnidad: roundMap(entry.byUnidad), byFamilia: roundMap(entry.byFamilia), byCompanyUnidad: roundNested(entry.byCompanyUnidad), clients: clientKeys.size });
  const list = [...sellers.values()].map(finish).sort((a, b) => b.usd - a.usd);
  if (Math.abs(others.usd) > 0.004 || others.parts.size) {
    list.push({ ...finish(others), parts: [...others.parts.values()].map((part) => ({ ...part, usd: round2(part.usd) })).sort((a, b) => b.usd - a.usd) });
  }
  return list;
}

/** Suma a { razón social: { unidad: USD } }. */
export function addCompanyUnidad(tree, company, unidad, usd) {
  const id = String(company || '') || 'OTRA';
  if (!tree[id]) tree[id] = {};
  const key = unidad || SIN_CLASIFICAR;
  tree[id][key] = (tree[id][key] || 0) + (Number(usd) || 0);
  return tree;
}
const roundNested = (tree = {}) => Object.fromEntries(Object.entries(tree).map(([company, map]) => [company, Object.fromEntries(Object.entries(map).map(([k, v]) => [k, round2(v)]))]));

/** Árbol razón social → unidades para mostrar: [{ id, label, usd, units: [{ label, usd }] }], de mayor a menor.
 *  Sin las ramas y hojas en cero (menos de medio dólar). */
export function companyUnitTree(byCompanyUnidad = {}) {
  return Object.entries(byCompanyUnidad || {}).map(([id, map]) => {
    const units = Object.entries(map || {}).filter(([, usd]) => Math.abs(usd) >= 0.5).map(([label, usd]) => ({ label, usd: round2(usd) })).sort((a, b) => b.usd - a.usd);
    return { id, label: RAZON_LABEL[id] || id, usd: round2(units.reduce((sum, unit) => sum + unit.usd, 0)), units };
  }).filter((branch) => branch.units.length).sort((a, b) => {
    const order = (id) => { const i = RAZONES.findIndex(([key]) => key === id); return i < 0 ? 99 : i; };
    return order(a.id) - order(b.id) || b.usd - a.usd;
  });
}

/** Totales por razón social de la tabla (sin la fila de Mercado Libre). */
export function boardTotals(board = []) {
  const byCompany = {};
  let usd = 0;
  for (const row of board) {
    usd += row.usd;
    for (const [company, value] of Object.entries(row.byCompany || {})) byCompany[company] = round2((byCompany[company] || 0) + value);
  }
  return { usd: round2(usd), byCompany };
}

// ── Objetivos (crm_system_status 'objetivos-vendedores' detail.meses { 'AAAA-MM': { clave: USD } }) ─────────────────
// clave = vendedor (objetivo total) o «vendedor|rs:POLIPLAST», «vendedor|un:resinplast», «vendedor|fa:purmac».
const plainValue = (text) => String(text || '').normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase().replace(/[^a-z0-9 ._-]/g, '').replace(/\s+/g, ' ').slice(0, 40);
export function goalKey(sellerKey, dim = 'total', value = '') {
  const seller = String(sellerKey || '').trim().toLowerCase();
  if (dim === 'total' || !dim) return seller;
  return `${seller}|${dim}:${plainValue(value)}`;
}
export function monthsBetween(from, to) {
  const out = [];
  if (!from || !to) return out;
  let [y, m] = from.slice(0, 7).split('-').map(Number);
  const [ty, tm] = to.slice(0, 7).split('-').map(Number);
  while ((y < ty || (y === ty && m <= tm)) && out.length < 60) { out.push(`${y}-${String(m).padStart(2, '0')}`); m += 1; if (m > 12) { m = 1; y += 1; } }
  return out;
}
/** Objetivos de un vendedor en un período: los meses que toca SE SUMAN (mes, trimestre, año).
 *  Devuelve { total, parts: [{ dim, value, goal }] } (value en minúscula, como se guardó). */
export function sellerGoals(meses = {}, sellerKey, from, to) {
  const seller = String(sellerKey || '').toLowerCase();
  let total = 0; let hasTotal = false;
  const parts = new Map();
  for (const month of monthsBetween(from, to)) {
    for (const [key, raw] of Object.entries(meses?.[month] || {})) {
      const amount = Number(raw);
      if (!(amount > 0)) continue;
      if (key === seller) { total += amount; hasTotal = true; continue; }
      if (!key.startsWith(`${seller}|`)) continue;
      const [dim, ...rest] = key.slice(seller.length + 1).split(':');
      const id = `${dim}:${rest.join(':')}`;
      const part = parts.get(id) || { dim, value: rest.join(':'), goal: 0 };
      part.goal += amount;
      parts.set(id, part);
    }
  }
  return { total: hasTotal ? round2(total) : null, parts: [...parts.values()].map((part) => ({ ...part, goal: round2(part.goal) })) };
}
const sameValue = (a, b) => plainValue(a) === plainValue(b);
/** Clave de un objetivo de unidad dentro de una razón social: 'POLIPLAST' + 'PURMAC' → 'poliplast.purmac'. */
export const ruValue = (company, unidad) => `${plainValue(company)}.${plainValue(unidad)}`.slice(0, 40);
/** Lo vendido que corresponde a un objetivo por razón social, unidad (sola o dentro de una razón social) o familia. */
export function soldFor(row = {}, dim, value) {
  if (dim === 'ru') {
    const [company, ...rest] = String(value || '').split('.');
    const unidad = rest.join('.');
    const entry = Object.entries(row.byCompanyUnidad || {}).find(([id]) => plainValue(id) === company);
    if (!entry) return 0;
    return round2(Object.entries(entry[1] || {}).filter(([key]) => sameValue(key, unidad)).reduce((sum, [, usd]) => sum + usd, 0));
  }
  const map = dim === 'rs' ? row.byCompany : dim === 'un' ? row.byUnidad : dim === 'fa' ? row.byFamilia : null;
  if (!map) return Number(row.usd) || 0;
  return round2(Object.entries(map).filter(([key]) => sameValue(key, value)).reduce((sum, [, usd]) => sum + usd, 0));
}
// 7/12 (Felipe: barras «oliva y naranja», sin criterio): una sola escala por % alcanzado, la misma en todas las barras.
export const GOAL_TONES = [[100, 'is-done', 'cumplido'], [80, 'is-near', 'cerca'], [50, 'is-mid', 'a mitad de camino'], [0, 'is-low', 'lejos']];
export function goalTone(pct) {
  const value = Number(pct) || 0;
  return (GOAL_TONES.find(([min]) => value >= min) || GOAL_TONES[GOAL_TONES.length - 1])[1];
}
/** % de cumplimiento del objetivo (redondeado). */
export const compliance = (usd, goal) => (goal > 0 ? Math.round(((Number(usd) || 0) / goal) * 100) : null);
/** Líneas de cumplimiento de un vendedor: total y cada objetivo por razón social / unidad / familia. */
export function complianceLines(row, goals) {
  const out = [];
  if (goals?.total > 0) out.push({ dim: 'total', label: 'Total', goal: goals.total, sold: round2(row.usd), pct: compliance(row.usd, goals.total) });
  for (const part of goals?.parts || []) {
    const sold = soldFor(row, part.dim, part.value);
    const cap = (text) => String(text || '').replace(/(^|\s)\S/g, (m) => m.toUpperCase());
    const razon = (id) => RAZONES.find(([key]) => sameValue(key, id))?.[1] || cap(id);
    const label = part.dim === 'rs' ? razon(part.value) : part.dim === 'ru' ? `${razon(part.value.split('.')[0])} · ${cap(part.value.split('.').slice(1).join('.'))}` : cap(part.value);
    out.push({ dim: part.dim, label, goal: part.goal, sold, pct: compliance(sold, part.goal) });
  }
  return out;
}
/** Valores posibles de una dimensión (para el formulario de objetivos): razones sociales fijas; unidades y familias
 *  según lo vendido (sin «Sin clasificar»). */
export function dimValues(dim, board = []) {
  if (dim === 'rs') return RAZONES.map(([id, label]) => [id, label]);
  if (dim === 'ru') return goalTree(board).flatMap((branch) => branch.units.map(([id, label]) => [id, label, branch.label]));
  const field = dim === 'un' ? 'byUnidad' : dim === 'fa' ? 'byFamilia' : '';
  if (!field) return [];
  const set = new Map();
  for (const row of board) for (const key of Object.keys(row[field] || {})) if (key !== SIN_CLASIFICAR) set.set(plainValue(key), key);
  return [...set.entries()].sort((a, b) => a[1].localeCompare(b[1], 'es'));
}

/** Para cargar objetivos por unidad: árbol razón social → unidades que vendió el equipo (sin «Sin clasificar»).
 *  [{ id, label, units: [[valor ('poliplast.purmac'), 'Purmac']] }]. */
export function goalTree(board = []) {
  const tree = new Map();
  for (const row of board) {
    for (const [company, map] of Object.entries(row.byCompanyUnidad || {})) {
      for (const unidad of Object.keys(map || {})) {
        if (unidad === SIN_CLASIFICAR) continue;
        if (!tree.has(company)) tree.set(company, new Map());
        tree.get(company).set(ruValue(company, unidad), unidad);
      }
    }
  }
  const order = (id) => { const i = RAZONES.findIndex(([key]) => key === id); return i < 0 ? 99 : i; };
  return [...tree.entries()].sort((a, b) => order(a[0]) - order(b[0])).map(([id, units]) => ({ id, label: RAZON_LABEL[id] || id, units: [...units.entries()].sort((a, b) => a[1].localeCompare(b[1], 'es')) }));
}

// 04/12 (Felipe): por razón social, cuánto es venta directa, cuánto Mercado Libre (amarillo) y cuánto Shopify, en USD y %.
// Sale de gerencia_ventas (filas company × canal). Sin filas de Mercado Libre la barra es toda directa.
export const CANALES_RAZON = [['directo', 'Directa'], ['ml', 'Mercado Libre'], ['shopify', 'Shopify']];
export function canalesPorRazon(rows = []) {
  const map = new Map();
  for (const row of rows) {
    const company = String(row.company || '');
    if (!RAZONES.some(([id]) => id === company)) continue;
    const canal = row.canal === 'ml' ? 'ml' : row.canal === 'shopify' ? 'shopify' : 'directo';
    const entry = map.get(company) || { directo: 0, ml: 0, shopify: 0 };
    entry[canal] += Number(row.usd) || 0;
    map.set(company, entry);
  }
  return RAZONES.filter(([id]) => map.has(id)).map(([id, label]) => {
    const entry = map.get(id);
    const total = entry.directo + entry.ml + entry.shopify;
    const parts = CANALES_RAZON.map(([canal, name]) => ({ canal, name, usd: round2(entry[canal]), pct: total > 0 ? Math.round((entry[canal] / total) * 1000) / 10 : 0 })).filter((part) => Math.abs(part.usd) >= 0.5);
    return { id, label, total: round2(total), parts };
  }).filter((row) => Math.abs(row.total) >= 0.5);
}
