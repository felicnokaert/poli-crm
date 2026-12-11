
import { arToday } from './ar-date.mjs';export const SALES_UNITS = {
  Poliplast: { rate: 0.03, invoicePoints: ['0006', '0011', '0013', '0016'] },
  Poliocho: { rate: 0.01, invoicePoints: ['0003'] },
};

// Las unidades de negocio las carga cada usuario en Ventas > Configuración
// (CUIT, razón social, nombre fantasía, comisión y puntos de venta). El
// formulario guarda la comisión como porcentaje (ej: 3).
// Convierte la lista editable de unidades a la forma {nombre: {rate, invoicePoints}}
// que usan saleCommission/normalizedSale. Los workspaces creados antes de
// incorporar esta configuracion llegan con una lista vacia: en ese caso deben
// seguir pudiendo registrar ventas con las dos unidades historicas.
// Invierte el mapa de unidades a {puntoDeVenta: nombreDeUnidad} para que el
// importador de PDF pueda reconocer una unidad de negocio nueva sin tener
// que hardcodear su punto de venta en invoice-parser.mjs.
export function pointOfSaleMapFrom(units = {}) {
  const map = {};
  for (const [name, unit] of Object.entries(units)) {
    for (const point of unit?.invoicePoints || []) {
      if (point) map[point] = name;
    }
  }
  return map;
}

// {CUIT sin guiones: nombre de unidad}, para reconocer la unidad de una factura cuyo punto de venta todavía no está cargado.
export function unitByCuitFrom(businessUnits) {
  const map = {};
  for (const unit of Array.isArray(businessUnits) ? businessUnits : []) {
    const digits = String(unit?.cuit || '').replace(/\D/g, '');
    if (unit?.name && digits.length === 11) map[digits] = unit.name;
  }
  return map;
}

export function pointRatesFrom(pointRates) {
  const map = {};
  for (const [point, value] of Object.entries(pointRates && typeof pointRates === 'object' ? pointRates : {})) {
    if (value === '' || value === null || value === undefined) continue;
    const pct = Number(value);
    if (point && Number.isFinite(pct) && pct >= 0) map[point] = pct / 100;
  }
  return map;
}

export function unitsMapFrom(businessUnits) {
  // Cada usuario define sus propias unidades: una cuenta nueva arranca sin
  // ninguna (antes heredaba Poliplast y Poliocho, que son de Felipe).
  const source = Array.isArray(businessUnits) ? businessUnits : [];
  const map = {};
  for (const unit of source) {
    if (!unit?.name) continue;
    map[unit.name] = {
      rate: (Number(unit.ratePct) || 0) / 100,
      invoicePoints: unit.invoicePoints?.length ? unit.invoicePoints : [''],
      // Comisión propia de un punto de venta (ej. Poliocho: 0003 al 1 % y 0008 al 3 %). Se guarda en porcentaje y acá pasa a fracción.
      pointRates: pointRatesFrom(unit.pointRates),
    };
  }
  return map;
}

// Felipe cobra en pesos. Si la factura vino en dólares, la comisión se
// calcula sobre el equivalente en pesos usando el tipo de cambio de la
// propia factura, no sobre el importe en dólares directamente.
export function netAmountInArs(sale) {
  const netAmount = Number(sale?.netAmount || 0);
  if (sale?.currency === 'USD' && Number(sale?.exchangeRate) > 0) {
    return netAmount * Number(sale.exchangeRate);
  }
  return netAmount;
}

export function saleCommission(sale, units = SALES_UNITS) {
  // Los workspaces creados antes de que existiera la configuracion de
  // unidades pueden tener businessUnits=[] aun cuando ya contienen ventas.
  // Para las dos unidades historicas conservamos las tasas oficiales; una
  // configuracion explicita sigue teniendo prioridad.
  // Si el punto de venta de la factura tiene su propia comisión, manda esa por sobre la de la unidad.
  const pointRate = units?.[sale?.unit]?.pointRates?.[sale?.pointOfSale];
  const rate = pointRate ?? units?.[sale?.unit]?.rate ?? SALES_UNITS[sale?.unit]?.rate ?? 0;
  return netAmountInArs(sale) * rate;
}

// Casi todo se vende en dólares; una venta en pesos no trae su propio tipo
// de cambio (no es una factura en USD), así que para sumarla a un objetivo
// en dólares hace falta un tipo de cambio de referencia que el usuario
// define en el objetivo mismo (fallbackRate).
export function netAmountInUsd(sale, fallbackRate) {
  const netAmount = Number(sale?.netAmount || 0);
  if (sale?.currency === 'USD') return netAmount;
  if (Number(fallbackRate) > 0) return netAmount / Number(fallbackRate);
  return 0;
}

export function blankSale(defaultUnit = '', defaultPointOfSale = '') {
  return {
    id: '',
    date: arToday(),
    unit: defaultUnit,
    documentType: 'Factura',
    pointOfSale: defaultPointOfSale,
    documentNumber: '',
    customer: '',
    family: '',
    netAmount: '',
    currency: 'ARS',
    exchangeRate: '',
    notes: '',
    collected: false,
  };
}

export function quarterKey(dateStr = '') {
  const month = Number(String(dateStr).slice(5, 7));
  const year = String(dateStr).slice(0, 4);
  if (!year || !month) return '';
  return `${year}-Q${Math.ceil(month / 3)}`;
}

export const GOAL_METRICS = {
  count: { label: 'Cantidad de ventas', format: (value) => String(Math.round(value)) },
  netArs: { label: 'Neto en pesos', format: (value) => new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 }).format(value || 0) },
  netUsd: { label: 'Neto en dólares', format: (value) => new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(value || 0) },
  commission: { label: 'Comisión (en pesos)', format: (value) => new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 }).format(value || 0) },
};

// Un objetivo puede ser por cantidad, por monto o por comisión, filtrado
// opcionalmente por unidad y/o punto de venta - "el parámetro que nosotros
// decidamos", como pidió Felipe, en vez de una sola métrica fija.
export function goalPeriodValue(goal, sale) {
  return goal.periodType === 'quarter' ? quarterKey(sale.date) : monthKeyOf(sale.date);
}

function monthKeyOf(date = '') {
  return String(date || '').slice(0, 7);
}

export function computeGoalProgress(sales = [], goal, units = SALES_UNITS) {
  const matching = sales.filter((sale) =>
    goalPeriodValue(goal, sale) === goal.period &&
    (goal.unit === 'Todas' || !goal.unit || sale.unit === goal.unit) &&
    (goal.pointOfSale === 'Todas' || !goal.pointOfSale || sale.pointOfSale === goal.pointOfSale) &&
    (goal.family === 'Todas' || !goal.family || sale.family === goal.family),
  );
  if (goal.metric === 'netArs') return matching.reduce((sum, sale) => sum + netAmountInArs(sale), 0);
  if (goal.metric === 'netUsd') return matching.reduce((sum, sale) => sum + netAmountInUsd(sale, goal.fallbackRate), 0);
  if (goal.metric === 'commission') return matching.reduce((sum, sale) => sum + saleCommission(sale, units), 0);
  return matching.length;
}

export function duplicateSale(sales = [], sale = {}) {
  const pointOfSale = sale.documentType === 'Factura'
    ? String(sale.pointOfSale || '').padStart(4, '0')
    : '';
  const documentNumber = String(sale.documentNumber || '').padStart(5, '0');
  return sales.find((item) =>
    item.id !== sale.id &&
    item.unit === sale.unit &&
    item.documentType === sale.documentType &&
    (item.documentType === 'Factura' ? String(item.pointOfSale || '').padStart(4, '0') : '') === pointOfSale &&
    String(item.documentNumber || '').padStart(5, '0') === documentNumber,
  );
}

function escapeCsvCell(value) {
  const text = String(value ?? '');
  return /[;"\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

export function salesToCsv(sales = []) {
  const columns = [
    ['Fecha', 'date'], ['Unidad', 'unit'], ['Comprobante', 'documentType'],
    ['Punto de venta', 'pointOfSale'], ['Número', 'documentNumber'], ['Cliente', 'customer'],
    ['Importe neto sin IVA', 'netAmount'], ['Moneda', 'currency'], ['Tipo de cambio', 'exchangeRateLabel'],
    ['Importe neto en pesos', 'netAmountArs'], ['Comisión', 'commission'], ['¿Se cobró?', 'collectedLabel'], ['Notas', 'notes'],
  ];
  const lines = [columns.map(([label]) => escapeCsvCell(label)).join(';')];
  for (const sale of sales) {
    const row = {
      ...sale,
      currency: sale.currency || 'ARS',
      exchangeRateLabel: sale.currency === 'USD' ? sale.exchangeRate || '' : '',
      netAmountArs: netAmountInArs(sale),
      commission: saleCommission(sale),
      collectedLabel: sale.collected ? 'Sí' : 'No',
    };
    lines.push(columns.map(([, key]) => escapeCsvCell(row[key])).join(';'));
  }
  return `﻿${lines.join('\r\n')}`;
}

// 11/12 (vínculo con Contabilium): «0006-00011725», con el número completo como en contabilium_comprobantes.numero.
// Se calcula ANTES de borrar el punto de venta de las COT (que en Contabilium sí lo tienen). Si la clave guardada
// (la del PDF, con el número completo) ya no coincide con el punto de venta y el número editados, se recalcula.
export function saleDocumentKey(sale = {}) {
  const pv = String(sale.pointOfSale || '').replace(/\D/g, '');
  const nro = String(sale.documentNumber || '').replace(/\D/g, '');
  const stored = String(sale.documentKey || '');
  const match = stored.match(/^(\d{4})-(\d{8})$/);
  if (match && (!pv || match[1] === pv.padStart(4, '0')) && nro && match[2].endsWith(nro.slice(-5).padStart(5, '0'))) return stored;
  if (!pv || !nro || Number(nro) === 0) return '';
  return `${pv.slice(-4).padStart(4, '0')}-${nro.slice(-8).padStart(8, '0')}`;
}

export function normalizedSale(sale, units = SALES_UNITS) {
  const pointOfSale = sale.documentType === 'Factura'
    ? String(sale.pointOfSale || '').padStart(4, '0')
    : '';
  return {
    ...sale,
    pointOfSale,
    documentNumber: String(sale.documentNumber || '').padStart(5, '0'),
    documentKey: saleDocumentKey(sale),
    customerCuit: String(sale.customerCuit || '').replace(/\D/g, '').length === 11 ? String(sale.customerCuit).replace(/\D/g, '') : '',
    netAmount: Number(sale.netAmount || 0),
    currency: sale.currency === 'USD' ? 'USD' : 'ARS',
    exchangeRate: sale.currency === 'USD' ? Number(sale.exchangeRate || 0) : 0,
    commission: saleCommission(sale, units),
    collected: Boolean(sale.collected),
  };
}

// Piso de comisión (18/11, Felipe): la comisión empieza a cobrarse recién cuando lo vendido del mes llega a un piso.
// floor = { enabled, amount, currency: 'USD'|'ARS', fallbackRate, units: [nombres] (vacío = todas),
//           exempt: [{ unit, point }] (puntos de venta a los que el piso NO afecta: cobran siempre y no suman al piso) }.
// Si el mes llega al piso, se cobra la comisión de TODAS las ventas del mes (igual que sin piso); si no llega, cero.
export function normalizeCommissionFloor(floor) {
  const source = floor && typeof floor === 'object' ? floor : {};
  return {
    enabled: Boolean(source.enabled) && Number(source.amount) > 0,
    amount: Number(source.amount) > 0 ? Number(source.amount) : 0,
    currency: source.currency === 'ARS' ? 'ARS' : 'USD',
    fallbackRate: Number(source.fallbackRate) > 0 ? Number(source.fallbackRate) : 0,
    units: Array.isArray(source.units) ? source.units.filter(Boolean) : [],
    exempt: (Array.isArray(source.exempt) ? source.exempt : []).filter((item) => item?.unit && item?.point).map((item) => ({ unit: item.unit, point: String(item.point) })),
  };
}

function isExemptFromFloor(sale, floor) {
  return floor.exempt.some((item) => item.unit === sale?.unit && item.point === String(sale?.pointOfSale || ''));
}

// ¿Esta venta está sujeta al piso? (unidad incluida y punto de venta no exento)
export function floorApplies(sale, floorInput) {
  const floor = normalizeCommissionFloor(floorInput);
  if (!floor.enabled || isExemptFromFloor(sale, floor)) return false;
  return !floor.units.length || floor.units.includes(sale?.unit);
}

function floorAmountOf(sale, floor) {
  return floor.currency === 'USD' ? netAmountInUsd(sale, floor.fallbackRate) : netAmountInArs(sale);
}

// 1/12 (Felipe: «que recuerde el piso y la comisión de cada mes»): floor.history = { 'AAAA-MM': { enabled, amount,
// currency, fallbackRate, units, exempt, rates? } }. Cada mes usa su entrada o la del último mes anterior que tenga
// una; sin ninguna anterior, la más vieja; sin historial, la configuración de arriba (como antes).
// Comisión (%): manda la de Unidades de negocio (en vivo). Solo se congela en los meses CERRADOS (anteriores al actual)
// y en el mes al que se le cambió el % a propósito en el cuadro del piso.
const FLOOR_FIELDS = ['enabled', 'amount', 'currency', 'fallbackRate', 'units', 'exempt'];
export const argentinaMonth = (now = Date.now()) => new Date(now - 3 * 3600000).toISOString().slice(0, 7);
const historyOf = (floorInput) => (floorInput && typeof floorInput === 'object' && floorInput.history && typeof floorInput.history === 'object' ? floorInput.history : {});
const prevMonth = (key) => { const [y, m] = key.split('-').map(Number); return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`; };
const liveRates = (units = {}) => Object.fromEntries(Object.entries(units || {}).map(([name, unit]) => [name, Number(unit?.rate) || 0]));

export function floorHistoryKey(floorInput, monthKey) {
  const keys = Object.keys(historyOf(floorInput)).filter((key) => /^\d{4}-\d{2}$/.test(key)).sort();
  if (!keys.length || !monthKey) return '';
  return [...keys].reverse().find((key) => key <= monthKey) || keys[0];
}

export function floorForMonth(floorInput, monthKey, { currentMonth = argentinaMonth() } = {}) {
  const key = floorHistoryKey(floorInput, monthKey);
  const entry = key ? historyOf(floorInput)[key] : null;
  const normalized = normalizeCommissionFloor(entry || floorInput);
  const stored = entry?.rates && typeof entry.rates === 'object' ? entry.rates : null;
  // Mes cerrado: usa las tasas congeladas que lo cubren. Mes actual o futuro: solo si se cambiaron para ESE mes.
  const rates = stored && (monthKey < currentMonth || key === monthKey) ? stored : null;
  return { ...normalized, rates, savedFor: key || '' };
}

// Lo que se guarda para un mes: la configuración del piso resuelta. Las tasas solo si `withRates` (mes cerrado).
export function floorSnapshot(floorInput, monthKey, units = {}, { withRates = false, currentMonth } = {}) {
  const current = floorForMonth(floorInput, monthKey, { currentMonth });
  const snap = Object.fromEntries(FLOOR_FIELDS.map((field) => [field, current[field]]));
  if (withRates) snap.rates = current.rates || liveRates(units);
  return snap;
}

// Congela la comisión de los meses cerrados (antes de cambiar el % de una unidad o el piso): el primer mes con ventas,
// el mes anterior al actual y cada mes cerrado guardado sin tasas quedan con las tasas de hoy.
export function freezeClosedMonths(floorInput, units = {}, { firstMonth = '', currentMonth = argentinaMonth() } = {}) {
  const floor = floorInput && typeof floorInput === 'object' ? floorInput : {};
  if (!firstMonth || firstMonth >= currentMonth) return floor;
  const history = { ...historyOf(floor) };
  const keys = new Set([firstMonth, prevMonth(currentMonth), ...Object.keys(history).filter((key) => key < currentMonth)]);
  let changed = false;
  for (const key of [...keys].sort()) {
    if (key < firstMonth) continue;
    if (history[key]?.rates) continue;
    const resolved = floorForMonth({ ...floor, history }, key, { currentMonth });
    history[key] = { ...(history[key] || floorSnapshot({ ...floor, history }, key, units, { currentMonth })), rates: resolved.rates || liveRates(units) };
    changed = true;
  }
  return changed ? { ...floor, history } : floor;
}

// Cambia la configuración de UN mes sin tocar los anteriores (los cerrados quedan congelados primero).
// Si el mes elegido es el actual o posterior, también actualiza la de arriba (la que usan los meses nuevos).
// `patch.rates` guarda solo las unidades tocadas; `null` en una unidad la devuelve a la de Unidades de negocio.
export function setFloorForMonth(floorInput, monthKey, patch, { units = {}, firstMonth = '', currentMonth = argentinaMonth() } = {}) {
  const frozen = freezeClosedMonths(floorInput, units, { firstMonth, currentMonth });
  const history = { ...historyOf(frozen) };
  const before = history[monthKey] || floorSnapshot({ ...frozen, history }, monthKey, units, { withRates: monthKey < currentMonth, currentMonth });
  const entry = { ...before, ...patch };
  if (patch.rates) {
    const rates = { ...(before.rates || {}) };
    for (const [name, rate] of Object.entries(patch.rates)) { if (rate == null) delete rates[name]; else rates[name] = Number(rate) || 0; }
    if (Object.keys(rates).length) entry.rates = rates; else delete entry.rates;
  }
  history[monthKey] = entry;
  const next = { ...frozen, history };
  if (monthKey >= currentMonth) Object.assign(next, Object.fromEntries(FLOOR_FIELDS.filter((field) => field in patch).map((field) => [field, patch[field]])));
  return next;
}

// {'2026-11': { total, reached, missing, amount, currency }} con lo vendido por mes que cuenta para el piso.
export function commissionFloorMonths(sales = [], floorInput) {
  const months = {};
  for (const sale of sales) {
    const key = monthKeyOf(sale.date);
    if (!key) continue;
    const floor = floorForMonth(floorInput, key);
    if (!floor.enabled || !floorApplies(sale, floor)) continue;
    months[key] = months[key] || { total: 0, amount: floor.amount, currency: floor.currency };
    months[key].total += floorAmountOf(sale, floor);
  }
  for (const entry of Object.values(months)) {
    entry.reached = entry.total >= entry.amount;
    entry.missing = Math.max(0, entry.amount - entry.total);
  }
  return months;
}

// Comisión de una venta con el piso aplicado. `months` sale de commissionFloorMonths (se calcula una sola vez para todas las ventas).
export function saleCommissionWithFloor(sale, units, floorInput, months, { currentMonth } = {}) {
  const floor = floorForMonth(floorInput, monthKeyOf(sale.date), currentMonth ? { currentMonth } : undefined);
  // Comisión congelada del mes (mes cerrado, o % cambiado para ese mes) sobre la de la unidad; la del punto de venta sigue primero.
  const monthRate = floor.rates?.[sale?.unit];
  const base = monthRate != null && units?.[sale?.unit]?.pointRates?.[sale?.pointOfSale] == null ? netAmountInArs(sale) * Number(monthRate) : saleCommission(sale, units);
  if (!floor.enabled || !floorApplies(sale, floor)) return base;
  const entry = months?.[monthKeyOf(sale.date)];
  return entry?.reached ? base : 0;
}
