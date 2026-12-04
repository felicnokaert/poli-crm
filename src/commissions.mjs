// Comisiones (3/12, Felipe: «Si una factura no está paga y se vendió en noviembre, no se le abona al vendedor y queda
// pendiente para el siguiente período; hasta que la factura no esté abonada no se paga la comisión»).
// Lógica pura (sin red): esquema de cada persona, liquidación del mes, arrastre y exportación. La pantalla es
// src/Comisiones.jsx y la lectura src/commissions-data.js. Tablas: supabase/migrations/20261203_comisiones.sql.
//
// Reglas:
// - Base = venta neta SIN IVA en USD de los renglones de Contabilium (contabilium_items.neto_usd × signo): FC, ND y COT
//   suman, NC y NCT restan; sin el renglón «IMPUESTO INTERNO» ni lo que no es venta (flete, envío, intereses,
//   percepción…). La mano de obra y los servicios SÍ cuentan, salvo que el esquema diga excluir_servicios.
// - Cobrado = el comprobante tiene saldo 0 en Contabilium (tolerancia: 0,1 % del total o 50 centavos). Una nota de
//   crédito sigue la misma regla: aplicada (saldo 0) resta ya; sin aplicar queda pendiente junto con su factura.
// - Lo que se paga en el mes = comisión de lo cobrado del mes + lo cobrado de meses anteriores que estaba pendiente y
//   nunca se pagó (arrastre). Lo no cobrado queda para el mes siguiente. «Cobrado» es al momento de calcular.
// - Piso (opcional): si la base facturada de un mes no llega al piso, ese mes no comisiona (como el piso de Ventas).
import { isInternalTaxLine } from './tax-lines.mjs';
import { isDraftComprobante } from './contabilium-draft.mjs';

export const SCHEME_TYPES = [['ventas', 'Por ventas cobradas'], ['fijo', 'Monto fijo'], ['productividad', 'Productividad (a mano)']];
export const RULE_FIELDS = [['empresa', 'Empresa (unidad de negocio)'], ['rubro', 'Familia (rubro)'], ['canal', 'Canal']];
export const CHANNELS = [['directo', 'Directo'], ['ml', 'Mercado Libre'], ['shopify', 'Shopify']];
export const STALE_DAYS = 3;
// 4/12 (Felipe): quién NO es comercial (no comisiona por ventas ni cuenta como vendedor): Nahuel (27102, administración)
// y Francisco (18003, factura POLIOCHO 0003). Lo usan Comisiones y Gerencia (DEFAULT_SELLER_OVERRIDES).
export const NO_COMERCIALES = new Set(['27102', '18003']);
/** ¿El esquema es de un comercial? Los de «Por ventas» de quien no es comercial no se muestran en Ventas → Comisiones. */
/** 4/12 (Felipe: «que en la vista del vendedor se vea qué % de lo que vendió ya está cobrado»): cobrado del mes ÷
 *  facturado del mes (null sin facturado). */
export const cobradoPct = (totals = {}) => (Number(totals.facturado) > 0 ? Math.min(100, Math.round((Math.max(0, Number(totals.cobradoMes) || 0) / Number(totals.facturado)) * 100)) : null);
export const isCommercialScheme = (scheme = {}) => scheme.tipo !== 'ventas' || !(scheme.vendedores || []).length || (scheme.vendedores || []).some((id) => !NO_COMERCIALES.has(String(id)));
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
// Renglones que no son venta (no comisionan nunca) y servicios (comisionan salvo excluir_servicios).
const NOT_SALE = /\b(impuesto|imp\.? ?interno|percepcion|percepciones|retencion|retenciones|interes|intereses|recargo|recargos|flete|fletes|envio|envios|cheque|redondeo|gasto|gastos)\b/;
const SERVICE = /\b(mano de obra|servicio|servicios|aplicacion|aplicado|instalacion)\b/;
export const isNotSaleLine = (line = {}) => isInternalTaxLine(line) || NOT_SALE.test(plain(line.nombre)) || /^\d*-?ENVIO$/i.test(String(line.codigo || '').trim());
export const isServiceLine = (line = {}) => SERVICE.test(plain(line.nombre)) || String(line.codigo || '').trim().toUpperCase() === 'MO';
const CREDIT = /^NC|NOTA.?DE.?CR/i;

const num = (value, fallback = 0) => { const n = Number(value); return Number.isFinite(n) ? n : fallback; };
const round2 = (value) => Math.round(value * 100) / 100;
const plain = (text = '') => String(text).normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase();

export const monthOf = (day = '') => String(day || '').slice(0, 7);
export function monthBounds(month) {
  const [year, mm] = month.split('-').map(Number);
  const last = new Date(Date.UTC(year, mm, 0)).getUTCDate();
  return { from: `${month}-01`, to: `${month}-${String(last).padStart(2, '0')}` };
}
export function previousMonth(month) {
  const [year, mm] = month.split('-').map(Number);
  return mm === 1 ? `${year - 1}-12` : `${year}-${String(mm - 1).padStart(2, '0')}`;
}
/** Últimos n meses cerrados o en curso, del más nuevo al más viejo (para el selector). */
export function recentMonths(today, count = 12) {
  const out = [];
  let month = monthOf(today);
  for (let i = 0; i < count; i += 1) { out.push(month); month = previousMonth(month); }
  return out;
}
const MONTH_NAMES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
export const monthLabel = (month = '') => (MONTH.test(month) ? `${MONTH_NAMES[Number(month.slice(5)) - 1]} ${month.slice(0, 4)}` : month);

/** Esquema limpio (lo que viene de la base o del formulario). */
export function normalizeScheme(input = {}) {
  const source = input && typeof input === 'object' ? input : {};
  const pctOf = (value) => Math.min(100, Math.max(0, num(String(value ?? '').replace(',', '.'))));
  const rules = (Array.isArray(source.reglas) ? source.reglas : [])
    .filter((rule) => rule && RULE_FIELDS.some(([id]) => id === rule.campo) && String(rule.valor || '').trim())
    .map((rule) => ({ campo: rule.campo, valor: String(rule.valor).trim(), pct: pctOf(rule.pct) }));
  return {
    persona: String(source.persona || '').trim().toLowerCase(),
    nombre: String(source.nombre || '').trim(),
    tipo: SCHEME_TYPES.some(([id]) => id === source.tipo) ? source.tipo : 'ventas',
    vendedores: [...new Set((Array.isArray(source.vendedores) ? source.vendedores : []).map((id) => String(id).replace(/\D/g, '')).filter(Boolean))],
    pct: pctOf(source.pct),
    reglas: rules,
    excluir_canales: (Array.isArray(source.excluir_canales) ? source.excluir_canales : []).filter((id) => CHANNELS.some(([c]) => c === id)),
    excluir_servicios: Boolean(source.excluir_servicios),
    // Clientes que no comisionan (empresas del grupo, MAS TIN…): parte del nombre, sin acentos ni mayúsculas.
    excluir_clientes: [...new Set((Array.isArray(source.excluir_clientes) ? source.excluir_clientes : String(source.excluir_clientes || '').split(/[,\n]/)).map((name) => String(name).trim()).filter(Boolean))].slice(0, 50),
    piso_usd: Math.max(0, num(source.piso_usd)),
    monto_fijo_usd: Math.max(0, num(source.monto_fijo_usd)),
    desde: MONTH.test(String(source.desde || '')) ? source.desde : '2026-11',
    activo: source.activo !== false,
    ver_propio: Boolean(source.ver_propio),
    nota: String(source.nota || '').slice(0, 500),
  };
}

/**
 * Esquemas de partida (sin guardar): uno por vendedor de Contabilium con nombre, 0 % (gerencia completa el %).
 * names/emails: crm_system_status 'contabilium-vendedores'. La clave es el mail o «cb:<IDVendedor>» (como Gerencia v3).
 */
export function defaultSchemes(names = {}, emails = {}) {
  return Object.entries(names)
    .filter(([id]) => /^\d+$/.test(id) && id !== '0')
    .map(([id, name]) => normalizeScheme({ persona: emails[id] || `cb:${id}`, nombre: name, tipo: 'ventas', vendedores: [id], pct: 0 }))
    .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
}

/** Une los guardados con los de partida (los guardados mandan). */
export function mergeSchemes(saved = [], defaults = []) {
  const map = new Map(defaults.map((scheme) => [scheme.persona, scheme]));
  for (const row of saved) { const scheme = normalizeScheme(row); if (scheme.persona) map.set(scheme.persona, { ...scheme, saved: true }); }
  return [...map.values()].sort((a, b) => (b.activo - a.activo) || a.nombre.localeCompare(b.nombre, 'es'));
}

export const canalOf = (comp = {}, line = {}) => (comp.canal === 'ml' || line.canal === 'ml' ? 'ml' : /shopify/i.test(String(comp.origen || '')) ? 'shopify' : 'directo');

/** % de un renglón: la primera regla que coincide; si no, el % general. */
export function lineRate(scheme, { company = '', rubro = '', canal = '' } = {}) {
  const values = { empresa: plain(company), rubro: plain(rubro), canal: plain(canal) };
  const hit = scheme.reglas.find((rule) => values[rule.campo] === plain(rule.valor));
  return hit ? hit.pct : scheme.pct;
}

/** Estado de cobro de un comprobante según su saldo. */
export function paymentState(comp = {}) {
  const total = Math.abs(num(comp.total));
  if (comp.saldo === null || comp.saldo === undefined || comp.saldo === '') return { state: 'pendiente', paidPct: 0, noSaldo: true };
  const saldo = Math.abs(num(comp.saldo));
  const tolerance = Math.max(0.5, total * 0.001);
  if (saldo <= tolerance) return { state: 'cobrado', paidPct: 100 };
  if (total > 0 && saldo < total) return { state: 'parcial', paidPct: Math.round((1 - saldo / total) * 100) };
  return { state: 'pendiente', paidPct: 0 };
}

export function isStale(comp = {}, now = Date.now()) {
  const at = Date.parse(comp.synced_at || '');
  return !Number.isFinite(at) || now - at > STALE_DAYS * 86400000;
}

const keyOf = (comp) => `${comp.company}|${comp.id}`;

/**
 * Liquidación de una persona para un mes.
 * comprobantes: [{ company, id, tipo, numero, fecha, cliente, total, saldo, synced_at, vendedor, origen }] (desde el
 *   mes «desde» del esquema hasta el fin del período; los de otros vendedores se ignoran).
 * items: [{ company, comprobante_id, codigo, nombre, signo, neto_usd, rubro, canal }]
 * paid: Set de «empresa|id» ya pagados en liquidaciones aprobadas anteriores (no se vuelven a pagar).
 * productividad: USD cargados a mano para este mes (operarios y administración).
 */
export function liquidate({ scheme: schemeInput, period, comprobantes = [], items = [], paid = new Set(), productividad = 0, now = Date.now() } = {}) {
  const scheme = normalizeScheme(schemeInput);
  const { from, to } = monthBounds(period);
  const start = `${scheme.desde}-01`;
  const sellers = new Set(scheme.vendedores);
  const fixed = scheme.monto_fijo_usd;
  const manual = scheme.tipo === 'productividad' ? Math.max(0, num(productividad)) : 0;
  const empty = { scheme, period, lines: [], pending: [], noLines: [], totals: { facturado: 0, cobradoMes: 0, pendienteMes: 0, arrastre: 0, comisionMes: 0, comisionArrastre: 0, comisionPendiente: 0, fijo: fixed, productividad: manual, aPagar: round2(fixed + manual), stale: 0, comprobantes: 0 }, floorMonths: {} };
  if (scheme.tipo !== 'ventas' || !sellers.size || !MONTH.test(period) || period < scheme.desde) return empty;

  const linesOf = new Map();
  for (const item of items) {
    if (isNotSaleLine(item) || (scheme.excluir_servicios && isServiceLine(item))) continue;
    const key = `${item.company}|${item.comprobante_id}`;
    if (!linesOf.has(key)) linesOf.set(key, []);
    linesOf.get(key).push(item);
  }

  const excludedClients = scheme.excluir_clientes.map(plain);
  const rows = [];
  const noLines = [];
  const facturadoByMonth = {};
  for (const comp of comprobantes) {
    const day = String(comp.fecha || '').slice(0, 10);
    if (!day || day < start || day > to) continue;
    if (!sellers.has(String(comp.vendedor ?? '').replace(/\D/g, ''))) continue;
    if (isDraftComprobante(comp)) continue;
    if (excludedClients.length && excludedClients.some((name) => plain(comp.cliente).includes(name))) continue;
    const lines = linesOf.get(keyOf(comp));
    if (!lines) {
      if (/^(F|COT|ND|NC)/i.test(String(comp.tipo || ''))) noLines.push({ company: comp.company, id: comp.id, tipo: comp.tipo, numero: comp.numero, fecha: day, cliente: comp.cliente || '' });
      continue;
    }
    let base = 0; let commission = 0;
    for (const line of lines) {
      const canal = canalOf(comp, line);
      if (scheme.excluir_canales.includes(canal)) continue;
      const value = (num(line.signo, 1) || 1) * num(line.neto_usd);
      base += value;
      commission += value * lineRate(scheme, { company: comp.company, rubro: line.rubro, canal }) / 100;
    }
    if (Math.abs(base) < 0.005) continue;
    const month = monthOf(day);
    facturadoByMonth[month] = (facturadoByMonth[month] || 0) + base;
    const pay = paymentState(comp);
    rows.push({
      key: keyOf(comp), company: comp.company, id: String(comp.id), tipo: comp.tipo || '', numero: comp.numero || '', fecha: day, cliente: comp.cliente || '',
      credit: CREDIT.test(String(comp.tipo || '')), base: round2(base), comision: round2(commission), month,
      origen: day >= from ? 'mes' : 'arrastre', ...pay, saldo: comp.saldo === null || comp.saldo === undefined ? null : num(comp.saldo),
      syncedAt: comp.synced_at || null, stale: pay.state !== 'cobrado' && isStale(comp, now), alreadyPaid: paid.has(keyOf(comp)),
    });
  }

  const floorMonths = {};
  for (const [month, total] of Object.entries(facturadoByMonth)) floorMonths[month] = { facturado: round2(total), alcanzado: !scheme.piso_usd || total >= scheme.piso_usd };
  const lines = []; const pending = [];
  const totals = { ...empty.totals };
  for (const row of rows.sort((a, b) => a.fecha.localeCompare(b.fecha) || a.numero.localeCompare(b.numero))) {
    const floorOk = floorMonths[row.month]?.alcanzado !== false;
    const line = { ...row, floorOk, comision: floorOk ? row.comision : 0 };
    if (row.origen === 'mes') {
      totals.facturado += row.base;
      totals.comprobantes += 1;
    }
    if (row.alreadyPaid) continue; // ya se pagó en un mes anterior
    if (row.state === 'cobrado') {
      line.estado = 'paga';
      lines.push(line);
      if (row.origen === 'mes') { totals.cobradoMes += row.base; totals.comisionMes += line.comision; } else { totals.arrastre += row.base; totals.comisionArrastre += line.comision; }
    } else {
      line.estado = 'pendiente';
      pending.push(line);
      if (row.origen === 'mes') totals.pendienteMes += row.base;
      totals.comisionPendiente += line.comision;
      if (row.stale) totals.stale += 1;
    }
  }
  for (const key of ['facturado', 'cobradoMes', 'pendienteMes', 'arrastre', 'comisionMes', 'comisionArrastre', 'comisionPendiente']) totals[key] = round2(totals[key]);
  totals.aPagar = round2(totals.comisionMes + totals.comisionArrastre + fixed + manual);
  return { scheme, period, lines, pending, noLines, totals, floorMonths };
}

/** «empresa|id» ya pagados a esta persona (líneas 'paga' de liquidaciones vigentes de meses anteriores al período). */
export function paidKeys(lineas = [], liquidaciones = [], persona, period) {
  const valid = new Set(liquidaciones.filter((liq) => liq.persona === persona && liq.estado !== 'anulada' && liq.periodo < period).map((liq) => liq.id));
  return new Set(lineas.filter((line) => line.estado === 'paga' && valid.has(line.liquidacion_id)).map((line) => `${line.company}|${line.comprobante_id}`));
}

/** Filas para guardar al aprobar (comision_lineas, sin liquidacion_id). */
export function frozenLines(result, persona) {
  const pick = (line) => ({ persona, periodo: result.period, company: line.company, comprobante_id: line.id, tipo: line.tipo, numero: line.numero, fecha: line.fecha, cliente: String(line.cliente || '').slice(0, 200), base_usd: line.base, comision_usd: line.comision, estado: line.estado, origen: line.origen, saldo: line.saldo, saldo_leido_at: line.syncedAt });
  return [...result.lines.map(pick), ...result.pending.map(pick)];
}

/** Resumen congelado de la liquidación (va en comision_liquidaciones.resumen). */
export function frozenSummary(result) {
  const { scheme, totals } = result;
  return {
    esquema: { tipo: scheme.tipo, pct: scheme.pct, reglas: scheme.reglas, excluir_canales: scheme.excluir_canales, excluir_servicios: scheme.excluir_servicios, excluir_clientes: scheme.excluir_clientes, piso_usd: scheme.piso_usd, monto_fijo_usd: scheme.monto_fijo_usd, vendedores: scheme.vendedores, desde: scheme.desde },
    totales: totals,
    sin_renglones: result.noLines.length,
    sin_verificar: totals.stale,
  };
}

const csvCell = (value) => { const text = String(value ?? ''); return /[";\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text; };
const decimal = (value) => (value === null || value === undefined || value === '' ? '' : String(round2(num(value))).replace('.', ','));
const STATE_TEXT = { cobrado: 'Cobrado', parcial: 'Cobro parcial', pendiente: 'Pendiente' };

/** CSV (separado por «;», decimales con coma) con el detalle para explicarle a la persona. */
export function liquidationCsv(result, nombre = '') {
  const header = ['Persona', 'Mes', 'Se paga ahora', 'Origen', 'Empresa', 'Tipo', 'Número', 'Fecha', 'Cliente', 'Base USD sin IVA', 'Comisión USD', 'Estado del cobro', 'Saldo', 'Saldo sin verificar'];
  const rows = [...result.lines, ...result.pending].map((line) => [nombre, result.period, line.estado === 'paga' ? 'Sí' : 'No (queda pendiente)', line.origen === 'mes' ? 'Del mes' : `Arrastre de ${line.month}`, line.company, line.tipo, line.numero, line.fecha, line.cliente, decimal(line.base), decimal(line.comision), STATE_TEXT[line.state] || line.state, decimal(line.saldo), line.stale ? 'Sí' : '']);
  const t = result.totals;
  rows.push([]);
  rows.push([nombre, result.period, 'TOTAL A PAGAR', '', '', '', '', '', '', '', decimal(t.aPagar)]);
  if (t.fijo) rows.push([nombre, result.period, 'Monto fijo', '', '', '', '', '', '', '', decimal(t.fijo)]);
  if (t.productividad) rows.push([nombre, result.period, 'Productividad', '', '', '', '', '', '', '', decimal(t.productividad)]);
  rows.push([nombre, result.period, 'Comisión que queda pendiente', '', '', '', '', '', '', '', decimal(t.comisionPendiente)]);
  return [header, ...rows].map((row) => row.map(csvCell).join(';')).join('\n');
}

/** Resumen de todas las personas del mes: CSV «a pagar» para Tesorería/RRHH. */
export function payrollCsv(rows = [], period) {
  const header = ['Mes', 'Persona', 'Esquema', 'Facturado USD', 'Cobrado del mes USD', 'Arrastre cobrado USD', 'Pendiente USD', 'A pagar USD', 'Comisión pendiente USD', 'Estado'];
  return [header, ...rows.map((row) => [period, row.nombre, row.tipo, decimal(row.totals.facturado), decimal(row.totals.cobradoMes), decimal(row.totals.arrastre), decimal(row.totals.pendienteMes), decimal(row.totals.aPagar), decimal(row.totals.comisionPendiente), row.estado || 'sin aprobar'])]
    .map((row) => row.map(csvCell).join(';')).join('\n');
}

/** Historial por persona: qué se pagó cada mes y qué quedó pendiente (liquidaciones vigentes). */
export function historyRows(liquidaciones = []) {
  return liquidaciones
    .filter((liq) => liq.estado !== 'anulada')
    .map((liq) => ({ id: liq.id, periodo: liq.periodo, persona: liq.persona, nombre: liq.nombre || liq.persona, estado: liq.estado, monto: num(liq.monto_usd), pendiente: num(liq.pendiente_usd), aprobadaPor: liq.aprobada_por || '', aprobadaAt: liq.aprobada_at || '', pagadaPor: liq.pagada_por || '', pagadaAt: liq.pagada_at || '' }))
    .sort((a, b) => b.periodo.localeCompare(a.periodo) || a.nombre.localeCompare(b.nombre, 'es'));
}
