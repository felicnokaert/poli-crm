// Compras → Proveedores (4/12, Felipe: «los principales proveedores por la CANTIDAD de compras que les hicimos
// (fidelización), no tanto por monto; ver sus condiciones y si nos conviene; comparar proveedores; buscar nuevos»).
// Lógica pura (sin base ni pantalla): arma la ficha de cada proveedor con lo que dicen las órdenes de compra
// (purchase_orders + renglones + historial de recepción), los pagos a proveedores de Cobros (si se pueden leer), lo que
// Compras cargó a mano (supplier_profiles: condiciones, contacto, notas) y la lista de proveedores de Contabilium.
// También compara proveedores para un producto y arma el texto que usa Poli (agente Compras).
import { supplierKey, nameScore } from './purchase-match.mjs';
import { normCode } from './quote-stock.mjs';
import { invoiceFlags, companyOf, COMPANIES } from './purchase-orders.mjs';
import { evidenceFromMirror, evidenceFromOrder, evidenceFromPayment, payTermsGuess, payTermsStatus } from './supplier-pay-terms.mjs';

const plain = (value) => String(value || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const DAY = 86400000;
const dayOf = (value) => (value ? String(value).slice(0, 10) : '');
const daysBetween = (from, to) => Math.round((Date.parse(`${dayOf(to)}T12:00:00Z`) - Date.parse(`${dayOf(from)}T12:00:00Z`)) / DAY);
const median = (list) => {
  const sorted = list.filter((value) => Number.isFinite(value)).sort((a, b) => a - b);
  if (!sorted.length) return null;
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : Math.round((sorted[middle - 1] + sorted[middle]) / 2);
};

// Una orden cuenta como COMPRA cuando ya se pidió (no borradores, cancelaciones ni órdenes de práctica).
export const BOUGHT = new Set(['pedida', 'en_camino', 'recibida_parcial', 'recibida']);
export const isPurchase = (order = {}) => !order.is_test && BOUGHT.has(order.status) && supplierKey(order.supplier) !== '';

export const PROFILE_FIELDS = ['name', 'cuit', 'rubro', 'contacto', 'telefono', 'email', 'web', 'ciudad', 'pago_forma', 'pago_dias', 'minimo', 'flete', 'descuentos', 'entrega_dias', 'productos', 'notas', 'estado', 'origen'];
export const ESTADOS = [['activo', 'Proveedor'], ['prospecto', 'Prospecto'], ['descartado', 'Descartado']];

/** Fecha de la orden: cuándo se pidió (o, si falta, cuándo se creó). */
export const orderDay = (order = {}) => dayOf(order.ordered_at || order.created_at);

/** Primera recepción de cada orden (historial kind 'recibida'): order_id → día. */
export function firstReceptions(events = []) {
  const map = new Map();
  for (const event of events) {
    if (event?.kind !== 'recibida' || !event.order_id || !event.at) continue;
    const at = dayOf(event.at);
    if (!map.has(event.order_id) || at < map.get(event.order_id)) map.set(event.order_id, at);
  }
  return map;
}

function blankSupplier(key, name = '') {
  return {
    key, name, orders: 0, orders12: 0, firstDay: '', lastDay: '', totals: { USD: 0, ARS: 0 }, costKnown: false,
    products: new Map(), leads: [], onTime: 0, late: 0, open: 0, payments: 0, paymentsTotal: { USD: 0, ARS: 0 }, lastPayment: '',
    invoices: 0, invoiceDiffs: 0, invoiceOpenDiffs: 0, unpaid: 0, noInvoice: 0,
    fillOrders: 0, fillComplete: 0,
    purchases: [], overdue: [], currencies: { USD: 0, ARS: 0 },
    profile: null, directory: null, companies: new Set(), confirmDays: [], partial: 0, payEvidence: [],
  };
}

/**
 * La libreta de proveedores. Devuelve una lista de fichas (sin ordenar; usar rankSuppliers).
 * orders/items/events: tablas de Compras (los costos ya vienen vacíos para quien no puede verlos).
 * payments: recibos.pagos_proveedor (opcional). profiles: supplier_profiles. directory: proveedores de Contabilium.
 */
export function buildSupplierBook({ orders = [], items = [], events = [], invoiceEvents = [], payments = [], profiles = [], directory = [], mirror = [], today = '' } = {}) {
  const now = today || new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10);
  const yearAgo = new Date(Date.parse(`${now}T12:00:00Z`) - 365 * DAY).toISOString().slice(0, 10);
  const byKey = new Map();
  const get = (name) => {
    const key = supplierKey(name);
    if (!key) return null;
    if (!byKey.has(key)) byKey.set(key, blankSupplier(key, String(name).trim()));
    return byKey.get(key);
  };
  const itemsBy = new Map();
  for (const item of items) { if (!itemsBy.has(item.order_id)) itemsBy.set(item.order_id, []); itemsBy.get(item.order_id).push(item); }
  const received = firstReceptions(events);
  // 11/12: cuándo confirmó el proveedor (estado «Aceptado», evento 'aceptada').
  const accepted = new Map();
  for (const event of [...events, ...invoiceEvents]) if (event?.kind === 'aceptada' && event.order_id && event.at && (!accepted.has(event.order_id) || dayOf(event.at) < accepted.get(event.order_id))) accepted.set(event.order_id, dayOf(event.at));
  // 05/12: facturas del proveedor comparadas contra la orden (eventos 'factura' / 'factura-resuelta').
  const invoicesBy = new Map();
  for (const row of [...events, ...invoiceEvents]) {
    if (!row?.order_id || (row.kind !== 'factura' && row.kind !== 'factura-resuelta')) continue;
    if (!invoicesBy.has(row.order_id)) invoicesBy.set(row.order_id, []);
    invoicesBy.get(row.order_id).push(row);
  }

  for (const order of [...orders].sort((a, b) => orderDay(a).localeCompare(orderDay(b)))) {
    if (!isPurchase(order)) continue;
    const supplier = get(order.supplier);
    const day = orderDay(order);
    supplier.name = String(order.supplier).trim() || supplier.name; // el último nombre escrito manda
    supplier.orders += 1;
    if (day >= yearAgo) supplier.orders12 += 1;
    if (!supplier.firstDay || day < supplier.firstDay) supplier.firstDay = day;
    if (day > supplier.lastDay) supplier.lastDay = day;
    if (order.status !== 'recibida') supplier.open += 1;
    const currency = order.currency === 'ARS' ? 'ARS' : 'USD';
    supplier.currencies[currency] += 1;
    const company = companyOf(order.company);
    if (company) supplier.companies.add(company);
    if (order.status === 'recibida_parcial') supplier.partial += 1;
    if (accepted.has(order.id) && order.ordered_at) { const wait = daysBetween(order.ordered_at, accepted.get(order.id)); if (wait >= 0) supplier.confirmDays.push(wait); }
    // 06/12: órdenes pedidas cuya fecha estimada ya pasó sin recibirse del todo (cómo viene el proveedor).
    if (order.status !== 'recibida' && order.eta && dayOf(order.eta) < now) supplier.overdue.push({ id: order.id, number: order.number || order.code || '', eta: dayOf(order.eta), days: daysBetween(order.eta, now) });
    // 06/12: cada compra por separado, para el ranking por período (3/6/12 meses).
    const purchase = { day, currency, amount: null, lines: [] };
    supplier.purchases.push(purchase);
    for (const item of itemsBy.get(order.id) || []) {
      const quantity = Number(item.quantity) || 0;
      const cost = item.unit_cost == null || item.unit_cost === '' ? null : Number(item.unit_cost);
      if (cost != null && Number.isFinite(cost)) { supplier.totals[currency] += cost * quantity; supplier.costKnown = true; purchase.amount = (purchase.amount || 0) + cost * quantity; }
      const code = normCode(item.sku) || `#${plain(item.name).trim()}`;
      if (code === '#') continue;
      purchase.lines.push({ code, sku: normCode(item.sku), name: item.name || '', quantity, unit: item.unit || '' });
      const product = supplier.products.get(code) || { sku: normCode(item.sku), name: item.name || '', times: 0, quantity: 0, unit: item.unit || '', lastDay: '', lastCost: null, currency, firstCost: null };
      product.times += 1;
      product.quantity += quantity;
      if (item.name) product.name = item.name;
      if (day >= product.lastDay) {
        product.lastDay = day;
        if (cost != null && Number.isFinite(cost)) { product.lastCost = cost; product.currency = currency; }
      }
      if (product.firstCost == null && cost != null && Number.isFinite(cost)) product.firstCost = cost;
      supplier.products.set(code, product);
    }
    // Plazo REAL: del pedido a la primera recepción. A tiempo = llegó hasta la fecha estimada.
    const arrival = received.get(order.id);
    if (arrival && order.ordered_at) {
      const lead = daysBetween(order.ordered_at, arrival);
      if (lead >= 0) supplier.leads.push(lead);
    }
    if (arrival && order.eta) { if (arrival <= dayOf(order.eta)) supplier.onTime += 1; else supplier.late += 1; }
    // 11/12: COMPLETA = mandó todo lo pedido. Se mide en las recibidas y en las parciales cuya fecha estimada ya pasó.
    const lines = (itemsBy.get(order.id) || []).filter((item) => Number(item.quantity) > 0);
    const closed = order.status === 'recibida' || (order.status === 'recibida_parcial' && order.eta && dayOf(order.eta) < now);
    if (closed && lines.length) {
      supplier.fillOrders += 1;
      if (lines.every((item) => (Number(item.received_qty) || 0) >= Number(item.quantity))) supplier.fillComplete += 1;
    }
    // Cómo factura: cuántas facturas comparamos, cuántas vinieron con diferencias y cuántas siguen sin resolver.
    const orderInvoices = invoicesBy.get(order.id) || [];
    const lastInvoice = orderInvoices.filter((row) => row.kind === 'factura').sort((a, b) => String(b.at || '').localeCompare(String(a.at || '')))[0];
    if (lastInvoice) {
      supplier.invoices += 1;
      if (!lastInvoice.detail?.coincide && (lastInvoice.detail?.diferencias || []).length) supplier.invoiceDiffs += 1;
    }
    const flags = invoiceFlags(order, orderInvoices);
    if (flags.some((flag) => flag.id === 'factura-diferencias')) supplier.invoiceOpenDiffs += 1;
    if (flags.some((flag) => flag.id === 'sin-factura')) supplier.noInvoice += 1;
    if (!order.paid && (order.status === 'recibida' || order.status === 'recibida_parcial')) supplier.unpaid += 1;
    // 11/12: «Condiciones: …» leídas de su factura o presupuesto (para «Cómo le pagamos»).
    const termsSeen = evidenceFromOrder(order);
    if (termsSeen) supplier.payEvidence.push(termsSeen);
  }
  const ordersById = new Map(orders.filter((order) => !order.is_test).map((order) => [order.id, order]));

  for (const payment of payments) {
    if (payment?.anulada) continue;
    const supplier = get(payment?.proveedor);
    if (!supplier) continue;
    supplier.payments += 1;
    const currency = String(payment.moneda || '').toUpperCase().startsWith('USD') || payment.moneda === 'U$S' ? 'USD' : 'ARS';
    supplier.paymentsTotal[currency] += Number(payment.neto ?? payment.importe_bruto) || 0;
    if (dayOf(payment.fecha) > supplier.lastPayment) supplier.lastPayment = dayOf(payment.fecha);
    const paySeen = evidenceFromPayment(payment, { orders: ordersById, received });
    if (paySeen) supplier.payEvidence.push(paySeen);
  }

  for (const profile of profiles) {
    const key = profile?.supplier_key || supplierKey(profile?.name);
    if (!key) continue;
    if (!byKey.has(key)) byKey.set(key, blankSupplier(key, profile.name || key));
    const supplier = byKey.get(key);
    supplier.profile = profile;
    if (profile.name && !supplier.orders) supplier.name = profile.name;
  }

  // 11/12 (bug que vio Felipe: «se trajeron 847 proveedores» y la lista decía 0): los proveedores de Contabilium SON
  // proveedores. Si ya están (por nombre, nombre de fantasía o CUIT de la ficha) se completa su CUIT y contacto; si no,
  // entran a la lista con la empresa del grupo donde están cargados (para filtrar por empresa).
  const byCuit = new Map();
  for (const supplier of byKey.values()) { const cuit = String(supplier.profile?.cuit || '').replace(/\D/g, ''); if (cuit) byCuit.set(cuit, supplier); }
  for (const row of directory) {
    if (!row?.name) continue;
    const keys = [supplierKey(row.name), supplierKey(row.fantasia)].filter(Boolean);
    const cuit = String(row.cuit || '').replace(/\D/g, '');
    let supplier = keys.map((key) => byKey.get(key)).find(Boolean) || (cuit ? byCuit.get(cuit) : null);
    if (!supplier) {
      if (!keys[0]) continue;
      supplier = blankSupplier(keys[0], row.name);
      byKey.set(keys[0], supplier);
      if (cuit) byCuit.set(cuit, supplier);
    }
    supplier.directory = supplier.directory ? { ...row, ...supplier.directory, telefono: supplier.directory.telefono || row.telefono, email: supplier.directory.email || row.email } : row;
    for (const company of [...(row.companies || []), row.company]) { const id = companyOf(company); if (id) supplier.companies.add(id); }
  }

  // 11/12: comprobantes de compra de Contabilium (si la API los da): condición de venta y vencimiento.
  const cuitIndex = new Map();
  for (const supplier of byKey.values()) { const cuit = String(supplier.profile?.cuit || supplier.directory?.cuit || '').replace(/\D/g, ''); if (cuit && !cuitIndex.has(cuit)) cuitIndex.set(cuit, supplier); }
  for (const row of mirror) {
    if (row?.kind && row.kind !== 'compra') continue;
    const seen = evidenceFromMirror(row);
    if (!seen) continue;
    const cuit = String(row.cuit || '').replace(/\D/g, '');
    const supplier = byKey.get(supplierKey(row.proveedor)) || (cuit ? cuitIndex.get(cuit) : null);
    if (supplier) supplier.payEvidence.push(seen);
  }

  return [...byKey.values()].map((supplier) => finish(supplier, now));
}

function finish(supplier, today) {
  const profile = supplier.profile || {};
  const directory = supplier.directory || {};
  const payTerms = payTermsGuess(supplier.payEvidence);
  const products = [...supplier.products.values()].sort((a, b) => b.times - a.times || b.lastDay.localeCompare(a.lastDay));
  const measured = supplier.onTime + supplier.late;
  const sinceLast = supplier.lastDay ? daysBetween(supplier.lastDay, today) : null;
  const spanDays = supplier.firstDay && supplier.lastDay ? daysBetween(supplier.firstDay, supplier.lastDay) : 0;
  return {
    key: supplier.key,
    name: supplier.name || profile.name || supplier.key,
    estado: profile.estado || (supplier.orders || supplier.directory ? 'activo' : 'prospecto'),
    origen: profile.origen || (supplier.orders ? 'compras' : supplier.directory ? 'contabilium' : 'manual'),
    companies: COMPANIES.map(([id]) => id).filter((id) => supplier.companies.has(id)),
    confirmDays: median(supplier.confirmDays),
    confirmSamples: supplier.confirmDays.length,
    partial: supplier.partial,
    // 11/12: «Cómo le pagamos» detectado (solo propone; la ficha manda).
    payTerms,
    payTermsStatus: payTermsStatus(profile, payTerms),
    cuit: profile.cuit || directory.cuit || '',
    telefono: profile.telefono || directory.telefono || '',
    email: profile.email || directory.email || '',
    ciudad: profile.ciudad || [directory.ciudad, directory.provincia].filter(Boolean).join(', '),
    inContabilium: Boolean(supplier.directory),
    orders: supplier.orders,
    orders12: supplier.orders12,
    open: supplier.open,
    firstDay: supplier.firstDay,
    lastDay: supplier.lastDay,
    sinceLast,
    // Cada cuántos días le compramos (con 2+ compras).
    everyDays: supplier.orders >= 2 && spanDays > 0 ? Math.round(spanDays / (supplier.orders - 1)) : null,
    totals: supplier.totals,
    costKnown: supplier.costKnown,
    products,
    leadDays: median(supplier.leads),
    leadSamples: supplier.leads.length,
    onTimePct: measured ? Math.round((supplier.onTime / measured) * 100) : null,
    completePct: supplier.fillOrders ? Math.round((supplier.fillComplete / supplier.fillOrders) * 100) : null,
    fillOrders: supplier.fillOrders,
    measured,
    payments: supplier.payments,
    paymentsTotal: supplier.paymentsTotal,
    lastPayment: supplier.lastPayment,
    invoices: supplier.invoices,
    invoiceDiffs: supplier.invoiceDiffs,
    invoiceOpenDiffs: supplier.invoiceOpenDiffs,
    noInvoice: supplier.noInvoice,
    unpaid: supplier.unpaid,
    profile,
    loyalty: loyaltyOf(supplier.orders12, supplier.orders),
    purchases: supplier.purchases,
    overdue: supplier.overdue.sort((a, b) => b.days - a.days),
    currencies: supplier.currencies,
    asOf: today,
  };
}

// 06/12 (Felipe): el ranking se puede ver en 3, 6 o 12 meses (o todo).
export const PERIODS = [[3, '3 meses'], [6, '6 meses'], [12, '12 meses'], [0, 'Todo']];
const PERIOD_DAYS = { 3: 91, 6: 182, 12: 365 };

/**
 * Lo que le compramos a un proveedor en el período: cantidad de compras, montos por moneda (pesos y dólares nunca se
 * suman), última compra y los productos más comprados (por veces, después por cantidad). months 0 = todo.
 */
export function periodView(supplier = {}, months = 12, today = '') {
  const purchases = Array.isArray(supplier.purchases) ? supplier.purchases : null;
  if (!purchases) {
    // Fichas armadas a mano (pruebas, contexto viejo): sin detalle por compra, 12 meses = orders12.
    return { months, orders: months ? supplier.orders12 || 0 : supplier.orders || 0, totals: supplier.totals || { USD: 0, ARS: 0 }, costKnown: Boolean(supplier.costKnown), lastDay: supplier.lastDay || '', top: (supplier.products || []).slice(0, 3), currencies: supplier.currencies || { USD: 0, ARS: 0 } };
  }
  const now = today || supplier.asOf || new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10);
  const from = months ? new Date(Date.parse(`${now}T12:00:00Z`) - (PERIOD_DAYS[months] || months * 30.5) * DAY).toISOString().slice(0, 10) : '';
  const inside = purchases.filter((purchase) => !from || purchase.day >= from);
  const totals = { USD: 0, ARS: 0 };
  const currencies = { USD: 0, ARS: 0 };
  const products = new Map();
  let costKnown = false;
  let lastDay = '';
  for (const purchase of inside) {
    currencies[purchase.currency] += 1;
    if (purchase.amount != null) { totals[purchase.currency] += purchase.amount; costKnown = true; }
    if (purchase.day > lastDay) lastDay = purchase.day;
    for (const line of purchase.lines) {
      const product = products.get(line.code) || { sku: line.sku, name: line.name, unit: line.unit, times: 0, quantity: 0 };
      product.times += 1;
      product.quantity += line.quantity;
      if (line.name) product.name = line.name;
      products.set(line.code, product);
    }
  }
  const top = [...products.values()].sort((a, b) => b.times - a.times || b.quantity - a.quantity).slice(0, 3);
  return { months, orders: inside.length, totals, costKnown, lastDay, top, currencies };
}

/** «USD» / «Pesos» / «USD y pesos» según en qué moneda se le compró. */
export function currencyLabel(currencies = {}) {
  const list = [currencies.USD > 0 && 'USD', currencies.ARS > 0 && 'Pesos'].filter(Boolean);
  return list.length === 2 ? 'USD y pesos' : list[0] || '';
}

/**
 * ¿Nos conviene seguir con este proveedor? Una lectura simple y explicada con lo que hay cargado (no decide nada):
 * cumplimiento de entregas, facturas con diferencias, condiciones cargadas y si el precio subió fuerte.
 * Devuelve { id: 'conviene' | 'revisar' | 'sin-datos', label, reasons }.
 */
export function supplierVerdict(supplier = {}) {
  const good = [];
  const bad = [];
  if (supplier.measured >= 2 && supplier.onTimePct != null) {
    if (supplier.onTimePct >= 80) good.push(`Entrega a tiempo el ${supplier.onTimePct} % de las veces.`);
    else if (supplier.onTimePct < 60) bad.push(`Entregó a tiempo solo el ${supplier.onTimePct} % de las veces.`);
  }
  if (supplier.fillOrders >= 2 && supplier.completePct != null) {
    if (supplier.completePct >= 90) good.push(`Manda el pedido completo el ${supplier.completePct} % de las veces.`);
    else if (supplier.completePct < 70) bad.push(`Mandó el pedido completo solo el ${supplier.completePct} % de las veces.`);
  }
  if (supplier.invoices >= 1) {
    const share = supplier.invoiceDiffs / supplier.invoices;
    if (supplier.invoiceDiffs === 0) good.push(`Sus ${supplier.invoices} factura${supplier.invoices === 1 ? '' : 's'} comparada${supplier.invoices === 1 ? '' : 's'} coincidieron con la orden.`);
    else if (share >= 0.5 && supplier.invoices >= 2) bad.push(`${supplier.invoiceDiffs} de ${supplier.invoices} facturas vinieron con diferencias.`);
    else bad.push(`${supplier.invoiceDiffs} factura${supplier.invoiceDiffs === 1 ? '' : 's'} con diferencias.`);
  }
  if (supplier.invoiceOpenDiffs) bad.push(`${supplier.invoiceOpenDiffs} con diferencias sin resolver (reclamar nota de crédito).`);
  const rising = (supplier.products || []).filter((product) => product.times > 1 && product.firstCost > 0 && product.lastCost != null && (product.lastCost - product.firstCost) / product.firstCost >= 0.15);
  if (rising.length) bad.push(`Subió más de 15 % el precio de ${rising.length} producto${rising.length === 1 ? '' : 's'} desde la primera compra.`);
  const profile = supplier.profile || {};
  if (profile.pago_dias != null && profile.pago_dias !== '' && Number(profile.pago_dias) >= 30) good.push(`Da ${profile.pago_dias} días para pagar.`);
  if (!hasConditions(profile) && supplier.orders) bad.push('Sin condiciones cargadas: no se puede comparar bien.');
  if (!good.length && !bad.length) return { id: 'sin-datos', label: 'Sin datos para opinar', reasons: ['Aparece cuando haya entregas y facturas comparadas.'] };
  const serious = bad.filter((reason) => !reason.startsWith('Sin condiciones')).length;
  return serious > good.length || serious >= 2
    ? { id: 'revisar', label: 'Revisar la relación', reasons: [...bad, ...good] }
    : { id: 'conviene', label: serious ? 'Conviene, con ojo' : 'Conviene', reasons: [...good, ...bad] };
}

/**
 * 11/12 (Felipe y Diego: «un puntaje del proveedor como el de los clientes»): 0 a 100, arranca en 100 y resta por lo que
 * falla (tarda en confirmar, tarda o no llega a tiempo, entrega incompleta, factura con diferencias de precio o
 * cantidad). Sin nada medido devuelve score null («sin datos»). tone: verde 70+, amarillo 40-69, rojo menos de 40.
 */
export function supplierScore(supplier = {}) {
  const reasons = [];
  let score = 100;
  let measured = false;
  const take = (points, reason) => { score -= points; reasons.push(reason); };
  if (supplier.confirmSamples) {
    measured = true;
    if (supplier.confirmDays > 15) take(20, `Tarda ${supplier.confirmDays} días en confirmar la orden.`);
    else if (supplier.confirmDays > 7) take(10, `Tarda ${supplier.confirmDays} días en confirmar la orden.`);
  }
  if (supplier.measured) {
    measured = true;
    if (supplier.onTimePct != null && supplier.onTimePct < 60) take(25, `Entregó a tiempo solo el ${supplier.onTimePct} %.`);
    else if (supplier.onTimePct != null && supplier.onTimePct < 80) take(10, `Entregó a tiempo el ${supplier.onTimePct} %.`);
  }
  if (supplier.leadDays != null) {
    measured = true;
    if (supplier.leadDays >= 30) take(15, `Tarda ${supplier.leadDays} días en entregar.`);
    else if (supplier.leadDays >= 15) take(5, `Tarda ${supplier.leadDays} días en entregar.`);
  }
  const overdue = (supplier.overdue || []).length;
  if (overdue) { measured = true; take(Math.min(30, overdue * 10), `${overdue} orden${overdue === 1 ? '' : 'es'} atrasada${overdue === 1 ? '' : 's'}${supplier.overdue[0]?.days >= 30 ? ` (una, ${supplier.overdue[0].days} días)` : ''}.`); }
  if (supplier.partial) { measured = true; take(Math.min(20, supplier.partial * 8), `${supplier.partial} entrega${supplier.partial === 1 ? '' : 's'} incompleta${supplier.partial === 1 ? '' : 's'}.`); }
  if (supplier.invoices) {
    measured = true;
    if (supplier.invoiceDiffs) take(Math.min(20, supplier.invoiceDiffs * 8), `${supplier.invoiceDiffs} de ${supplier.invoices} facturas con diferencias de precio o cantidad.`);
    if (supplier.invoiceOpenDiffs) take(10, `${supplier.invoiceOpenDiffs} con diferencias sin resolver.`);
  }
  if (!measured) return { score: null, tone: '', label: 'Sin datos', reasons: ['Aparece cuando haya órdenes confirmadas, recibidas o facturas comparadas.'] };
  score = Math.max(0, Math.min(100, score));
  if (!reasons.length) reasons.push('Cumple: confirma, entrega a tiempo y factura lo pedido.');
  const tone = score >= 70 ? 'verde' : score >= 40 ? 'amarillo' : 'rojo';
  return { score, tone, label: tone === 'verde' ? 'Cumple' : tone === 'amarillo' ? 'A mejorar' : 'Problemas', reasons };
}

/** Fidelización por CANTIDAD de compras de los últimos 12 meses (Felipe: cantidad antes que monto). */
export function loyaltyOf(orders12 = 0, orders = 0) {
  if (orders12 >= 12) return { id: 'clave', label: 'Proveedor clave', note: 'le compramos casi todos los meses' };
  if (orders12 >= 6) return { id: 'frecuente', label: 'Frecuente', note: 'le compramos seguido' };
  if (orders12 >= 2) return { id: 'ocasional', label: 'Ocasional', note: 'algunas compras en el año' };
  if (orders >= 1) return { id: 'esporadico', label: orders12 ? 'Una compra en el año' : 'Sin compras en el año', note: '' };
  return { id: 'nuevo', label: 'Sin compras todavía', note: '' };
}

/**
 * Ranking: primero por CANTIDAD de compras (12 meses, después total), después por monto (dólares; los pesos se pasan
 * con el dólar si viene, si no van después) y por la compra más reciente. Prospectos y descartados al final.
 */
export function rankSuppliers(list = [], { dollar = 0, months = 12, today = '' } = {}) {
  // Cada ficha sale con `period` (lo del período elegido). El dólar solo se usa para ORDENAR: en pantalla los montos
  // en pesos y en dólares se muestran por separado, nunca sumados.
  const withPeriod = list.map((supplier) => ({ ...supplier, period: periodView(supplier, months, today) }));
  const amount = (supplier) => supplier.period.totals.USD + (dollar > 0 ? supplier.period.totals.ARS / dollar : 0);
  const stage = (supplier) => (supplier.estado === 'descartado' ? 2 : supplier.estado === 'prospecto' && !supplier.orders ? 1 : 0);
  return withPeriod.sort((a, b) => stage(a) - stage(b) || b.period.orders - a.period.orders || b.orders - a.orders || amount(b) - amount(a)
    || (dollar > 0 ? 0 : b.period.totals.ARS - a.period.totals.ARS) || String(b.period.lastDay || b.lastDay).localeCompare(String(a.period.lastDay || a.lastDay)) || a.name.localeCompare(b.name, 'es'));
}

/** Filtros de la lista. */
export function filterSuppliers(list = [], { text = '', estado = '', withConditions = '', empresa = '' } = {}) {
  const words = plain(text).trim().split(/\s+/).filter(Boolean);
  return list.filter((supplier) => (!estado || supplier.estado === estado)
    && (!empresa || (empresa === 'sin' ? !(supplier.companies || []).length : (supplier.companies || []).includes(empresa)))
    && (!withConditions || (withConditions === 'sin' ? !hasConditions(supplier.profile) : hasConditions(supplier.profile)))
    && (!words.length || words.every((word) => plain(`${supplier.name} ${supplier.cuit} ${supplier.ciudad} ${supplier.profile?.rubro || ''} ${supplier.profile?.productos || ''} ${supplier.products.map((product) => `${product.sku} ${product.name}`).join(' ')}`).includes(word))));
}

export const hasConditions = (profile = {}) => Boolean(profile && (profile.pago_forma || profile.pago_dias != null || profile.minimo || profile.flete || profile.descuentos || profile.entrega_dias != null));

/** Condiciones en una línea («Transferencia a 30 días · mínimo USD 1.000 · flete a cargo nuestro»). */
export function conditionsText(profile = {}) {
  if (!profile) return '';
  const pay = [profile.pago_forma, profile.pago_dias != null && profile.pago_dias !== '' ? (Number(profile.pago_dias) === 0 ? 'contado' : `a ${profile.pago_dias} días`) : ''].filter(Boolean).join(' ');
  return [pay && `Pago: ${pay}`, profile.minimo && `Mínimo: ${profile.minimo}`, profile.flete && `Flete: ${profile.flete}`, profile.descuentos && `Descuentos: ${profile.descuentos}`, profile.entrega_dias != null && profile.entrega_dias !== '' ? `Entrega prometida: ${profile.entrega_dias} días` : ''].filter(Boolean).join(' · ');
}

// --- Comparar proveedores para un producto ---

/** ¿Este producto del proveedor responde a lo que se busca (SKU exacto, o todas las palabras del nombre)? */
export function productMatches(product = {}, query = '') {
  const code = normCode(query);
  if (code && product.sku && product.sku === code) return true;
  const words = plain(query).split(/[^a-z0-9.]+/).filter((word) => word.length >= 2);
  if (!words.length) return false;
  const text = plain(`${product.sku} ${product.name}`);
  return words.every((word) => text.includes(word));
}

/**
 * Lado a lado: cada proveedor que nos vendió el producto, con último costo, condiciones, plazo real y cumplimiento.
 * También suma los proveedores (o prospectos) cuya ficha dice que lo venden (sin compras: «sin historial»).
 * dollar: para comparar costos en distintas monedas (dólar BNA). Devuelve { rows, recommendation }.
 */
export function compareSuppliers(book = [], query = '', { dollar = 0 } = {}) {
  const asked = String(query || '').trim();
  if (!asked) return { rows: [], recommendation: null };
  const rows = [];
  for (const supplier of book) {
    if (supplier.estado === 'descartado') continue;
    const matches = supplier.products.filter((product) => productMatches(product, asked));
    const listed = !matches.length && productMatches({ name: `${supplier.profile?.productos || ''} ${supplier.profile?.rubro || ''}` }, asked);
    if (!matches.length && !listed) continue;
    const product = matches.sort((a, b) => b.lastDay.localeCompare(a.lastDay))[0] || null;
    const usd = product?.lastCost == null ? null : product.currency === 'USD' ? product.lastCost : dollar > 0 ? product.lastCost / dollar : null;
    rows.push({
      key: supplier.key, name: supplier.name, estado: supplier.estado,
      product: product ? { sku: product.sku, name: product.name, unit: product.unit } : null,
      lastCost: product?.lastCost ?? null, currency: product?.currency || '', costUsd: usd, lastDay: product?.lastDay || '', times: product?.times || 0,
      trend: product && product.firstCost && product.lastCost != null && product.times > 1 ? Math.round(((product.lastCost - product.firstCost) / product.firstCost) * 100) : null,
      leadDays: supplier.leadDays, promisedDays: supplier.profile?.entrega_dias ?? null, onTimePct: supplier.onTimePct, measured: supplier.measured,
      orders: supplier.orders, orders12: supplier.orders12, conditions: conditionsText(supplier.profile), payDays: supplier.profile?.pago_dias ?? null,
      history: Boolean(product),
    });
  }
  rows.sort((a, b) => (a.costUsd ?? Infinity) - (b.costUsd ?? Infinity) || b.orders12 - a.orders12);
  return { rows, recommendation: recommend(rows) };
}

/**
 * Recomendación simple y explicada. Base: el más barato (en dólares). Se cambia por otro si el más barato cumple mal
 * (a tiempo < 60 % con 2+ entregas medidas) y el otro cumple (80 %+) costando hasta 10 % más, o si tarda mucho más y
 * el otro cuesta hasta 5 % más. A igual costo (±2 %), gana el que más le compramos (fidelización) o el que da más días
 * para pagar.
 */
export function recommend(input = []) {
  const rows = input.map((row) => ({ ...row, name: String(row.name || '').replace(/\.+$/, '') }));
  const priced = rows.filter((row) => row.costUsd != null);
  if (!rows.length) return null;
  if (!priced.length) {
    const top = [...rows].sort((a, b) => b.orders12 - a.orders12 || b.orders - a.orders)[0];
    return { key: top.key, name: top.name, reasons: [rows.length > 1 ? 'No hay costos cargados para comparar (o no tenés permiso de costos): se sugiere al que más le compramos.' : 'Es el único proveedor con este producto.'], alternatives: [] };
  }
  const cheapest = priced[0];
  let pick = cheapest;
  const reasons = [];
  const bad = (row) => row.measured >= 2 && row.onTimePct != null && row.onTimePct < 60;
  const slow = (row, other) => row.leadDays != null && other.leadDays != null && row.leadDays > other.leadDays * 1.5 && row.leadDays - other.leadDays >= 7;
  for (const other of priced.slice(1)) {
    const extra = (other.costUsd - cheapest.costUsd) / cheapest.costUsd;
    if (extra > 0.10) break;
    if (bad(cheapest) && !bad(other) && (other.onTimePct ?? 0) >= 80) { pick = other; reasons.push(`${cheapest.name} es ${pctText(extra)} más barato pero entregó a tiempo solo el ${cheapest.onTimePct} % de las veces; ${other.name} el ${other.onTimePct} %.`); break; }
    if (extra > 0.05) continue;
    if (slow(cheapest, other)) { pick = other; reasons.push(`${cheapest.name} es ${pctText(extra)} más barato pero tarda ${cheapest.leadDays} días contra ${other.leadDays} de ${other.name}.`); break; }
    if (extra <= 0.02) {
      if (other.orders12 > cheapest.orders12) { pick = other; reasons.push(`Cuestan casi lo mismo (${pctText(extra)} de diferencia) y a ${other.name} le compramos más seguido (${other.orders12} compras en el año): conviene sostener la relación.`); break; }
      if ((other.payDays ?? -1) > (cheapest.payDays ?? -1) && other.payDays != null) { pick = other; reasons.push(`Cuestan casi lo mismo y ${other.name} da ${other.payDays} días para pagar.`); break; }
    }
  }
  if (pick === cheapest) {
    reasons.push(priced.length > 1 ? `Es el más barato: ${pctText((priced[1].costUsd - cheapest.costUsd) / cheapest.costUsd)} menos que ${priced[1].name}.` : 'Es el único con costo cargado.');
    if (cheapest.onTimePct != null) reasons.push(`${bad(cheapest) ? 'Ojo: entregó' : 'Entregó'} a tiempo el ${cheapest.onTimePct} % de las veces${cheapest.leadDays != null ? `, tarda ${cheapest.leadDays} días` : ''}.`);
  }
  if (pick.lastDay) reasons.push(`Último costo del ${shortDay(pick.lastDay)}: confirmalo antes de pedir.`);
  if (pick.trend != null && Math.abs(pick.trend) >= 5) reasons.push(`Su precio ${pick.trend > 0 ? 'subió' : 'bajó'} ${Math.abs(pick.trend)} % desde la primera compra.`);
  return { key: pick.key, name: pick.name, reasons, alternatives: rows.filter((row) => row.key !== pick.key).map((row) => row.name) };
}

const pctText = (fraction) => `${Math.round(Math.abs(fraction) * 100)} %`;
const shortDay = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(2, 4)}` : '');

// --- Buscar proveedores nuevos ---

/** Rubros para la búsqueda en el mapa (la misma de Prospección): «proveedor X», «distribuidor X», «fabricante X». */
export function supplierSearchTerms(product = '') {
  const base = String(product || '').normalize('NFC').replace(/[^\p{L}\p{N} ]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 26);
  if (!base) return [];
  return [`proveedor ${base}`, `distribuidor ${base}`, `fabricante ${base}`];
}

/**
 * Buscar a mano (5/12, sin raspar sitios ni APIs pagas): sugerencias de búsqueda y links a buscadores públicos.
 * La persona abre el link, mira y, si le sirve, lo guarda como prospecto. La app no lee esas páginas.
 */
export function supplierSearchLinks(product = '', zone = '') {
  const what = String(product || '').replace(/\s+/g, ' ').trim().slice(0, 60);
  if (!what) return [];
  const where = String(zone || '').trim();
  const q = (text) => encodeURIComponent(text);
  const place = where ? ` ${where}` : ' Argentina';
  return [
    { id: 'google', label: `Google: «proveedor ${what}»`, url: `https://www.google.com/search?q=${q(`proveedor ${what}${place}`)}` },
    { id: 'fabricante', label: `Google: «fabricante o importador ${what}»`, url: `https://www.google.com/search?q=${q(`fabricante importador ${what}${place}`)}` },
    { id: 'maps', label: 'Google Maps (mirar en el mapa)', url: `https://www.google.com/maps/search/${q(`${what} distribuidor${place}`)}` },
    { id: 'ml', label: 'Mercado Libre (quién lo vende y a cuánto)', url: `https://listado.mercadolibre.com.ar/${q(what).replace(/%20/g, '-')}` },
    { id: 'linkedin', label: 'LinkedIn (empresas)', url: `https://www.linkedin.com/search/results/companies/?keywords=${q(what)}` },
    { id: 'alibaba', label: 'Alibaba (si conviene importar)', url: `https://www.alibaba.com/trade/search?SearchText=${q(what)}` },
  ];
}

/** Lo que se le pide a Poli para buscar proveedores (el equipo lo manda; Poli nunca contacta a nadie). */
export function poliSearchPrompt(product = '', zone = '') {
  const what = String(product || '').trim();
  if (!what) return '';
  return `Buscame proveedores en Argentina${zone ? ` (cerca de ${zone})` : ''} de ${what}: fabricantes, importadores o distribuidores. Para cada uno: nombre, ciudad, qué vende, web y teléfono si los sabés, y qué conviene preguntarles (precio, mínimo, plazo de entrega, forma de pago y flete). No los contactes: es para que Compras decida.`;
}

/** Una fila de un resultado de búsqueda → prospecto de proveedor (supplier_profiles, estado 'prospecto'). */
export function prospectFromResult(result = {}, product = '') {
  const name = String(result.company || result.name || '').trim();
  return {
    supplier_key: supplierKey(name), name, estado: 'prospecto', origen: 'busqueda',
    telefono: String(result.phone || result.whatsapp || '').slice(0, 60), web: String(result.website || '').slice(0, 200),
    ciudad: String(result.city || result.address || '').slice(0, 120), rubro: String(result.rubro || '').slice(0, 80), productos: String(product || '').slice(0, 200),
  };
}

// --- Contexto para Poli (agente Compras) ---

const ASKS = /\b(proveedor\w*|compras?|compramos|comprarle|orden(es)? de compra|condiciones|plazo de entrega|nos conviene comprar|a quien le compro|a quien comprar)\b/;

/** ¿La pregunta es de proveedores? (palabras de compras o nombra a un proveedor de la libreta). */
export function asksSuppliers(question = '', book = []) {
  const text = plain(question);
  if (ASKS.test(text)) return true;
  return Boolean(namedSuppliers(book, question).length);
}

// Palabras comunes en razones sociales: solas no alcanzan para decir que la pregunta nombra a ese proveedor.
const COMMON = new Set(['quimica', 'quimicos', 'industrial', 'industrias', 'industria', 'argentina', 'argentino', 'plasticos', 'plastico', 'grupo', 'group', 'comercial', 'distribuidora', 'distribuidor', 'importadora', 'hermanos', 'productos', 'proveedor', 'compras', 'empresa', 'sociedad']);

/** Proveedores de la libreta que la pregunta nombra (palabra de 4+ letras de su nombre, o parecido alto). */
export function namedSuppliers(book = [], question = '') {
  const text = ` ${plain(question).replace(/[^a-z0-9]+/g, ' ')} `;
  return book.filter((supplier) => {
    const words = supplier.key.split(' ').filter((word) => word.length >= 4 && !COMMON.has(word));
    return words.some((word) => text.includes(` ${word} `)) || nameScore(supplier.name, question) >= 0.99;
  });
}

const money = (value, currency) => (currency === 'ARS' ? `$ ${Math.round(value).toLocaleString('es-AR')}` : `USD ${Math.round(value).toLocaleString('es-AR')}`);

function supplierLine(supplier) {
  const totals = ['USD', 'ARS'].filter((currency) => supplier.totals[currency] > 0).map((currency) => money(supplier.totals[currency], currency)).join(' + ');
  return [
    `${supplier.name}${supplier.estado !== 'activo' ? ` (${supplier.estado})` : ''}: ${supplier.orders} compras (${supplier.orders12} en 12 meses, ${supplier.loyalty.label.toLowerCase()})`,
    totals && `total ${totals}`,
    supplier.lastDay && `última ${shortDay(supplier.lastDay)}`,
    supplier.leadDays != null && `tarda ${supplier.leadDays} días (real)`,
    supplier.onTimePct != null && `a tiempo ${supplier.onTimePct} %`,
  ].filter(Boolean).join(', ');
}

/** Ficha completa de un proveedor en texto. */
export function supplierDetailText(supplier) {
  const profile = supplier.profile || {};
  const lines = [supplierLine(supplier)];
  if (supplier.cuit) lines.push(`CUIT ${supplier.cuit}`);
  const conditions = conditionsText(profile);
  lines.push(conditions ? `Condiciones: ${conditions}` : 'Condiciones: no cargadas en la ficha (preguntar y cargarlas en Compras → Proveedores).');
  if (profile.productos || profile.rubro) lines.push(`Vende: ${[profile.rubro, profile.productos].filter(Boolean).join(' · ')}`);
  if (supplier.products.length) lines.push(`Productos que le compramos: ${supplier.products.slice(0, 8).map((product) => `${product.sku || product.name}${product.lastCost != null ? ` (último ${money(product.lastCost, product.currency)}${product.unit ? `/${product.unit}` : ''}, ${shortDay(product.lastDay)})` : ''}`).join('; ')}`);
  if (supplier.payments) lines.push(`Pagos registrados en Cobros: ${supplier.payments}`);
  if (profile.notas) lines.push(`Notas de Compras: ${String(profile.notas).slice(0, 400)}`);
  return lines.join('\n  ');
}

/** Texto para el prompt de Poli: los proveedores nombrados en detalle y el ranking por cantidad de compras. */
export function suppliersContext(book = [], question = '', { dollar = 0 } = {}) {
  if (!book.length || !asksSuppliers(question, book)) return '';
  const ranked = rankSuppliers(book, { dollar });
  const named = namedSuppliers(book, question);
  const lines = ['PROVEEDORES (Compras → Proveedores; ranking por CANTIDAD de compras, sin órdenes de práctica ni borradores):'];
  if (named.length) lines.push(...named.slice(0, 3).map((supplier) => `- ${supplierDetailText(supplier)}`));
  const top = ranked.filter((supplier) => supplier.orders && !named.includes(supplier)).slice(0, 8);
  if (top.length) lines.push('Los que más le compramos:', ...top.map((supplier, index) => `${index + 1}. ${supplierLine(supplier)}`));
  const prospects = ranked.filter((supplier) => supplier.estado === 'prospecto' && !supplier.orders).slice(0, 5);
  if (prospects.length) lines.push(`Prospectos de proveedor (sin compras): ${prospects.map((supplier) => `${supplier.name}${supplier.profile?.productos ? ` (${supplier.profile.productos})` : ''}`).join('; ')}`);
  if (!ranked.some((supplier) => supplier.orders)) lines.push('Todavía no hay órdenes de compra reales cargadas: lo que se sabe de cada proveedor sale de su ficha.');
  lines.push('Si falta un dato (condiciones, precio), decilo y sugerí cargarlo en la ficha; nunca contactes a un proveedor solo.');
  return lines.join('\n');
}
