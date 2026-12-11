// Compras → «Subir comprobante de compra» (06/12, Felipe: «adjuntar los comprobantes de compra —facturas, tickets, lo
// que sea—, sacar una foto y que en la foto misma detecte qué es: nafta, un proveedor ya configurado, ropa… La orden de
// compra la traemos del sistema y con la factura comparamos, como las entregas parciales. Si es producto, suma stock»).
// Lógica pura. Reusa: la lectura de la IA (lib/purchase-reader.mjs), la comparación orden ↔ factura
// (src/purchase-match.mjs compareInvoice) y la fila del gasto (src/gastos.mjs gastoRow). El stock y los costos los
// suma SIEMPRE el mismo camino que «Recibir mercadería» (src/purchase-store.js receive): acá solo se arma qué recibir.
import { compareInvoice, nameScore, supplierKey } from './purchase-match.mjs';
import { isOpen } from './purchase-orders.mjs';
import { CATEGORIAS_BASE, EMPRESAS } from './gastos.mjs';

export const CLASES = [['mercaderia', 'Mercadería (suma stock)'], ['gasto', 'Gasto'], ['servicio', 'Servicio']];
// rubro → [rótulo, categoría de Gastos]
export const RUBROS = {
  combustible: ['Combustible', 'combustible'],
  indumentaria: ['Ropa e indumentaria', 'indumentaria'],
  servicios: ['Servicios', 'servicios'],
  mantenimiento: ['Mantenimiento', 'mantenimiento'],
  fletes: ['Fletes y envíos', 'envios'],
  libreria: ['Librería', 'varios'],
  comida: ['Comida', 'comida'],
  otros: ['Otros', 'varios'],
};
export const rubroLabel = (rubro) => RUBROS[rubro]?.[0] || 'Otros';

const plain = (value) => String(value || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

// Señales en el texto del comprobante (proveedor, renglones, notas). La primera que coincide gana.
const SIGNALS = [
  ['gasto', 'combustible', /\b(ypf|shell|axion|puma energy|gulf|nafta|naftas|gasoil|gas oil|diesel|combustible|infinia|v-power|estacion de servicio|surtidor|litros? de (super|premium))\b/],
  ['gasto', 'indumentaria', /\b(ropa|indumentaria|remeras?|chombas?|pantal(on|ones)|camperas?|buzos?|botines?|calzado|zapatos? de seguridad|uniformes?|camisas?|mamelucos?|ropa de trabajo|bordado)\b/],
  ['gasto', 'comida', /\b(restaurante|parrilla|comida|almuerzo|cena|viandas?|cafeteria|panaderia|supermercado|confiteria|pizzeria)\b/],
  ['gasto', 'libreria', /\b(libreria|resmas?|papel a4|lapic(es|eras?)|biromes?|toner|cartuchos? de tinta|carpetas?|utiles)\b/],
  ['gasto', 'fletes', /\b(flete|fletes|transporte|expreso|encomienda|envio|envios|correo|andreani|oca|via cargo|cruz del sur)\b/],
  ['servicio', 'servicios', /\b(edenor|edesur|edea|metrogas|camuzzi|naturgy|aysa|osse|telecom|movistar|fibertel|telefonica|internet|abono mensual|hosting|honorarios|alquiler|expensas|energia electrica)\b/],
  ['gasto', 'mantenimiento', /\b(ferreteria|pintureria|reparacion|mantenimiento|cerrajeria|electricidad|plomeria|corralon)\b/],
];

/**
 * ¿Qué es este comprobante? → { clase, rubro, why }.
 * Manda lo que ya sabemos: si hay una orden abierta de ese proveedor o renglones que son productos del catálogo, es
 * mercadería. Si no, lo que vio la IA (clase/rubro) y, de respaldo, las palabras del comprobante.
 */
export function classifyVoucher(reading = {}, { catalogHits = 0, openOrders = 0, knownSupplier = false } = {}) {
  if (openOrders > 0) return { clase: 'mercaderia', rubro: '', why: `Hay ${openOrders === 1 ? 'una orden de compra abierta' : `${openOrders} órdenes de compra abiertas`} de este proveedor.` };
  if (catalogHits > 0) return { clase: 'mercaderia', rubro: '', why: `${catalogHits} renglón${catalogHits === 1 ? ' es' : 'es son'} productos de nuestro catálogo.` };
  const text = plain([reading.supplier, ...(reading.items || []).map((item) => item.name), reading.notes].join(' '));
  const hit = SIGNALS.find(([, , pattern]) => pattern.test(text));
  if (reading.clase) {
    const rubro = reading.clase === 'mercaderia' ? '' : (reading.rubro || hit?.[1] || 'otros');
    return { clase: reading.clase, rubro, why: reading.clase === 'mercaderia' ? 'La IA lo leyó como compra de productos.' : `La IA lo leyó como ${reading.clase === 'gasto' ? 'gasto' : 'servicio'} de ${rubroLabel(rubro).toLowerCase()}.` };
  }
  if (hit) return { clase: hit[0], rubro: hit[1], why: `Por lo que dice el comprobante: ${rubroLabel(hit[1]).toLowerCase()}.` };
  if (knownSupplier && (reading.items || []).length) return { clase: 'mercaderia', rubro: '', why: 'Es un proveedor al que ya le compramos productos.' };
  if (reading.kind === 'ticket' || !(reading.items || []).length) return { clase: 'gasto', rubro: 'otros', why: 'Es un ticket o no trae productos.' };
  return { clase: 'mercaderia', rubro: '', why: 'Trae renglones de productos.' };
}

/** Categoría de Gastos para un rubro (si la categoría está apagada o no existe, «varios»). */
export function categoriaFor(rubro, categorias = CATEGORIAS_BASE) {
  const wanted = RUBROS[rubro]?.[1] || 'varios';
  const active = categorias.filter((cat) => cat.activa !== false);
  return active.some((cat) => cat.id === wanted) ? wanted : active.some((cat) => cat.id === 'varios') ? 'varios' : (active[0]?.id || '');
}

/** ¿El proveedor del comprobante coincide con este nombre (y CUIT, si los dos lo tienen)? */
export function sameSupplier(reading = {}, name = '', cuit = '') {
  const a = String(reading.cuit || '').replace(/\D/g, '');
  const b = String(cuit || '').replace(/\D/g, '');
  if (a && b) return a === b;
  if (!reading.supplier || !name) return false;
  return supplierKey(reading.supplier) === supplierKey(name) || nameScore(reading.supplier, name) >= 0.6;
}

/** ¿Ya conocemos al proveedor? (órdenes anteriores o ficha en Proveedores). */
export function knownSupplier(reading = {}, { orders = [], profiles = [] } = {}) {
  if (!reading.supplier && !reading.cuit) return null;
  const profile = profiles.find((row) => sameSupplier(reading, row.name || row.supplier_key, row.cuit));
  if (profile) return { name: profile.name || reading.supplier, from: 'ficha' };
  const order = orders.find((row) => !row.is_test && sameSupplier(reading, row.supplier));
  return order ? { name: order.supplier, from: 'ordenes' } : null;
}

const pendingOf = (item) => Math.max(0, (Number(item.quantity) || 0) - (Number(item.received_qty) || 0));

/**
 * Comparación como en las entregas parciales: lo que la factura trae contra lo que FALTA recibir de la orden.
 * Estados por renglón: coincide (llegó lo que faltaba), parcial (llegó menos: la orden sigue abierta con lo que falta),
 * falta (no vino en este comprobante), sobra (vino más de lo pendiente, o algo que no estaba en la orden).
 * receive = cuánto se recibe de ese renglón (nunca más que lo pendiente: lo de más no se suma solo).
 */
export function receiptComparison(order = {}, items = [], reading = {}, codes = [], options = {}) {
  const byId = new Map(items.map((item) => [item.id, item]));
  const pendingItems = items.filter((item) => pendingOf(item) > 0).map((item) => ({ ...item, quantity: pendingOf(item) }));
  const base = compareInvoice(order, pendingItems, reading, codes, options);
  const rows = base.rows.map((row) => {
    if (row.kind === 'falta') return { ...row, state: 'falta', pending: row.item.quantity, billed: 0, receive: 0, extra: 0, original: byId.get(row.item.id) };
    if (row.kind === 'no-pedido') return { ...row, state: 'sobra', pending: 0, billed: Number(row.line.quantity) || 0, receive: 0, extra: Number(row.line.quantity) || 0, original: null };
    const pending = Number(row.item.quantity) || 0;
    const read = Number(row.line.quantity);
    const billed = Number.isFinite(read) && read > 0 ? read : null;
    const receive = billed == null ? pending : Math.min(billed, pending);
    const state = billed == null || billed === pending ? 'coincide' : billed < pending ? 'parcial' : 'sobra';
    return { ...row, state, pending, billed, receive, extra: billed != null && billed > pending ? billed - pending : 0, noQty: billed == null, confirm: row.by === 'nombre' || row.by === 'parecido', priceDiff: row.issues.includes('precio'), original: byId.get(row.item.id) };
  });
  const rank = { sobra: 0, falta: 1, parcial: 2, coincide: 3 };
  rows.sort((a, b) => rank[a.state] - rank[b.state]);
  const counts = rows.reduce((acc, row) => { acc[row.state] = (acc[row.state] || 0) + 1; return acc; }, {});
  const leftAfter = items.reduce((sum, item) => sum + pendingOf(item), 0) - rows.reduce((sum, row) => sum + row.receive, 0);
  return { rows, counts, warnings: base.warnings, notes: base.notes || [], base, complete: leftAfter <= 0.0001 && !counts.sobra, leavesOpen: leftAfter > 0.0001, allMatch: rows.every((row) => row.state === 'coincide' && !row.confirm && !row.priceDiff) && !base.warnings.length };
}

/** Lo que se recibe (mismo formato que «Recibir mercadería»: [{ item, qty }]). */
export function receptionsFrom(comparison = {}, skip = new Set()) {
  return (comparison.rows || []).filter((row) => row.original && row.receive > 0 && !skip.has(row.original.id)).map((row) => ({ item: row.original, qty: row.receive }));
}

/** Órdenes abiertas de este proveedor con algo pendiente, las que más renglones explican primero. */
/** «O/C 870», «OC N° 00000870», «870» → «870» (para reconocer la orden que nombra la factura). */
export const orderRefKey = (text = '') => { const groups = String(text || '').match(/\d+/g) || []; return groups.length ? groups[groups.length - 1].replace(/^0+(?=\d)/, '') : ''; };

export function openOrdersFor(reading = {}, orders = [], items = [], codes = [], options = {}) {
  const named = orderRefKey(reading.orderRef);
  const isNamed = (order) => Boolean(named && orderRefKey(order.number) === named);
  return orders
    .filter((order) => isOpen(order) && (sameSupplier(reading, order.supplier) || isNamed(order)))
    .map((order) => {
      const own = items.filter((item) => item.order_id === order.id);
      if (!own.some((item) => pendingOf(item) > 0)) return null;
      const comparison = receiptComparison(order, own, reading, codes, options);
      return { order, items: own, named: isNamed(order), matched: comparison.rows.filter((row) => row.state !== 'falta' && row.original).length, comparison };
    })
    .filter(Boolean)
    .sort((a, b) => Number(b.named) - Number(a.named) || b.matched - a.matched || String(a.order.eta || '9999').localeCompare(String(b.order.eta || '9999')));
}

/** Número de comprobante comparable: «A 0001-00001234», «0001-1234» y «000100001234» dan «1-1234». */
export function numberKey(number = '') {
  const groups = String(number || '').match(/\d+/g) || [];
  if (!groups.length) return '';
  const strip = (text) => text.replace(/^0+(?=\d)/, '');
  if (groups.length === 1 && groups[0].length >= 9) return `${strip(groups[0].slice(0, -8))}-${strip(groups[0].slice(-8))}`;
  return groups.slice(-2).map(strip).join('-');
}

/**
 * Freno anti duplicado: el mismo archivo (sha256) o el mismo proveedor + número ya cargado como comprobante, en una
 * orden (número de factura) o en Gastos. → { where, text } o null.
 */
export function findDuplicate({ sha = '', reading = {} } = {}, { docs = [], orders = [], gastos = [] } = {}) {
  if (sha) {
    const same = docs.find((row) => row.sha256 && row.sha256 === sha);
    if (same) return { where: 'archivo', text: `Este mismo archivo ya se subió el ${String(same.created_at || '').slice(0, 10).split('-').reverse().join('/')}${same.created_by ? ` (${String(same.created_by).split('@')[0]})` : ''}.` };
  }
  const key = numberKey(reading.number);
  if (!key) return null;
  const doc = docs.find((row) => (row.number_key || numberKey(row.number)) === key && sameSupplier(reading, row.supplier, row.cuit));
  if (doc) return { where: 'comprobante', text: `El comprobante ${reading.number} de ${doc.supplier || reading.supplier} ya está cargado.` };
  const order = orders.find((row) => row.invoice_ref && numberKey(row.invoice_ref) === key && sameSupplier(reading, row.supplier));
  if (order) return { where: 'orden', text: `La factura ${reading.number} ya está en la orden de ${order.supplier}${order.number ? ` (${order.number})` : ''}.` };
  const gasto = gastos.find((row) => !row.anulado && row.numero && numberKey(row.numero) === key && sameSupplier(reading, row.proveedor, row.cuit));
  if (gasto) return { where: 'gasto', text: `Ya hay un gasto con el comprobante ${reading.number} de ${gasto.proveedor || reading.supplier} (${String(gasto.fecha || '').split('-').reverse().join('/')}).` };
  return null;
}

const decimal = (value) => (value == null || value === '' ? '' : String(value).replace('.', ','));
const sumOf = (list = []) => list.reduce((acc, row) => acc + (Number(row) || 0), 0);

/**
 * Formulario de Gastos (el mismo de Administración → Gastos, para gastoRow) a partir de lo que leyó la IA.
 * Crédito fiscal solo con factura A (ticket, B o C: el IVA es costo).
 */
export function gastoFormFromReading(reading = {}, { empresa = 'POLIPLAST', categoria = '', caja = '', medio_pago = '', deposito = '', today = '' } = {}) {
  const rates = reading.ivaRates || [];
  const ivaFromRates = sumOf(rates.map((row) => row.iva));
  const iva = rates.length ? ivaFromRates : reading.taxes?.iva;
  const main = rates.slice().sort((a, b) => (Number(b.neto) || 0) - (Number(a.neto) || 0))[0]?.rate || '';
  const percs = reading.taxes?.percepciones || [];
  const percIva = sumOf(percs.filter((row) => /iva/i.test(row.tipo || '')).map((row) => row.importe));
  const percIibb = sumOf(percs.filter((row) => !/iva|ganancia/i.test(row.tipo || '')).map((row) => row.importe));
  const detail = (reading.items || []).map((item) => item.name).filter(Boolean).slice(0, 3).join(', ');
  return {
    fecha: reading.date || today, empresa: EMPRESAS.some(([id]) => id === empresa) ? empresa : 'POLIPLAST', deposito, categoria,
    proveedor: reading.supplier || '', cuit: reading.cuit || '', numero: reading.number || '',
    descripcion: (detail || (reading.rubro ? rubroLabel(reading.rubro) : '')).slice(0, 300),
    moneda: reading.currency === 'USD' ? 'USD' : 'ARS', total: decimal(reading.total), iva: iva ? decimal(Math.round(iva * 100) / 100) : '',
    medio_pago, caja, comprobante_tipo: reading.kind === 'ticket' ? 'ticket' : reading.kind === 'factura' ? 'factura' : 'otro', leido_ia: true,
    iva_alicuota: main, credito_fiscal: reading.letter === 'A',
    percepcion_iva: percIva ? decimal(percIva) : '', percepcion_iibb: percIibb ? decimal(percIibb) : '', imp_interno: '',
  };
}

/** Fila para purchase_documents (sin importes: el total de una compra es un costo y la tabla la lee toda la oficina). */
export function documentRow({ sha = '', reading = {}, clase = '', rubro = '', bucket = '', path = '', orderId = null, gastoId = null, outcome = '', fileName = '' } = {}) {
  return {
    sha256: sha || null, doc_type: reading.kind || 'otro', letter: reading.letter || null, clase: clase || null, rubro: rubro || null,
    supplier: String(reading.supplier || '').slice(0, 160) || null, supplier_key: supplierKey(reading.supplier || '') || null,
    cuit: String(reading.cuit || '').replace(/\D/g, '').slice(0, 11) || null, number: String(reading.number || '').slice(0, 60) || null,
    number_key: numberKey(reading.number) || null, doc_date: /^\d{4}-\d{2}-\d{2}$/.test(reading.date || '') ? reading.date : null,
    currency: reading.currency || null, bucket: bucket || null, storage_path: path || null, file_name: String(fileName || '').slice(0, 160) || null,
    order_id: orderId, gasto_id: gastoId, outcome: outcome || null,
  };
}
