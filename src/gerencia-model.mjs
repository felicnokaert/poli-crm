// Gerencia v2 (02/12, Felipe: «lo más resumido posible, números, a prueba de vagos», para Juan y David).
// Lógica pura de las pestañas de Gerencia: períodos para comparar, vendedores que son usuarios de la app, saldos por
// antigüedad, efectividad del equipo y el CSV del reporte general. Las pantallas están en Gerencia*.jsx.
import { isInternalTaxLine } from './tax-lines.mjs';
import { isDraftComprobante } from './contabilium-draft.mjs';
import { currencyOf, kindOf } from './billing-view.mjs';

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

export const CANAL_LABEL = { ml: 'Mercado Libre', directo: 'Directa' };
const COMPANY_NAME = { POLIPLAST: 'Poliplast', FOAMFACTORY: 'Foam Factory', COMARG: 'Comarg', POLIOCHO: 'Poliocho' };

/** Ventas por empresa y canal, y por producto. Mismo criterio que sellerStats: sin borradores ni impuesto interno,
 *  la COT es venta y las notas de crédito restan. comprobantes/items: lo que devuelve loadSellerStats. */
export function salesBreakdown({ comprobantes = [], items = [] } = {}) {
  const linesOf = new Map();
  for (const item of items) {
    if (isInternalTaxLine(item)) continue;
    const key = `${item.company}|${item.comprobante_id}`;
    if (!linesOf.has(key)) linesOf.set(key, []);
    linesOf.get(key).push(item);
  }
  const canal = new Map(); const product = new Map();
  const add = (map, key, label, usd, ars) => {
    const entry = map.get(key) || { label, usd: 0, ars: 0 };
    entry.usd += usd; entry.ars += ars; map.set(key, entry);
  };
  let usd = 0; let ars = 0;
  for (const comp of comprobantes) {
    if (isDraftComprobante(comp)) continue;
    const lines = linesOf.get(`${comp.company}|${comp.id}`) || [];
    const company = COMPANY_NAME[comp.company] || comp.company || '—';
    if (!lines.length) {
      const kind = kindOf(comp.tipo);
      if (kind === 'otros') continue;
      const total = (kind === 'creditos' ? -1 : 1) * Math.abs(Number(comp.total) || 0);
      ars += total;
      add(canal, `${comp.company}|sin-detalle`, `${company} · sin detalle`, 0, total);
      continue;
    }
    for (const line of lines) {
      const sign = Number(line.signo) || 1;
      const lineUsd = sign * (Number(line.neto_usd) || 0);
      const lineArs = sign * (Number(line.neto) || 0) * (String(line.moneda || '').toUpperCase() === 'USD' ? (Number(line.tc) || 1) : 1);
      usd += lineUsd; ars += lineArs;
      const c = line.canal === 'ml' ? 'ml' : 'directo';
      add(canal, `${comp.company}|${c}`, `${company} · ${CANAL_LABEL[c]}`, lineUsd, lineArs);
      const code = String(line.codigo || '').trim().toUpperCase();
      add(product, code || `sin-codigo|${line.nombre}`, code ? `${line.nombre || code} (${code})` : (line.nombre || 'Sin código'), lineUsd, lineArs);
    }
  }
  return { canal, product, total: { usd, ars } };
}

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

/** Filas de sellerStats → una por usuario de la app (con su nombre) y el resto junto en «Otros». */
export function groupSellerRows(rows = [], users = new Map()) {
  const byUser = new Map();
  const others = { id: 'otros', name: 'Otros', usd: 0, ars: 0, comprobantes: 0, clients: 0, units: 0, withoutLines: 0, others: [], last: true };
  for (const row of rows) {
    const user = users.get(String(row.id));
    const target = user ? (byUser.get(user.email) || byUser.set(user.email, { id: user.email, email: user.email, name: user.name, usd: 0, ars: 0, comprobantes: 0, clients: 0, units: 0, withoutLines: 0 }).get(user.email)) : others;
    target.usd += Number(row.usd) || 0;
    target.ars += Number(row.ars) || 0;
    target.comprobantes += Number(row.comprobantes) || 0;
    target.clients += Number(row.clients) || 0;
    target.units += Number(row.units) || 0;
    target.withoutLines += Number(row.withoutLines) || 0;
    if (!user) others.others.push(row.name);
  }
  const round = (n) => Math.round(n * 100) / 100;
  const finish = (entry) => ({ ...entry, usd: round(entry.usd), ars: round(entry.ars), ticketUsd: entry.comprobantes ? round(entry.usd / entry.comprobantes) : 0 });
  const out = [...byUser.values()].map(finish).sort((a, b) => b.usd - a.usd || b.ars - a.ars);
  if (others.comprobantes) out.push(finish(others));
  return out;
}

/** Mapa para comparar: clave = usuario o «otros». */
export const sellerMap = (grouped = []) => new Map(grouped.map((row) => [row.id, { label: row.name, usd: row.usd, ars: row.ars, last: row.id === 'otros' }]));

// ── Saldos de clientes ────────────────────────────────────────────────────────────────────────────────────────
export const AGING_BUCKETS = [['b30', '0 a 30 días'], ['b60', '31 a 60 días'], ['mas', 'Más de 60 días']];
const bucketOf = (days) => (days <= 30 ? 'b30' : days <= 60 ? 'b60' : 'mas');
const daysSince = (iso, today) => (iso ? Math.max(0, Math.round((Date.parse(`${today}T12:00:00Z`) - Date.parse(`${String(iso).slice(0, 10)}T12:00:00Z`)) / 86400000)) : 0);

/** Comprobantes con saldo (contabilium_comprobantes) → lo que nos deben (facturas, notas de débito y COT con saldo del
 *  mismo signo que el comprobante) por antigüedad, y lo que está a favor de los clientes (notas de crédito sin usar y
 *  pagos de más). Se suma por moneda; nunca se mezclan pesos con dólares. */
export function saldosResumen(rows = [], today) {
  const empty = () => ({ total: 0, b30: 0, b60: 0, mas: 0, clientes: 0, comprobantes: 0 });
  const deben = { ARS: empty(), USD: empty() };
  const favor = { ARS: { total: 0, clientes: 0, comprobantes: 0 }, USD: { total: 0, clientes: 0, comprobantes: 0 } };
  const clientsDebt = new Map(); const clientsFavor = new Map();
  const empresas = new Map();
  for (const row of rows) {
    if (isDraftComprobante(row)) continue;
    const saldo = Number(row.saldo) || 0;
    if (Math.abs(saldo) <= 0.5) continue;
    const kind = kindOf(row.tipo);
    const total = Number(row.total);
    const sameSign = !Number.isFinite(total) || total === 0 || Math.sign(total) === Math.sign(saldo);
    const currency = currencyOf(row.moneda);
    const clientKey = `${row.company}|${row.cliente_id || row.cliente}|${currency}`;
    if (kind === 'creditos') {
      if (!sameSign) continue; // nota de crédito con saldo del otro signo: no se sabe qué es, no se cuenta
      favor[currency].total += Math.abs(saldo); favor[currency].comprobantes += 1;
      const entry = clientsFavor.get(clientKey) || { cliente: row.cliente || 'Sin nombre', company: row.company, currency, saldo: 0 };
      entry.saldo += Math.abs(saldo); clientsFavor.set(clientKey, entry);
      continue;
    }
    if (kind === 'otros') continue;
    if (!sameSign || saldo < 0) { // pagó de más
      favor[currency].total += Math.abs(saldo); favor[currency].comprobantes += 1;
      const entry = clientsFavor.get(clientKey) || { cliente: row.cliente || 'Sin nombre', company: row.company, currency, saldo: 0 };
      entry.saldo += Math.abs(saldo); clientsFavor.set(clientKey, entry);
      continue;
    }
    const days = daysSince(row.fecha, today);
    const bucket = bucketOf(days);
    const d = deben[currency];
    d.total += saldo; d[bucket] += saldo; d.comprobantes += 1;
    const entry = clientsDebt.get(clientKey) || { cliente: row.cliente || 'Sin nombre', company: row.company, currency, saldo: 0, days: 0, cot: 0 };
    entry.saldo += saldo; entry.days = Math.max(entry.days, days); if (kind === 'cotizaciones') entry.cot += saldo;
    clientsDebt.set(clientKey, entry);
    const emp = empresas.get(row.company) || { company: row.company, ARS: 0, USD: 0, cot: 0 };
    emp[currency] += saldo; if (kind === 'cotizaciones') emp.cot += saldo;
    empresas.set(row.company, emp);
  }
  for (const [currency, bucket] of Object.entries(deben)) bucket.clientes = [...clientsDebt.values()].filter((row) => row.currency === currency).length;
  for (const [currency, bucket] of Object.entries(favor)) bucket.clientes = [...clientsFavor.values()].filter((row) => row.currency === currency).length;
  const weight = (row) => (row.currency === 'USD' ? row.saldo * 1500 : row.saldo);
  return {
    deben, favor,
    empresas: [...empresas.values()].sort((a, b) => b.ARS - a.ARS),
    deudores: [...clientsDebt.values()].sort((a, b) => weight(b) - weight(a)),
    aFavor: [...clientsFavor.values()].sort((a, b) => weight(b) - weight(a)),
  };
}

// ── Tesorería y cuentas de terceros (MASTIN, SERCOB) ──────────────────────────────────────────────────────────
export const TERCEROS = ['MASTIN', 'SERCOB'];
export const isPromo = (caja = {}) => /promo/i.test(`${caja.nombre || ''} ${caja.tipo || ''}`);

/** Cajas de PoliRecibos (API v1 /cajas) → por empresa (sin terceros), MASTIN junto, SERCOB y la cuenta promo. */
export function tesoreria(cajas = []) {
  const sumBy = (list) => list.reduce((acc, caja) => { const cur = caja.moneda === 'USD' ? 'USD' : 'ARS'; acc[cur] += Number(caja.saldo) || 0; return acc; }, { ARS: 0, USD: 0 });
  const last = (list) => list.reduce((max, caja) => (caja.ultimo_movimiento && caja.ultimo_movimiento > max ? caja.ultimo_movimiento : max), '');
  const empresas = new Map();
  const mastin = []; const sercob = []; const promo = [];
  for (const caja of cajas) {
    const empresa = String(caja.empresa || '').toUpperCase();
    if (isPromo(caja)) promo.push(caja);
    if (empresa === 'MASTIN') { mastin.push(caja); continue; }
    if (empresa === 'SERCOB') { sercob.push(caja); continue; }
    const key = empresa || 'SIN EMPRESA';
    if (!empresas.has(key)) empresas.set(key, []);
    empresas.get(key).push(caja);
  }
  const block = (list) => ({ cajas: [...list].sort((a, b) => String(a.tipo).localeCompare(String(b.tipo)) || String(a.nombre).localeCompare(String(b.nombre), 'es')), total: sumBy(list), ultimo: last(list) });
  const byCompany = [...empresas.entries()].map(([empresa, list]) => ({ empresa, ...block(list) })).sort((a, b) => a.empresa.localeCompare(b.empresa));
  return { empresas: byCompany, total: sumBy(cajas.filter((caja) => !TERCEROS.includes(String(caja.empresa || '').toUpperCase()))), mastin: block(mastin), sercob: block(sercob), promo: block(promo) };
}

// ── Equipo ────────────────────────────────────────────────────────────────────────────────────────────────────
const units = (scan) => (scan.lineas || []).reduce((sum, line) => sum + (Number(line.qty) || 0), 0);

/** Preparadores: envíos escaneados (sin cancelados) y reclamos que fueron del depósito (mal preparado / embalaje).
 *  reclamos: [{ preparo, responsable }] ya diagnosticados. Efectividad = envíos sin reclamo ÷ envíos. */
export function preparadoresStats(scans = [], reclamos = [], nameOf = (n) => n) {
  const map = new Map();
  const get = (raw) => { const name = nameOf(raw) || raw || 'Sin nombre'; const key = plain(name); if (!map.has(key)) map.set(key, { nombre: name, envios: 0, unidades: 0, reclamos: 0 }); return map.get(key); };
  for (const scan of scans) {
    if (scan.estado === 'cancelado') continue;
    const row = get(scan.por || '');
    row.envios += 1; row.unidades += units(scan);
  }
  for (const reclamo of reclamos) {
    if (reclamo.responsable !== 'preparador' || !reclamo.preparo) continue;
    get(reclamo.preparo).reclamos += 1;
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
  if (!cajas.length) rows.push(['(PoliRecibos todavía no tiene cajas cargadas)']);
  if (saldos) {
    rows.push([], ['SALDOS DE CLIENTES (Contabilium)'], ['Empresa', 'Nos deben en pesos', 'Nos deben en dólares', 'De eso, ventas sin factura (COT)']);
    for (const emp of saldos.empresas) rows.push([emp.company, emp.ARS, emp.USD, emp.cot]);
    rows.push([], ['Antigüedad', 'Pesos', 'Dólares']);
    for (const [key, label] of AGING_BUCKETS) rows.push([label, saldos.deben.ARS[key], saldos.deben.USD[key]]);
    rows.push(['A favor de los clientes', saldos.favor.ARS.total, saldos.favor.USD.total]);
    rows.push([], ['DEUDORES', 'Empresa', 'Moneda', 'Saldo', 'Días del más viejo']);
    for (const row of saldos.deudores) rows.push([row.cliente, row.company, row.currency, row.saldo, row.days]);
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
      slots[slot] = { cantidad: (slots[slot]?.cantidad || 0) + (Number(dep.cantidad) || 0), unidad: dep.unidad || '', texto: dep.texto, at: dep.at };
    }
    const sku = normCode(fila.sku);
    const stockCb = cb.get(sku) || null;
    const price = prices.get(sku) || null;
    return {
      sku, nombre: fila.nombre || '', grupo, um: fila.um || '', presentacion: fila.presentacion || '',
      vd: slots.vd, mdq: slots.mdq, otro: slots.otro,
      contabilium: stockCb?.total ?? null,
      costoUsd: price?.cost?.usd ?? null,
      precioUsd: price?.minorista?.usd ?? null,
      precioArs: price?.contabilium?.ars ?? null,
      minimo: fila.minimo ?? null, total: fila.total ?? 0, bajo: Boolean(fila.bajo), contado: Boolean(fila.contado),
    };
  };
  return [...tambores.map((f) => row(f, 'Tambor')), ...maquinas.map((f) => row(f, 'Máquina'))];
}
