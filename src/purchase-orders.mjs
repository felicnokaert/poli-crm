// Compras → Órdenes de compra (28/11). Lógica pura: estados, atrasos, avance de la recepción, lo que está en camino
// por código y los renglones que se suman al conteo del depósito cuando llega la mercadería.
import { normCode } from './quote-stock.mjs';

export const ORDER_STATUSES = [
  ['borrador', 'Borrador'], ['pedida', 'Pedida'], ['en_camino', 'En camino'],
  ['recibida_parcial', 'Recibida en parte'], ['recibida', 'Recibida'], ['cancelada', 'Cancelada'],
];
export const DEPOTS = [['vd', 'Villa Domínico'], ['mdq', 'Mar del Plata'], ['otro', 'Otro']];
// Depósitos de la app de conteo (ids de la base de conteo).
export const COUNT_DEPOTS = { vd: { id: 'dep-mtkk777i', name: 'Villa Dominico' }, mdq: { id: 'mardel', name: 'Mar del Plata' } };
export const statusLabel = (id) => ORDER_STATUSES.find(([key]) => key === id)?.[1] || id;
export const depotLabel = (id) => DEPOTS.find(([key]) => key === id)?.[1] || id;
const OPEN = new Set(['borrador', 'pedida', 'en_camino', 'recibida_parcial']);
export const isOpen = (order) => OPEN.has(order?.status);

const arDay = (now = Date.now()) => new Date(now - 3 * 3600000).toISOString().slice(0, 10);

/** Avisos de una orden: atrasada (pasó la fecha estimada sin recibir), pagada sin recibir, recibida sin pagar. */
export function orderFlags(order = {}, now = Date.now()) {
  const today = arDay(now);
  const flags = [];
  const open = isOpen(order) && order.status !== 'borrador';
  if (open && order.eta && order.eta < today) {
    const days = Math.round((Date.parse(`${today}T12:00:00Z`) - Date.parse(`${order.eta}T12:00:00Z`)) / 86400000);
    flags.push({ id: 'atrasada', text: `Atrasada ${days} ${days === 1 ? 'día' : 'días'}`, tone: 'danger' });
  }
  if (order.paid && open) flags.push({ id: 'pagada-sin-recibir', text: 'Pagada, sin recibir', tone: 'warn' });
  if (!order.paid && (order.status === 'recibida' || order.status === 'recibida_parcial')) flags.push({ id: 'sin-pagar', text: 'Recibida, sin pagar', tone: 'warn' });
  return flags;
}

/**
 * 05/12 (testeo): avisos de la factura del proveedor.
 * - «Factura con diferencias»: la última factura confirmada quedó con diferencias y nadie las marcó como resueltas
 *   (nota de crédito del proveedor, reclamo, etc.).
 * - «Sin factura»: la orden está pagada o recibida y no tiene factura del proveedor cargada.
 * events = eventos de la orden ('factura' y 'factura-resuelta'), en cualquier orden. Las de práctica no avisan.
 */
export function invoiceFlags(order = {}, events = []) {
  if (order.is_test || order.status === 'cancelada' || order.status === 'borrador') return [];
  const flags = [];
  const mine = events.filter((row) => row.order_id === order.id || row.order_id == null).sort((a, b) => String(b.at || '').localeCompare(String(a.at || '')));
  const lastInvoice = mine.find((row) => row.kind === 'factura');
  const resolved = lastInvoice && mine.some((row) => row.kind === 'factura-resuelta' && String(row.at || '') >= String(lastInvoice.at || ''));
  const diffs = lastInvoice?.detail?.diferencias || [];
  if (lastInvoice && !lastInvoice.detail?.coincide && diffs.length && !resolved) {
    flags.push({ id: 'factura-diferencias', text: `Factura con ${diffs.length} diferencia${diffs.length === 1 ? '' : 's'} sin resolver`, tone: 'danger', diffs });
  }
  const received = order.status === 'recibida' || order.status === 'recibida_parcial';
  if (!String(order.invoice_ref || '').trim() && !lastInvoice && (order.paid || received)) {
    flags.push({ id: 'sin-factura', text: order.paid ? 'Pagada, sin factura del proveedor' : 'Recibida, sin factura del proveedor', tone: 'warn' });
  }
  return flags;
}

// 11/12 (Felipe y Diego): las 4 empresas del grupo que compran. `company` de la orden es texto libre: companyOf lo pasa
// a la clave de Contabilium (POLIPLAST = Poliuretano y Plástico Proyectado SRL; COMARG = Foam Factory Latam;
// FOAMFACTORY = David Alejandro Benosilio; POLIOCHO).
export const COMPANIES = [['POLIPLAST', 'Poliplast'], ['POLIOCHO', 'Poliocho'], ['FOAMFACTORY', 'Foam Factory (Benosilio)'], ['COMARG', 'Comarg (Foam Factory Latam)']];
export const companyLabel = (id) => COMPANIES.find(([key]) => key === id)?.[1] || id || '';
export function companyOf(text = '') {
  const value = String(text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim();
  if (!value) return '';
  if (/\bPOLIOCHO\b|\bP8\b|POLI OCHO/.test(value)) return 'POLIOCHO';
  if (/COMARG|FOAM FACTORY LATAM|FOAMFACTORY LATAM/.test(value)) return 'COMARG';
  if (/FOAM ?FACTORY|BENOSILIO/.test(value)) return 'FOAMFACTORY';
  if (/POLIPLAST|POLIURETANO Y PLASTICO/.test(value)) return 'POLIPLAST';
  return '';
}

// 11/12 (Felipe y Diego: «los estados de la orden iguales a Contabilium, para que coincida todo y más adelante se pueda
// emitir y aceptar por API»): Pendiente → Aceptado → Pagado → Conciliado. Sale de lo que ya se guarda (sin migración):
// Aceptado = el proveedor confirmó (evento 'aceptada') o ya está en camino/recibida; Pagado = marcada pagada;
// Conciliado = la factura del proveedor se comparó y coincidió (o sus diferencias se resolvieron).
// La llegada de la mercadería (en camino, recibida en parte, recibida) sigue aparte: no es un estado de Contabilium.
export const CTB_STATES = [['pendiente', 'Pendiente'], ['aceptado', 'Aceptado'], ['pagado', 'Pagado'], ['conciliado', 'Conciliado']];
export function contabiliumState(order = {}, events = []) {
  if (order.status === 'cancelada') return { id: 'anulada', label: 'Anulada', step: -1 };
  if (order.status === 'borrador') return { id: 'borrador', label: 'Borrador (sin enviar)', step: -1 };
  const mine = events.filter((row) => row.order_id === order.id || row.order_id == null).sort((a, b) => String(b.at || '').localeCompare(String(a.at || '')));
  const lastInvoice = mine.find((row) => row.kind === 'factura');
  const resolved = lastInvoice && mine.some((row) => row.kind === 'factura-resuelta' && String(row.at || '') >= String(lastInvoice.at || ''));
  const reconciled = Boolean(lastInvoice && (lastInvoice.detail?.coincide || resolved));
  const accepted = mine.some((row) => row.kind === 'aceptada') || ['en_camino', 'recibida_parcial', 'recibida'].includes(order.status);
  const id = reconciled ? 'conciliado' : order.paid ? 'pagado' : accepted ? 'aceptado' : 'pendiente';
  const step = CTB_STATES.findIndex(([key]) => key === id);
  return { id, label: CTB_STATES[step][1], step, accepted, paid: Boolean(order.paid), reconciled };
}

/**
 * 11/12 (Felipe y Diego: «importadas y locales van en el mismo circuito; solo se detecta o filtra cuál es cuál»):
 * es importación si tiene gastos de importación cargados o si el origen, el transporte o las notas lo dicen.
 */
export function isImportOrder(order = {}) {
  const imp = order.taxes?.importacion;
  if (imp && (imp.activo || (imp.conceptos || []).length)) return true;
  const text = `${order.origin || ''} ${order.carrier || ''} ${order.tracking || ''} ${order.notes || ''}`.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  return /\b(importacion|importado|import|china|exterior|fob|cif|contenedor|container|despachante|aduana|maritimo|shanghai|ningbo|shenzhen|guangzhou|usa|brasil|alibaba)\b/.test(text);
}

export function orderProgress(items = []) {
  const ordered = items.reduce((sum, item) => sum + (Number(item.quantity) || 0), 0);
  const received = items.reduce((sum, item) => sum + Math.min(Number(item.received_qty) || 0, Number(item.quantity) || 0), 0);
  return { ordered, received, pct: ordered ? Math.round((received / ordered) * 100) : 0 };
}

export function orderTotal(items = []) {
  return items.reduce((sum, item) => sum + (Number(item.unit_cost) || 0) * (Number(item.quantity) || 0), 0);
}

/** Lo que está por llegar, por código (órdenes abiertas, cantidad pedida menos recibida). */
export function incomingByCode(orders = [], items = []) {
  orders = orders.filter((order) => !order?.is_test); // 1/12: las órdenes de práctica no son mercadería en camino
  const open = new Map(orders.filter((order) => isOpen(order) && order.status !== 'borrador').map((order) => [order.id, order]));
  const out = new Map();
  for (const item of items) {
    const order = open.get(item.order_id);
    const code = normCode(item.sku);
    if (!order || !code) continue;
    const pending = Math.max(0, (Number(item.quantity) || 0) - (Number(item.received_qty) || 0));
    if (!pending) continue;
    const current = out.get(code) || { qty: 0, orders: [], eta: '' };
    current.qty += pending;
    current.orders.push(order.number);
    if (order.eta && (!current.eta || order.eta < current.eta)) current.eta = order.eta;
    out.set(code, current);
  }
  return out;
}

/** Estado después de recibir: todo recibido → recibida; algo → recibida_parcial. */
export function statusAfterReception(items = []) {
  const { ordered, received } = orderProgress(items);
  if (ordered > 0 && received >= ordered) return 'recibida';
  return received > 0 ? 'recibida_parcial' : null;
}

/**
 * Renglones para la app de conteo (log del día): suman lo recibido al último conteo de ese depósito.
 * latest: [{ sku, depId, count, unit, cap, category, name }] (latestCounts de stock-model).
 * additions: [{ sku, name, qty, unit }] en la unidad del conteo.
 */
export function countEntries(additions = [], latest = [], { depot = 'vd', who = '', now = Date.now() } = {}) {
  const target = COUNT_DEPOTS[depot];
  if (!target) return [];
  const stamp = new Date(now - 3 * 3600000).toISOString();
  const fecha = `${Number(stamp.slice(8, 10))}/${Number(stamp.slice(5, 7))}/${stamp.slice(0, 4)}`;
  const hora = stamp.slice(11, 16);
  const byCode = new Map(latest.filter((row) => row.depId === target.id).map((row) => [normCode(row.sku), row]));
  return additions.filter((item) => Number(item.qty) > 0 && item.sku).map((item) => {
    const prev = byCode.get(normCode(item.sku));
    const base = Number(prev?.count) || 0;
    return {
      fecha, hora, contador: who ? `Recepción de compra (${who})` : 'Recepción de compra', depId: target.id, depNombre: target.name,
      sku: prev?.sku || item.sku, nombre: prev?.name || item.name || item.sku, unidad: prev?.unit || item.unit || '', cap: prev?.cap || '',
      catNombre: prev?.category || '', subNombre: '', cant: base + Number(item.qty), modo: 'sumar', recepcion: true,
    };
  });
}

export const countLogKey = (depot, who, now = Date.now()) => `log:${COUNT_DEPOTS[depot]?.id}:${who ? `Recepción de compra (${who})` : 'Recepción de compra'}:${arDay(now)}`;

// 1/12 (Felipe: «una versión de prueba de Compras para ver cómo lo haríamos con Diego»): orden de práctica.
export const PRACTICE_ORDER = {
  is_test: true,
  status: 'borrador',
  depot: 'vd',
  supplier: 'PROVEEDOR DE PRUEBA',
  company: 'POLIPLAST',
  origin: 'Buenos Aires',
  carrier: 'Expreso de prueba',
  currency: 'ARS',
  notes: 'Orden de PRÁCTICA: recorrela de punta a punta (pagar, comparar factura, recibir). No suma al stock ni cambia costos. Al terminar, «Borrar orden de práctica».',
};
export function practiceEta(now = Date.now()) {
  return new Date(now - 3 * 3600000 + 7 * 86400000).toISOString().slice(0, 10);
}
export const PRACTICE_STEPS = [
  'Tocá «Practicar» y abrí la orden PRUEBA.',
  'Cambiá cantidades, poné «Llega aprox.» y guardá.',
  'Si querés probar el pago, cargalo en Administración → Pagos → Pagos a proveedores (la orden queda «Pagado»).',
  'Probá «Subir comprobante de compra» con una factura que tengas a mano.',
  '«Recibir mercadería»: poné lo que llegó (probá una parte).',
  'Al terminar, «Borrar orden de práctica».',
];
