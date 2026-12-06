// Gerencia v2 (02/12, Felipe: «lo más resumido posible, números, a prueba de vagos», para Juan y David).
// Lógica pura de las pestañas de Gerencia: períodos para comparar, vendedores que son usuarios de la app, saldos por
// antigüedad, efectividad del equipo y el CSV del reporte general. Las pantallas están en Gerencia*.jsx.
import { isInternalTaxLine } from './tax-lines.mjs';
import { isNonProduct, isNotSale } from './non-product.mjs';
import { isDraftComprobante } from './contabilium-draft.mjs';
import { currencyOf, kindOf } from './billing-view.mjs';
import { BALANCE_BUCKETS, clientBalances, toUsd } from './client-balances.mjs';
import { compNetUsd, isGerenciaExcluded } from './gerencia-vendedores.mjs';
import { NO_COMERCIALES } from './commissions.mjs';

const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const pad = (n) => String(n).padStart(2, '0');
const lastDay = (year, month) => new Date(Date.UTC(year, month, 0)).getUTCDate(); // month 1-12
const clip = (to, today) => (today && to > today ? today : to);

// ── Períodos (mes, trimestre, semestre, año o rango) ────────────────────────────────────────────────────────────
export const PERIOD_TYPES = [['mes', 'Mes'], ['trimestre', 'Trimestre'], ['semestre', 'Semestre'], ['anio', 'Año'], ['rango', 'Rango']];

/** Opciones de un tipo de período, de la más nueva a la más vieja: [{ value, label, from, to }]. */
export function periodOptions(type, today) {
  const [year, month] = today.slice(0, 7).split('-').map(Number);
  const out = [];
  if (type === 'mes') {
    for (let i = 0; i < 24; i += 1) {
      const idx = year * 12 + (month - 1) - i;
      const y = Math.floor(idx / 12); const m = (idx % 12) + 1;
      out.push({ value: `${y}-${pad(m)}`, label: `${MONTHS[m - 1]} ${y}`, from: `${y}-${pad(m)}-01`, to: clip(`${y}-${pad(m)}-${pad(lastDay(y, m))}`, today) });
    }
  } else if (type === 'trimestre') {
    const q = Math.ceil(month / 3);
    for (let i = 0; i < 8; i += 1) {
      const idx = (year * 4 + (q - 1)) - i;
      const y = Math.floor(idx / 4); const qq = (idx % 4) + 1;
      const m1 = (qq - 1) * 3 + 1; const m3 = m1 + 2;
      out.push({ value: `${y}-T${qq}`, label: `${qq}.º trim. ${y}`, from: `${y}-${pad(m1)}-01`, to: clip(`${y}-${pad(m3)}-${pad(lastDay(y, m3))}`, today) });
    }
  } else if (type === 'semestre') {
    const s = month <= 6 ? 1 : 2;
    for (let i = 0; i < 6; i += 1) {
      const idx = (year * 2 + (s - 1)) - i;
      const y = Math.floor(idx / 2); const ss = (idx % 2) + 1;
      out.push({ value: `${y}-S${ss}`, label: `${ss === 1 ? '1.er' : '2.º'} sem. ${y}`, from: ss === 1 ? `${y}-01-01` : `${y}-07-01`, to: clip(ss === 1 ? `${y}-06-30` : `${y}-12-31`, today) });
    }
  } else if (type === 'anio') {
    for (let i = 0; i < 4; i += 1) out.push({ value: String(year - i), label: String(year - i), from: `${year - i}-01-01`, to: clip(`${year - i}-12-31`, today) });
  }
  return out;
}

/** { type, value, from, to } → { from, to, label }. Rango: las dos fechas (si vienen dadas vuelta, se ordenan). */
export function resolvePeriod(pick = {}, today) {
  if (pick.type === 'rango') {
    let from = String(pick.from || '').slice(0, 10); let to = String(pick.to || '').slice(0, 10);
    if (!from || !to) return null;
    if (from > to) [from, to] = [to, from];
    return { from, to: clip(to, today), label: `${from.slice(8, 10)}/${from.slice(5, 7)}/${from.slice(2, 4)} al ${to.slice(8, 10)}/${to.slice(5, 7)}/${to.slice(2, 4)}` };
  }
  const options = periodOptions(pick.type || 'mes', today);
  const found = options.find((option) => option.value === pick.value) || options[0];
  return found ? { from: found.from, to: found.to, label: found.label } : null;
}

/** Valor por defecto: el período actual (index 0) o el anterior (index 1). */
export const defaultPick = (type, today, index = 0) => {
  const options = periodOptions(type, today);
  return { type, value: (options[index] || options[0])?.value || '', from: '', to: '' };
};

// ── Comparación ───────────────────────────────────────────────────────────────────────────────────────────────
/** % de cambio de A contra B (redondeado). Sin B (0) no hay %. */
export function pctChange(a, b) {
  const x = Number(a) || 0; const y = Number(b) || 0;
  if (!y) return null;
  return Math.round(((x - y) / Math.abs(y)) * 100);
}

/** Dos mapas clave → { label, usd } → filas lado a lado con diferencia y %, las más grandes primero. */
export function compareMaps(a = new Map(), b = new Map(), { top = 0, field = 'usd' } = {}) {
  const keys = new Set([...a.keys(), ...b.keys()]);
  const rows = [...keys].map((key) => {
    const va = Number(a.get(key)?.[field]) || 0;
    const vb = Number(b.get(key)?.[field]) || 0;
    return { key, label: a.get(key)?.label || b.get(key)?.label || key, a: va, b: vb, diff: va - vb, pct: pctChange(va, vb), last: Boolean(a.get(key)?.last || b.get(key)?.last) };
  }).filter((row) => Math.abs(row.a) > 0.004 || Math.abs(row.b) > 0.004);
  rows.sort((x, y) => Number(x.last) - Number(y.last) || Math.max(Math.abs(y.a), Math.abs(y.b)) - Math.max(Math.abs(x.a), Math.abs(x.b)));
  return top ? rows.slice(0, top) : rows;
}

// 02/12 v3 (Felipe: «MUY importante: distinguir Mercado Libre / Shopify / directa»). Canal de cada venta:
// - Mercado Libre: las facturas de contabilium_comprobantes_ml (comp.canal 'ml') o renglones con canal 'ml'.
// - Shopify: facturas de Contabilium que vienen de la integración (raw.Origen = «Shopify», columna origen).
// - Directa («por fuera»): el resto.
export const CANALES = [['directo', 'Directa'], ['shopify', 'Shopify'], ['ml', 'Mercado Libre']];
export const CANAL_LABEL = Object.fromEntries(CANALES);
// 03/12 (Felipe: «si una factura de ML la emite Brenda, contala como Mercado Libre»): el canal sale de la tabla
// (facturas de ML aparte), del renglón (canal 'ml') o del origen del comprobante (MercadoLibre / MercadoPago / Shopify),
// nunca del vendedor. Así una factura de ML hecha por un vendedor cuenta como Mercado Libre y no como venta suya.
const ML_ORIGIN = /mercado\s*(libre|pago)/i;
export const isMlComp = (comp = {}) => comp.canal === 'ml' || ML_ORIGIN.test(String(comp.origen || ''));
export const canalOf = (comp = {}, line = {}) => (isMlComp(comp) || line.canal === 'ml' ? 'ml' : /shopify/i.test(String(comp.origen || '')) ? 'shopify' : 'directo');
// Punto de venta = los 4 primeros números del comprobante («0006-00011425» → «0006»).
export const pvOf = (comp = {}) => { const match = /^(\d{1,5})-/.exec(String(comp.numero || '').trim()); return match ? match[1].padStart(4, '0') : '—'; };
const COMPANY_NAME = { POLIPLAST: 'Poliplast', FOAMFACTORY: 'Foam Factory', COMARG: 'Comarg', POLIOCHO: 'Poliocho' };
export const companyName = (code) => COMPANY_NAME[code] || code || '—';
export const ML_SELLER = 'ml';
const emptyCanales = () => Object.fromEntries(CANALES.map(([id]) => [id, { usd: 0, ars: 0, comprobantes: 0 }]));

/** Ventas por empresa y canal, por producto y por vendedor y canal. Mismo criterio que sellerStats: sin borradores ni
 *  impuesto interno ni ajustes (non-product.mjs: no son ventas), la COT es venta y las notas de crédito restan.
 *  comprobantes/items: lo que devuelve loadSellerStats (más las facturas de Mercado Libre con canal 'ml', que no tienen
 *  vendedor: van a ML_SELLER). 03/12: `pv` = por vendedor, de qué empresa y punto de venta salió cada venta
 *  (Map vendedor → Map «EMPRESA|PV» → { company, pv, canal, usd, ars, comprobantes }). Los servicios y envíos suman en
 *  ventas pero no en `product` (no son productos). marked: SKU marcados como «No es producto» en Stock → Clasificar. */
export function salesBreakdown({ comprobantes = [], items = [] } = {}, { marked = null } = {}) {
  const linesOf = new Map();
  const hadLines = new Set(); // comprobantes con renglones aunque todos sean ajustes: no se cuentan por su total
  let ajustes = 0;
  for (const item of items) {
    hadLines.add(`${item.company}|${item.comprobante_id}`);
    // 04/12: tampoco envíos, fletes, intereses ni percepciones (misma regla que comisiones).
    if (isGerenciaExcluded(item, marked)) { if (isNotSale(item, marked) && !isInternalTaxLine(item)) ajustes += Math.abs(Number(item.neto_usd) || 0); continue; }
    const key = `${item.company}|${item.comprobante_id}`;
    if (!linesOf.has(key)) linesOf.set(key, []);
    linesOf.get(key).push(item);
  }
  const canal = new Map(); const product = new Map(); const sellers = new Map(); const pv = new Map(); const byCanal = emptyCanales();
  const add = (map, key, label, usd, ars, extra = {}) => {
    const entry = map.get(key) || { label, usd: 0, ars: 0, ...extra };
    entry.usd += usd; entry.ars += ars; map.set(key, entry);
  };
  const addSeller = (id, c, usd, ars, newComp, comp) => {
    if (!sellers.has(id)) sellers.set(id, emptyCanales());
    const bucket = sellers.get(id)[c];
    bucket.usd += usd; bucket.ars += ars; if (newComp) bucket.comprobantes += 1;
    if (!pv.has(id)) pv.set(id, new Map());
    const point = pvOf(comp);
    const key = `${comp.company}|${point}|${c}`;
    const entry = pv.get(id).get(key) || { company: comp.company, pv: point, canal: c, usd: 0, ars: 0, comprobantes: 0 };
    entry.usd += usd; entry.ars += ars; if (newComp) entry.comprobantes += 1;
    pv.get(id).set(key, entry);
  };
  let usd = 0; let ars = 0; let services = 0;
  for (const comp of comprobantes) {
    if (isDraftComprobante(comp)) continue;
    const lines = linesOf.get(`${comp.company}|${comp.id}`) || [];
    const company = companyName(comp.company);
    const seller = isMlComp(comp) ? ML_SELLER : sellerOfComp(comp);
    if (!lines.length) {
      const kind = kindOf(comp.tipo);
      if (kind === 'otros' || hadLines.has(`${comp.company}|${comp.id}`)) continue;
      // 04/12: sin renglones, el NETO en dólares con el tipo de cambio de ese comprobante (las ND no suman).
      if (/^ND/i.test(String(comp.tipo || ''))) continue;
      const total = (kind === 'creditos' ? -1 : 1) * Math.abs(Number(comp.neto ?? comp.total) || 0);
      const compUsd = compNetUsd(comp) || 0;
      const c = canalOf(comp);
      ars += total; usd += compUsd;
      add(canal, `${comp.company}|sin-detalle`, `${company} · sin detalle`, compUsd, total, { company: comp.company, canal: 'sin-detalle' });
      byCanal[c].ars += total; byCanal[c].usd += compUsd; byCanal[c].comprobantes += 1;
      addSeller(seller, c, compUsd, total, true, comp);
      continue;
    }
    let first = true;
    for (const line of lines) {
      const sign = Number(line.signo) || 1;
      const lineUsd = sign * (Number(line.neto_usd) || 0);
      const lineArs = sign * (Number(line.neto) || 0) * (String(line.moneda || '').toUpperCase() === 'USD' ? (Number(line.tc) || 1) : 1);
      usd += lineUsd; ars += lineArs;
      const c = canalOf(comp, line);
      add(canal, `${comp.company}|${c}`, `${company} · ${CANAL_LABEL[c]}`, lineUsd, lineArs, { company: comp.company, canal: c });
      byCanal[c].usd += lineUsd; byCanal[c].ars += lineArs; if (first) byCanal[c].comprobantes += 1;
      addSeller(seller, c, lineUsd, lineArs, first, comp);
      first = false;
      if (isNonProduct(line, marked)) { services += lineUsd; continue; }
      const code = String(line.codigo || '').trim().toUpperCase();
      add(product, code || `sin-codigo|${line.nombre}`, code ? `${line.nombre || code} (${code})` : (line.nombre || 'Sin código'), lineUsd, lineArs);
    }
  }
  return { canal, product, sellers, pv, byCanal, total: { usd, ars }, services, ajustes };
}
// ── 03/12: ventas agrupadas (Resumen rápido) ────────────────────────────────────────────────────────────────────
// Las mismas filas que devuelve la función gerencia_ventas de la base: [{ company, pv, vendedor, canal, comprobantes,
// usd, ars, sin_detalle }]. Así el Resumen dibuja igual venga de la base o del navegador.
export function salesRowsFromBreakdown(breakdown = {}) {
  const out = [];
  for (const [vendedor, points] of breakdown.pv || []) {
    for (const entry of points.values()) out.push({ company: entry.company, pv: entry.pv, vendedor, canal: entry.canal, comprobantes: entry.comprobantes, usd: Math.round(entry.usd * 100) / 100, ars: Math.round(entry.ars * 100) / 100, sin_detalle: 0 });
  }
  return out;
}
/** 03/12 (velocidad): lo que necesita «Ventas → Por vendedor» armado desde las filas agrupadas de la base
 *  (gerencia_ventas) en vez de bajar comprobantes y renglones. clientes: [{ vendedor, clientes }]
 *  (gerencia_vendedores_clientes). Devuelve { rows (como sellerStats), sellers (como salesBreakdown().sellers),
 *  pv (como salesBreakdown().pv), total }. Las ventas de Mercado Libre van a ML_SELLER (no son de ningún vendedor). */
export function sellersFromSalesRows(rows = [], clientes = [], names = {}) {
  const clientsOf = new Map((clientes || []).map((row) => [String(row.vendedor), Number(row.clientes) || 0]));
  const bySeller = new Map(); const sellers = new Map(); const pv = new Map();
  let usd = 0; let ars = 0;
  for (const row of rows) {
    const id = String(row.vendedor || 'sin-vendedor');
    const c = CANAL_LABEL[row.canal] ? row.canal : 'directo';
    const u = Number(row.usd) || 0; const a = Number(row.ars) || 0; const n = Number(row.comprobantes) || 0;
    usd += u; ars += a;
    if (!sellers.has(id)) sellers.set(id, emptyCanales());
    const bucket = sellers.get(id)[c]; bucket.usd += u; bucket.ars += a; bucket.comprobantes += n;
    if (!pv.has(id)) pv.set(id, new Map());
    const key = `${row.company}|${row.pv}|${c}`;
    const entry = pv.get(id).get(key) || { company: row.company, pv: row.pv, canal: c, usd: 0, ars: 0, comprobantes: 0 };
    entry.usd += u; entry.ars += a; entry.comprobantes += n; pv.get(id).set(key, entry);
    if (id === ML_SELLER) continue;
    const seller = bySeller.get(id) || { id, name: id === 'sin-vendedor' ? 'Sin vendedor' : names?.[id] || `Vendedor ${id}`, usd: 0, ars: 0, comprobantes: 0, units: 0, clients: clientsOf.get(id) || 0, withoutLines: 0 };
    seller.usd += u; seller.ars += a; seller.comprobantes += n; seller.withoutLines += Number(row.sin_detalle) || 0;
    bySeller.set(id, seller);
  }
  const round = (n) => Math.round(n * 100) / 100;
  const out = [...bySeller.values()].map((row) => ({ ...row, usd: round(row.usd), ars: round(row.ars), ticketUsd: row.comprobantes ? round(row.usd / row.comprobantes) : 0 }))
    .sort((a, b) => b.usd - a.usd || b.ars - a.ars);
  return { rows: out, sellers, pv, total: { usd: round(usd), ars: round(ars) } };
}
/** 03/12 (velocidad): lo que necesita «Ventas → Comparación» desde las funciones de la base: el mismo `breakdown` que
 *  salesBreakdown (total, byCanal, canal «EMPRESA|canal» con «sin detalle» aparte, product, sellers, pv).
 *  rows: gerencia_ventas · products: gerencia_ventas_productos [{ codigo, nombre, usd, ars }]. */
export function breakdownFromRows(rows = [], products = [], clientes = [], names = {}) {
  const sellers = sellersFromSalesRows(rows, clientes, names);
  const canal = new Map(); const product = new Map(); const byCanal = emptyCanales();
  const add = (map, key, label, usd, ars, extra = {}) => { const entry = map.get(key) || { label, usd: 0, ars: 0, ...extra }; entry.usd += usd; entry.ars += ars; map.set(key, entry); };
  for (const row of rows) {
    const c = CANAL_LABEL[row.canal] ? row.canal : 'directo';
    const u = Number(row.usd) || 0; const a = Number(row.ars) || 0; const n = Number(row.comprobantes) || 0;
    const company = companyName(row.company);
    byCanal[c].usd += u; byCanal[c].ars += a; byCanal[c].comprobantes += n;
    if (Number(row.sin_detalle) > 0 && !u) add(canal, `${row.company}|sin-detalle`, `${company} · sin detalle`, 0, a, { company: row.company, canal: 'sin-detalle' });
    else add(canal, `${row.company}|${c}`, `${company} · ${CANAL_LABEL[c]}`, u, a, { company: row.company, canal: c });
  }
  for (const row of products) {
    const code = String(row.codigo || '').trim().toUpperCase();
    const name = String(row.nombre || '').trim();
    add(product, code || `sin-codigo|${name}`, code ? `${name || code} (${code})` : (name || 'Sin código'), Number(row.usd) || 0, Number(row.ars) || 0);
  }
  return { canal, product, sellers: sellers.sellers, pv: sellers.pv, byCanal, total: sellers.total, rows: sellers.rows };
}
/** Totales de esas filas: { usd, ars, comprobantes, byCanal: { directo|shopify|ml: { usd, ars, comprobantes } },
 *  byCompany: [{ company, name, usd, ars }] }. */
export function summarizeSalesRows(rows = []) {
  const byCanal = emptyCanales();
  const companies = new Map();
  let usd = 0; let ars = 0; let comprobantes = 0;
  for (const row of rows) {
    const c = byCanal[row.canal] ? row.canal : 'directo';
    const u = Number(row.usd) || 0; const a = Number(row.ars) || 0; const n = Number(row.comprobantes) || 0;
    usd += u; ars += a; comprobantes += n;
    byCanal[c].usd += u; byCanal[c].ars += a; byCanal[c].comprobantes += n;
    const entry = companies.get(row.company) || { company: row.company, name: companyName(row.company), usd: 0, ars: 0 };
    entry.usd += u; entry.ars += a; companies.set(row.company, entry);
  }
  return { usd, ars, comprobantes, byCanal, byCompany: [...companies.values()].sort((a, b) => b.usd - a.usd) };
}
/** Ventas en dólares por mes y canal desde comprobantes + renglones (respaldo de gerencia_ventas_mensual). */
export function monthlyFromItems({ comprobantes = [], items = [] } = {}) {
  const comps = new Map(comprobantes.map((comp) => [`${comp.company}|${comp.id}`, comp]));
  const acc = new Map();
  for (const line of items) {
    if (isGerenciaExcluded(line)) continue;
    const comp = comps.get(`${line.company}|${line.comprobante_id}`) || {};
    if (isDraftComprobante(comp)) continue;
    const mes = String(line.fecha || comp.fecha || '').slice(0, 7);
    if (!mes) continue;
    const c = canalOf(comp, line);
    const key = `${mes}|${c}`;
    acc.set(key, (acc.get(key) || 0) + (Number(line.signo) || 1) * (Number(line.neto_usd) || 0));
  }
  return [...acc].map(([key, usd]) => { const [mes, canal] = key.split('|'); return { mes, canal, usd: Math.round(usd * 100) / 100 }; });
}
/** Serie de los últimos `count` meses hasta `lastMonth` ('AAAA-MM'): [{ mes, usd, byCanal }], con 0 los que faltan. */
export function monthSeries(rows = [], lastMonth, count = 12) {
  const [year, month] = String(lastMonth).split('-').map(Number);
  const out = [];
  for (let i = count - 1; i >= 0; i -= 1) {
    const idx = year * 12 + (month - 1) - i;
    const mes = `${Math.floor(idx / 12)}-${pad((idx % 12) + 1)}`;
    const byCanal = { directo: 0, shopify: 0, ml: 0 };
    for (const row of rows) if (row.mes === mes) byCanal[byCanal[row.canal] == null ? 'directo' : row.canal] += Number(row.usd) || 0;
    out.push({ mes, label: `${MONTHS[(idx % 12)]} ${String(Math.floor(idx / 12)).slice(2)}`, usd: byCanal.directo + byCanal.shopify + byCanal.ml, byCanal });
  }
  return out;
}

const sellerOfComp = (comp) => { const id = String(comp?.vendedor ?? comp?.raw?.IDVendedor ?? '').trim(); return id && id !== '0' ? id : 'sin-vendedor'; };

// ── Vendedores que son usuarios de la app ─────────────────────────────────────────────────────────────────────
const plain = (text) => String(text || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
const firstWord = (text) => plain(text).split(/[\s.@_-]+/)[0] || '';
const pretty = (text) => String(text || '').trim().toLowerCase().replace(/(^|\s)\S/g, (m) => m.toUpperCase());

/** Número de vendedor de Contabilium → usuario de la app ({ name, email }) o nada.
 *  names/emails: crm_system_status «contabilium-vendedores» · users: [{ email, full_name }] (usuarios de la app).
 *  Sin la lista de usuarios, cuenta como usuario el vendedor que tiene mail cargado. */
export function sellerUsers({ names = {}, emails = {}, users = [] } = {}) {
  const out = new Map();
  const list = (users || []).filter((user) => user?.email && !/^expedicion@/i.test(user.email));
  const ids = new Set([...Object.keys(names || {}), ...Object.keys(emails || {})]);
  for (const id of ids) {
    const email = String(emails?.[id] || '').toLowerCase();
    let user = email ? list.find((row) => row.email.toLowerCase() === email) : null;
    if (!user && list.length) {
      const word = firstWord(names?.[id]);
      if (word) user = list.find((row) => firstWord(row.email) === word || firstWord(row.full_name) === word) || null;
    }
    if (!user && !list.length && email) user = { email, full_name: names?.[id] || '' };
    if (user) out.set(String(id), { email: user.email.toLowerCase(), name: (user.full_name && pretty(user.full_name).split(' ')[0]) || names?.[id] || user.email.split('@')[0] });
  }
  return out;
}

// 02/12 v3 (Felipe: «Nahuel NO es vendedor; Ezequiel SÍ»). Quién cuenta como vendedor:
// - lo que un administrador marcó en Gerencia → Ventas → Por vendedor («Quién es vendedor», crm_system_status
//   'vendedores-app' detail.overrides { IDVendedor: true|false });
// - si no se marcó: usuario de la app con perfil comercial, jefe de ventas, gerencia o administrador;
// - DEFAULT_SELLER_OVERRIDES: lo que pidió Felipe aunque nadie lo haya marcado todavía.
// Quien es vendedor y no tiene cuenta en la app (Ezequiel) aparece con su nombre de Contabilium.
export const SELLER_ROLES = ['comercial', 'jefe_ventas', 'gerencia', 'admin'];
// 03/12 (Felipe): Francisco (18003) tampoco es vendedor: va a «Otros» (probablemente sea Nicolás, a confirmar).
export const DEFAULT_SELLER_OVERRIDES = { 34829: true, ...Object.fromEntries([...NO_COMERCIALES].map((id) => [id, false])) }; // Ezequiel sí, Nahuel y Francisco no
// Aclaración que se muestra en «Otros» para los números de Contabilium que todavía hay que confirmar quién son.
export const SELLER_NOTES = { 18003: 'a confirmar quién es (¿Nicolás?)' };

/** IDVendedor → { key, name, email, isSeller, role, marked }. roles: { email: perfil } (null = no se sabe). */
export function sellerDirectory({ names = {}, emails = {}, users = [], roles = null, overrides = {} } = {}) {
  const mapped = sellerUsers({ names, emails, users });
  const marks = { ...DEFAULT_SELLER_OVERRIDES, ...(overrides || {}) };
  const ids = new Set([...Object.keys(names || {}), ...Object.keys(emails || {}), ...Object.keys(overrides || {})]);
  const out = new Map();
  for (const id of ids) {
    const user = mapped.get(String(id)) || null;
    const role = user && roles ? roles[user.email] || '' : null;
    const byDefault = Boolean(user) && (roles ? SELLER_ROLES.includes(role) : true);
    const mark = marks[id];
    out.set(String(id), {
      id: String(id), key: user ? user.email : `cb:${id}`, email: user?.email || '', name: user?.name || names?.[id] || `Vendedor ${id}`,
      role, isSeller: typeof mark === 'boolean' ? mark : byDefault, marked: typeof mark === 'boolean', byDefault,
    });
  }
  return out;
}

/** Filas de sellerStats → una por vendedor (con su nombre) y el resto junto en «Otros». users: sellerUsers (todos los
 *  usuarios cuentan) o sellerDirectory (solo los isSeller). canales: salesBreakdown().sellers, para partir cada vendedor
 *  en Directa / Shopify / Mercado Libre; las ventas de Mercado Libre sin vendedor van en su propia fila. */
export function groupSellerRows(rows = [], users = new Map(), canales = null, pvMap = null) {
  const byUser = new Map();
  const others = { id: 'otros', name: 'Otros', usd: 0, ars: 0, comprobantes: 0, clients: 0, units: 0, withoutLines: 0, others: [], parts: [], last: true, canal: emptyCanales(), detail: new Map() };
  const mergeCanal = (target, id) => {
    const part = canales?.get?.(String(id));
    if (!part) return;
    for (const [c, value] of Object.entries(part)) { target.canal[c].usd += value.usd; target.canal[c].ars += value.ars; target.canal[c].comprobantes += value.comprobantes; }
  };
  // 03/12: de qué empresa y punto de venta salió cada venta del vendedor (desglose plegable en Ventas → Por vendedor).
  const mergeDetail = (target, id) => {
    const part = pvMap?.get?.(String(id));
    if (!part) return;
    for (const [key, value] of part) {
      const entry = target.detail.get(key) || { company: value.company, pv: value.pv, canal: value.canal, usd: 0, ars: 0, comprobantes: 0 };
      entry.usd += value.usd; entry.ars += value.ars; entry.comprobantes += value.comprobantes;
      target.detail.set(key, entry);
    }
  };
  for (const row of rows) {
    const found = users.get(String(row.id));
    const user = found && found.isSeller !== false ? found : null;
    const key = user ? user.key || user.email : null;
    const target = user ? (byUser.get(key) || byUser.set(key, { id: key, email: user.email || '', name: user.name, usd: 0, ars: 0, comprobantes: 0, clients: 0, units: 0, withoutLines: 0, canal: emptyCanales(), detail: new Map() }).get(key)) : others;
    target.usd += Number(row.usd) || 0;
    target.ars += Number(row.ars) || 0;
    target.comprobantes += Number(row.comprobantes) || 0;
    target.clients += Number(row.clients) || 0;
    target.units += Number(row.units) || 0;
    target.withoutLines += Number(row.withoutLines) || 0;
    mergeCanal(target, row.id);
    mergeDetail(target, row.id);
    if (!user) {
      others.others.push(row.name);
      // Quién es cada parte de «Otros»: sin vendedor, un número de Contabilium sin nombre o alguien que no es vendedor.
      const why = SELLER_NOTES[row.id] ? `no se cuenta como vendedor · ${SELLER_NOTES[row.id]}` : row.id === 'sin-vendedor' ? 'sin vendedor cargado en la factura' : found ? 'no está marcado como vendedor' : /^Vendedor \d/.test(row.name) ? 'número de Contabilium sin nombre' : 'sin cuenta en la app';
      others.parts.push({ id: String(row.id), name: row.name, why, usd: Math.round((Number(row.usd) || 0) * 100) / 100, ars: Math.round((Number(row.ars) || 0) * 100) / 100, comprobantes: Number(row.comprobantes) || 0 });
    }
  }
  const round = (n) => Math.round(n * 100) / 100;
  const detailList = (entry) => {
    const list = [...(entry.detail?.values?.() || [])].map((item) => ({ ...item, usd: round(item.usd), ars: round(item.ars) }));
    const total = list.reduce((sum, item) => sum + Math.max(0, item.usd), 0);
    return list.map((item) => ({ ...item, pct: total > 0 ? Math.round((Math.max(0, item.usd) / total) * 100) : null })).sort((a, b) => b.usd - a.usd || b.ars - a.ars);
  };
  const finish = (entry) => ({ ...entry, usd: round(entry.usd), ars: round(entry.ars), ticketUsd: entry.comprobantes ? round(entry.usd / entry.comprobantes) : 0, detail: detailList(entry) });
  const out = [...byUser.values()].map(finish).sort((a, b) => b.usd - a.usd || b.ars - a.ars);
  const ml = canales?.get?.(ML_SELLER)?.ml;
  if (ml && (ml.comprobantes || Math.abs(ml.usd) > 0.004)) {
    const mlRow = { id: ML_SELLER, name: 'Mercado Libre (sin vendedor)', usd: ml.usd, ars: ml.ars, comprobantes: ml.comprobantes, clients: 0, units: 0, withoutLines: 0, channel: true, canal: { ...emptyCanales(), ml: { ...ml } }, detail: new Map() };
    mergeDetail(mlRow, ML_SELLER);
    out.push(finish(mlRow));
  }
  if (others.comprobantes) out.push({ ...finish(others), parts: others.parts.sort((a, b) => b.usd - a.usd || b.ars - a.ars) });
  return out;
}

/** Mapa para comparar: clave = usuario o «otros». */
export const sellerMap = (grouped = []) => new Map(grouped.map((row) => [row.id, { label: row.name, usd: row.usd, ars: row.ars, last: row.id === 'otros' || row.id === ML_SELLER }]));

// ── Objetivos por vendedor (02/12 v3) ───────────────────────────────────────────────────────────────────────────
// crm_system_status 'objetivos-vendedores' detail.meses { 'AAAA-MM': { claveVendedor: USD sin IVA } }.
/** Meses enteros o parciales que toca un período: ['2026-10', '2026-11', …]. */
export function monthsIn(from, to) {
  const out = [];
  if (!from || !to) return out;
  let [y, m] = from.slice(0, 7).split('-').map(Number);
  const [ty, tm] = to.slice(0, 7).split('-').map(Number);
  while (y < ty || (y === ty && m <= tm)) { out.push(`${y}-${pad(m)}`); m += 1; if (m > 12) { m = 1; y += 1; } if (out.length > 60) break; }
  return out;
}
/** Objetivo del período por vendedor: la suma de los objetivos mensuales de los meses que toca. */
export function goalFor(meses = {}, key, from, to) {
  let total = 0; let found = false;
  for (const month of monthsIn(from, to)) {
    const value = Number(meses?.[month]?.[key]);
    if (value > 0) { total += value; found = true; }
  }
  return found ? Math.round(total * 100) / 100 : null;
}
export function goalProgress(usd, goal) {
  if (!(goal > 0)) return null;
  return Math.round(((Number(usd) || 0) / goal) * 100);
}

// ── Desde cuándo hay datos (02/12 v3) ───────────────────────────────────────────────────────────────────────────
// coverage: { [empresa]: { comprobantes: 'AAAA-MM-DD', renglones: '…', ml: '…' } } (primera fecha de cada copia).
// Los dólares salen de los renglones: antes de la primera fecha con renglones, la empresa no tiene datos en USD.
const fmtDay = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(2, 4)}` : '');
export function sideStatus(coverage = {}, company, canal, period) {
  if (!period) return null;
  const cov = coverage?.[company];
  if (!cov) return null;
  const existed = cov.comprobantes || cov.renglones || cov.ml || '';
  if (existed && existed > period.to && canal !== 'ml') return { kind: 'no-existia', text: 'la unidad no existía' };
  const start = canal === 'ml' ? cov.ml : canal === 'sin-detalle' ? cov.comprobantes : cov.renglones;
  if (!start) return { kind: 'sin-datos', text: 'sin datos de ese período' };
  if (start > period.to) return { kind: 'sin-datos', text: 'sin datos de ese período' };
  if (start > period.from) return { kind: 'parcial', text: `datos desde ${fmtDay(start)}` };
  return null;
}
/** Empresas con datos incompletos en un período (para avisar y no mostrar % engañosos). */
export function periodGaps(coverage = {}, period) {
  if (!period) return [];
  const out = [];
  for (const company of Object.keys(coverage || {})) {
    const status = sideStatus(coverage, company, 'directo', period);
    if (status && status.kind !== 'no-existia') out.push({ company, name: companyName(company), ...status });
  }
  return out;
}
export function coverageText(coverage = {}) {
  return Object.entries(coverage || {}).sort(([a], [b]) => a.localeCompare(b))
    .map(([company, cov]) => `${companyName(company)}: dólares desde ${fmtDay(cov.renglones) || '—'}${cov.ml ? `, Mercado Libre desde ${fmtDay(cov.ml)}` : ''}`).join(' · ');
}

/** compareMaps del canal con el estado de cada lado (sin datos / no existía / parcial) para no mostrar USD 0 y +7324 %. */
export function compareCanal(a, b, coverage, periodA, periodB) {
  return compareMaps(a, b).map((row) => {
    const info = a.get(row.key) || b.get(row.key) || {};
    const company = info.company || String(row.key).split('|')[0];
    const canal = info.canal || String(row.key).split('|')[1];
    const sa = sideStatus(coverage, company, canal, periodA);
    const sb = sideStatus(coverage, company, canal, periodB);
    const blocked = (sa && sa.kind !== 'parcial') || (sb && sb.kind !== 'parcial');
    return { ...row, statusA: sa, statusB: sb, pct: blocked || sa || sb ? null : row.pct, diff: blocked ? null : row.diff };
  });
}

// ── Período del Resumen ─────────────────────────────────────────────────────────────────────────────────────────
/** El período anterior comparable: la opción siguiente del mismo tipo y, si el actual va por la mitad (hoy), los mismos
 *  días transcurridos. Rango: el mismo largo justo antes. */
export function previousPeriod(pick, today) {
  const current = resolvePeriod(pick, today);
  if (!current) return null;
  const dayMs = 86400000;
  const toDate = (iso) => Date.parse(`${iso}T12:00:00Z`);
  const iso = (ms) => new Date(ms).toISOString().slice(0, 10);
  const days = Math.round((toDate(current.to) - toDate(current.from)) / dayMs);
  if (pick.type === 'rango') {
    const to = iso(toDate(current.from) - dayMs);
    return { from: iso(toDate(to) - days * dayMs), to, label: 'el período anterior' };
  }
  const options = periodOptions(pick.type, today);
  const index = options.findIndex((option) => option.value === (pick.value || options[0]?.value));
  const prev = options[index + 1];
  if (!prev) return null;
  // Período en curso (termina hoy): se compara contra los mismos días transcurridos del anterior.
  const capped = iso(Math.min(toDate(prev.to), toDate(prev.from) + days * dayMs));
  return { from: prev.from, to: current.to === today ? capped : prev.to, label: prev.label, partial: current.to === today };
}

// ── Saldos de clientes ────────────────────────────────────────────────────────────────────────────────────────
export const AGING_BUCKETS = BALANCE_BUCKETS;

/** Comprobantes con saldo (contabilium_comprobantes) → lo que nos deben por antigüedad y lo que está a favor de los
 *  clientes. La cuenta es la de src/client-balances.mjs (la misma de Facturación → Saldos): las notas de crédito sin
 *  aplicar RESTAN, la factura anulada por su nota de crédito no cuenta y nunca se mezclan pesos con dólares.
 *  deudores y aFavor traen UNA fila por cliente y empresa, con sus dos monedas y el desglose (items). */
export function saldosResumen(rows = [], today) {
  const { clients, totals } = clientBalances(rows, { today });
  return {
    deben: totals.deben, favor: totals.favor,
    usdEq: totals.usdEq, usdEqPartial: totals.usdEqPartial, stale: totals.stale, debenUsd: totals.debenUsd,
    clientesDeben: totals.clientesDeben, clientesFavor: totals.clientesFavor,
    empresas: totals.empresas,
    deudores: clients.filter((client) => client.owes).sort((a, b) => b.debeUsd - a.debeUsd),
    aFavor: clients.filter((client) => client.hasFavor).sort((a, b) => (b.favor.USD + b.favor.ARS / 1500) - (a.favor.USD + a.favor.ARS / 1500)),
  };
}

/** 6/12 (Resumen v5): lo VENCIDO (comprobantes de más de `minDays` días) de los deudores de saldosResumen, en dólares
 *  (cada comprobante al dólar de ese comprobante; el que no trae tipo de cambio no entra). Devuelve { total, clientes,
 *  top: [{ key, name, company, usd, days }] } con los que más deben vencido primero. */
export function vencidosResumen(deudores = [], { minDays = 30, top = 5 } = {}) {
  const list = [];
  let total = 0;
  for (const client of deudores || []) {
    let usd = 0; let days = 0;
    for (const item of client.items || []) {
      if (item.sign !== 1 || !(Number(item.pendiente) > 0) || !(Number(item.days) > minDays)) continue;
      const value = toUsd(Number(item.pendiente), item.currency, item.tc);
      if (value == null) continue;
      usd += value; days = Math.max(days, Number(item.days) || 0);
    }
    if (usd >= 0.5) { list.push({ key: client.key, name: client.cliente, company: client.company, usd: Math.round(usd * 100) / 100, days }); total += usd; }
  }
  list.sort((a, b) => b.usd - a.usd);
  return { total: Math.round(total * 100) / 100, clientes: list.length, top: list.slice(0, top) };
}

/** Objetivo de la EMPRESA en un período (venta directa): la suma de los objetivos TOTALES de cada vendedor (claves sin
 *  «|») de los meses que toca. null si no hay ninguno cargado. */
export function companyGoal(meses = {}, from, to) {
  let total = 0; let found = false;
  for (const month of monthsIn(from, to)) {
    for (const [key, raw] of Object.entries(meses?.[month] || {})) {
      const value = Number(raw);
      if (key.includes('|') || !(value > 0)) continue;
      total += value; found = true;
    }
  }
  return found ? Math.round(total * 100) / 100 : null;
}

// ── Tesorería y cuentas de terceros (MASTIN, SERCOB) ──────────────────────────────────────────────────────────
export const TERCEROS = ['MASTIN', 'SERCOB'];
export const isPromo = (caja = {}) => /promo/i.test(`${caja.nombre || ''} ${caja.tipo || ''}`);

/** Cajas de Cobros → por empresa (sin terceros), MASTIN junto (con la cuenta promo adentro), SERCOB y, aparte para el
 *  detalle, la cuenta promo. 05/12 (Felipe: «la promo puede estar en MAS TIN»): la cuenta promo es plata para MAS TIN,
 *  así que va dentro de MAS TIN y NO suma en el total de la empresa (POLIOCHO) ni en «Plata en cuentas y cajas». */
export function tesoreria(cajas = []) {
  const sumBy = (list) => list.reduce((acc, caja) => { const cur = caja.moneda === 'USD' ? 'USD' : 'ARS'; acc[cur] += Number(caja.saldo) || 0; return acc; }, { ARS: 0, USD: 0 });
  const last = (list) => list.reduce((max, caja) => (caja.ultimo_movimiento && caja.ultimo_movimiento > max ? caja.ultimo_movimiento : max), '');
  const empresas = new Map();
  const mastin = []; const sercob = []; const promo = [];
  for (const caja of cajas) {
    const empresa = String(caja.empresa || '').toUpperCase();
    if (isPromo(caja)) { promo.push(caja); mastin.push(caja); continue; }
    if (empresa === 'MASTIN') { mastin.push(caja); continue; }
    if (empresa === 'SERCOB') { sercob.push(caja); continue; }
    const key = empresa || 'SIN EMPRESA';
    if (!empresas.has(key)) empresas.set(key, []);
    empresas.get(key).push(caja);
  }
  const block = (list) => ({ cajas: [...list].sort((a, b) => String(a.tipo).localeCompare(String(b.tipo)) || String(a.nombre).localeCompare(String(b.nombre), 'es')), total: sumBy(list), ultimo: last(list) });
  const byCompany = [...empresas.entries()].map(([empresa, list]) => ({ empresa, ...block(list) })).sort((a, b) => a.empresa.localeCompare(b.empresa));
  return { empresas: byCompany, total: sumBy(cajas.filter((caja) => !isPromo(caja) && !TERCEROS.includes(String(caja.empresa || '').toUpperCase()))), mastin: block(mastin), sercob: block(sercob), promo: block(promo) };
}

// ── Equipo ────────────────────────────────────────────────────────────────────────────────────────────────────
const units = (scan) => (scan.lineas || []).reduce((sum, line) => sum + (Number(line.qty) || 0), 0);

/** Preparadores: envíos escaneados (sin cancelados) y reclamos que fueron del depósito (mal preparado / embalaje).
 *  reclamos: [{ preparo, responsable }] ya diagnosticados. Efectividad = envíos sin reclamo ÷ envíos. */
// 7/12: `skip(nombre)` saca a quien no es preparador (Diego, el jefe: src/logistica/operarios.mjs noEsPreparador).
export function preparadoresStats(scans = [], reclamos = [], nameOf = (n) => n, skip = () => false) {
  const map = new Map();
  const get = (raw) => { const name = nameOf(raw) || raw || 'Sin nombre'; if (skip(name)) return null; const key = plain(name); if (!map.has(key)) map.set(key, { nombre: name, envios: 0, unidades: 0, reclamos: 0 }); return map.get(key); };
  for (const scan of scans) {
    if (scan.estado === 'cancelado') continue;
    const row = get(scan.por || '');
    if (!row) continue;
    row.envios += 1; row.unidades += units(scan);
  }
  for (const reclamo of reclamos) {
    if (reclamo.responsable !== 'preparador' || !reclamo.preparo) continue;
    const row = get(reclamo.preparo);
    if (row) row.reclamos += 1;
  }
  return [...map.values()].map((row) => ({ ...row, efectividad: row.envios ? Math.max(0, Math.round(((row.envios - row.reclamos) / row.envios) * 1000) / 10) : null }))
    .sort((a, b) => b.envios - a.envios);
}

/** Expedición: despachos y entregas por operario (entregas_eventos, tipo «estado»). */
export function despachosStats(events = []) {
  const map = new Map();
  for (const event of events) {
    if (event.tipo && event.tipo !== 'estado') continue;
    if (!['despachado', 'entregado', 'impreso'].includes(event.a_estado)) continue;
    const name = String(event.operador || '').trim() || pretty(String(event.user_email || '').split('@')[0]) || 'Sin nombre';
    const key = plain(name);
    const row = map.get(key) || { nombre: name, despachados: 0, entregados: 0, impresos: 0 };
    if (event.a_estado === 'despachado') row.despachados += 1;
    else if (event.a_estado === 'entregado') row.entregados += 1;
    else row.impresos += 1;
    map.set(key, row);
  }
  return [...map.values()].sort((a, b) => (b.despachados + b.entregados) - (a.despachados + a.entregados));
}

/** Administración: cobros cargados (subido_por) y confirmados (confirmado_por → perfiles de PoliRecibos). */
export function recibosStats(pagos = [], perfiles = []) {
  const names = new Map(perfiles.map((row) => [String(row.user_id), row.nombre]));
  const map = new Map();
  const get = (name) => { const key = plain(name); if (!map.has(key)) map.set(key, { nombre: name, cargados: 0, confirmados: 0 }); return map.get(key); };
  for (const pago of pagos) {
    if (pago.subido_por) get(pretty(String(pago.subido_por).split('@')[0])).cargados += 1;
    if (pago.confirmado_por) get(names.get(String(pago.confirmado_por)) || 'Sin nombre').confirmados += 1;
  }
  return [...map.values()].sort((a, b) => (b.cargados + b.confirmados) - (a.cargados + a.confirmados));
}

// ── Reporte general (CSV para Excel) ──────────────────────────────────────────────────────────────────────────
const cell = (value) => {
  if (value == null) return '';
  if (typeof value === 'number') return String(Math.round(value * 100) / 100).replace('.', ',');
  const text = String(value);
  return /[;"\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};
export const toCsv = (rows = []) => `﻿${rows.map((row) => row.map(cell).join(';')).join('\r\n')}\r\n`;

/** Una sola planilla: cajas y cuentas de todas las empresas (y terceros) + saldos de clientes por empresa. */
export function reporteGeneral({ cajas = [], saldos = null, today = '' } = {}) {
  const rows = [[`Reporte general de Gerencia · ${today}`], [], ['TESORERÍA'], ['Empresa', 'Cuenta o caja', 'Tipo', 'Moneda', 'Saldo', 'Último movimiento']];
  for (const caja of [...cajas].sort((a, b) => String(a.empresa).localeCompare(String(b.empresa)) || String(a.nombre).localeCompare(String(b.nombre), 'es'))) {
    rows.push([caja.empresa || 'Sin empresa', caja.nombre, caja.tipo || '', caja.moneda === 'USD' ? 'USD' : 'ARS', Number(caja.saldo) || 0, caja.ultimo_movimiento || '']);
  }
  if (!cajas.length) rows.push(['(Todavía no hay cajas cargadas en Cobros)']);
  if (saldos) {
    rows.push([], ['SALDOS DE CLIENTES (Contabilium)'], ['Empresa', 'Nos deben en pesos', 'Nos deben en dólares', 'De eso, COT en pesos', 'De eso, COT en dólares']);
    for (const emp of saldos.empresas) rows.push([emp.company, emp.ARS, emp.USD, emp.cotARS, emp.cotUSD]);
    rows.push([], ['Antigüedad', 'Pesos', 'Dólares']);
    for (const [key, label] of AGING_BUCKETS) rows.push([label, saldos.deben.ARS[key], saldos.deben.USD[key]]);
    rows.push(['A favor de los clientes', saldos.favor.ARS.total, saldos.favor.USD.total]);
    rows.push([], ['DEUDORES', 'Empresa', 'Debe en pesos', 'Debe en dólares', 'Todo junto en dólares (aprox.)', 'Comprobantes', 'Días del más viejo']);
    for (const row of saldos.deudores) rows.push([row.cliente, row.company, row.debe.ARS, row.debe.USD, row.usdEq, row.count, row.days]);
    rows.push([], ['DESGLOSE', 'Empresa', 'Comprobante', 'Fecha', 'Días', 'Moneda', 'Pendiente', 'Nota']);
    for (const row of saldos.deudores) for (const item of row.items) if (item.pendiente > 0) rows.push([row.cliente, row.company, `${item.tipo} ${item.numero}`, item.fecha, item.days, item.currency, item.sign * item.pendiente, item.notes.join(' · ')]);
  }
  return toCsv(rows);
}

// ── Tambores y máquinas (tabla tipo stock) ────────────────────────────────────────────────────────────────────
const depotSlotOf = (name = '') => { const t = plain(name); return /dominico|\bvd\b/.test(t) ? 'vd' : /mar del plata|\bmdq\b|\bmdp\b/.test(t) ? 'mdq' : 'otro'; };
const normCode = (code = '') => String(code).trim().toUpperCase().replace(/\s+/g, '');

/** Filas de cargarTamboresMaquinas (tambores/maquinas) + stock de Contabilium (contabiliumIndex) + precios y costo
 *  (pricesBySku) → una fila por SKU: costo, contado en Villa Domínico y Mar del Plata, Contabilium, precio y mínimo. */
export function tablaStock({ tambores = [], maquinas = [] } = {}, { cb = new Map(), prices = new Map() } = {}) {
  const row = (fila, grupo) => {
    const slots = { vd: null, mdq: null, otro: null };
    for (const dep of fila.depositos || []) {
      const slot = depotSlotOf(dep.deposito);
      // 4/12 (Felipe): quién contó y cuándo, para confirmarlo con esa persona (lo más nuevo si hay dos conteos en el depósito)
      const prev = slots[slot];
      const nuevo = !prev || String(dep.at || '') > String(prev.at || '');
      slots[slot] = { cantidad: (prev?.cantidad || 0) + (Number(dep.cantidad) || 0), unidad: dep.unidad || '', texto: dep.texto, at: nuevo ? dep.at : prev.at, por: nuevo ? (dep.por || '') : prev.por };
    }
    const sku = normCode(fila.sku);
    const stockCb = cb.get(sku) || null;
    const price = prices.get(sku) || null;
    return {
      sku, nombre: fila.nombre || '', nombreCatalogo: fila.nombreCatalogo || '', grupo, um: fila.um || '', presentacion: fila.presentacion || '',
      vd: slots.vd, mdq: slots.mdq, otro: slots.otro,
      contabilium: stockCb?.total ?? null,
      costoUsd: price?.cost?.usd ?? null,
      precioUsd: price?.minorista?.usd ?? null,
      precioArs: price?.contabilium?.ars ?? null,
      repuesto: fila.repuesto ?? null,
      minimo: fila.minimo ?? null, total: fila.total ?? 0, bajo: Boolean(fila.bajo), contado: Boolean(fila.contado),
    };
  };
  return [...tambores.map((f) => row(f, 'Tambor')), ...maquinas.map((f) => row(f, 'Máquina'))];
}

/** 4/12: valor de una tarjeta de antigüedad. Manda la moneda que tiene saldo: con solo pesos, los pesos van grandes
 *  (antes salía «USD 0,00» en grande, en rojo, y los pesos chiquitos). Con las dos, dólares arriba y pesos abajo. */
export function agingKpiValue(usd = 0, ars = 0) {
  const u = Number(usd) || 0; const a = Number(ars) || 0;
  if (u && a) return { main: ["USD", u], sub: ["ARS", a], has: true };
  if (a) return { main: ["ARS", a], sub: null, has: true };
  if (u) return { main: ["USD", u], sub: null, has: true };
  return { main: null, sub: null, has: false };
}
