// Cobros → Salidas → «Pago a proveedor» (5/12, lunes-compras). Lógica pura (sin base ni pantalla).
// Un pago a proveedor queda en recibos.pagos_proveedor con su forma de pago, la caja de donde sale, el comprobante
// adjunto (transferencia, foto del cheque) y las órdenes de compra que cancela (antes era texto libre en «Cancela»).
// - La caja se descuenta con un movimiento (concepto pago_proveedor, pago_proveedor_id).
// - Cheque o e-cheq PROPIO diferido: la caja se descuenta el día que se cobra el cheque, no el día del pago.
// - Las órdenes elegidas pasan a «Pagada» con fecha y referencia del pago (purchase_orders.paid/paid_at/payment_ref).
// Nada se escribe en Contabilium.
import { DATE, parseMonto, r2 } from './cobros-logic.mjs';
import { supplierKey } from './purchase-match.mjs';

export const FORMAS_PAGO_PROVEEDOR = [
  ['transferencia', 'Transferencia'], ['cheque_propio', 'Cheque propio'], ['echeq_propio', 'E-cheq propio'], ['efectivo', 'Efectivo'], ['otro', 'Otro'],
];
export const formaNombre = (id) => FORMAS_PAGO_PROVEEDOR.find(([key]) => key === id)?.[1] || 'Otro';
export const esChequePropio = (forma) => forma === 'cheque_propio' || forma === 'echeq_propio';
const COMPRADA = new Set(['pedida', 'en_camino', 'recibida_parcial', 'recibida']);
const corto = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(2, 4)}` : '');

/** Día en que la plata sale de la caja: el del cobro del cheque propio, o el del pago. */
export function fechaDeCaja({ forma = '', fecha = '', cheque_fecha_cobro = '' } = {}) {
  return esChequePropio(forma) && DATE.test(cheque_fecha_cobro || '') ? cheque_fecha_cobro : fecha;
}

/** Órdenes de este proveedor que se pueden cancelar con un pago: compradas (no borrador ni cancelada), sin pagar, no de práctica. */
export function ordenesParaPagar(orders = [], proveedor = '') {
  const key = supplierKey(proveedor);
  if (!key) return [];
  return orders
    .filter((order) => order && !order.is_test && !order.paid && COMPRADA.has(order.status) && supplierKey(order.supplier) === key)
    .sort((a, b) => String(a.ordered_at || a.created_at || '').localeCompare(String(b.ordered_at || b.created_at || '')));
}

/** Proveedores con órdenes sin pagar (para sugerir al escribir). */
export function proveedoresConDeuda(orders = []) {
  const map = new Map();
  for (const order of orders) {
    if (!order || order.is_test || order.paid || !COMPRADA.has(order.status)) continue;
    const key = supplierKey(order.supplier);
    if (!key) continue;
    const row = map.get(key) || { key, name: String(order.supplier).trim(), count: 0 };
    row.count += 1;
    map.set(key, row);
  }
  return [...map.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'es'));
}

/** Referencia que queda en la orden de compra (payment_ref) y en el movimiento de caja. */
export function referenciaPago({ numero = '', forma = '', cheque_nro = '', cheque_fecha_cobro = '' } = {}) {
  const base = `Pago a proveedor N° ${numero}`;
  if (esChequePropio(forma)) return `${base} · ${formaNombre(forma)}${cheque_nro ? ` N° ${cheque_nro}` : ''}${cheque_fecha_cobro ? ` (cobra ${corto(cheque_fecha_cobro)})` : ''}`;
  return `${base} · ${formaNombre(forma)}`;
}

const TIPOS_ARCHIVO = /^(application\/pdf|image\/(jpeg|png|webp|heic|heif))$/i;
const EXT_OK = /\.(pdf|jpe?g|png|webp|heic|heif)$/i;
export const MAX_COMPROBANTE = 10 * 1024 * 1024;

/** ¿El archivo del comprobante sirve? Devuelve '' o el motivo. */
export function problemaComprobante(file) {
  if (!file) return '';
  if (file.size > MAX_COMPROBANTE) return 'El comprobante pesa más de 10 MB.';
  if (!TIPOS_ARCHIVO.test(file.type || '') && !EXT_OK.test(file.name || '')) return 'El comprobante tiene que ser PDF o foto (JPG, PNG, WEBP, HEIC).';
  return '';
}

/** Ruta en el bucket recibos-comprobantes (sin nombres de proveedores ni personas). */
export function rutaComprobante(fecha = '', id = '', nombre = '') {
  const ext = (String(nombre).match(/\.([a-z0-9]{2,5})$/i)?.[1] || 'pdf').toLowerCase();
  return `pagos-proveedor/${String(fecha).slice(0, 7) || 'sin-fecha'}/${id}.${ext}`;
}

/**
 * Valida el formulario y arma el pago, el movimiento de caja y qué órdenes se cancelan.
 * form: { proveedor, fecha, cajaId, forma, importe (bruto), retenciones, cheque_nro, cheque_banco, cheque_fecha_cobro, referencia, detalle, ordenes: [ids] }
 * cajas: lista de recibos.cajas; orders: purchase_orders visibles. Devuelve { pago, mov, ordenes } o { error }.
 */
export function pagoProveedorDesde(form = {}, { cajas = [], orders = [], numero = 1, id = '', userId = null } = {}) {
  const proveedor = String(form.proveedor || '').trim();
  if (!proveedor) return { error: 'Indicá a qué proveedor se le pagó.' };
  if (!DATE.test(form.fecha || '')) return { error: 'La fecha del pago no es válida.' };
  const caja = cajas.find((row) => row.id === form.cajaId);
  if (!caja) return { error: 'Elegí de qué caja o banco sale la plata.' };
  const bruto = parseMonto(form.importe);
  if (!(bruto > 0)) return { error: 'El importe no es válido.' };
  const ret = String(form.retenciones ?? '').trim() === '' ? 0 : parseMonto(form.retenciones);
  if (ret == null || ret < 0) return { error: 'Las retenciones no son válidas.' };
  if (ret >= bruto) return { error: 'Las retenciones no pueden ser iguales o mayores al importe.' };
  const forma = FORMAS_PAGO_PROVEEDOR.some(([key]) => key === form.forma) ? form.forma : 'transferencia';
  const cheque = esChequePropio(forma);
  if (cheque) {
    if (!String(form.cheque_nro || '').trim()) return { error: 'Falta el número del cheque.' };
    if (!DATE.test(form.cheque_fecha_cobro || '')) return { error: 'Falta la fecha de cobro del cheque (cuándo lo cobra el proveedor).' };
    if (form.cheque_fecha_cobro < form.fecha) return { error: 'La fecha de cobro del cheque no puede ser anterior al pago.' };
  }
  if (forma === 'efectivo' && caja.tipo && caja.tipo !== 'caja') return { error: 'Un pago en efectivo sale de una caja de efectivo, no de un banco.' };
  const pagables = new Map(ordenesParaPagar(orders, proveedor).map((order) => [order.id, order]));
  const ids = [...new Set((form.ordenes || []).filter(Boolean))];
  const ajena = ids.find((orderId) => !pagables.has(orderId));
  if (ajena) return { error: 'Una de las órdenes elegidas ya está pagada o es de otro proveedor. Volvé a elegirlas.' };
  const monedas = new Set(ids.map((orderId) => pagables.get(orderId).currency || 'USD'));
  const neto = r2(bruto - ret);
  const datos = { numero, forma, cheque_nro: String(form.cheque_nro || '').trim(), cheque_fecha_cobro: cheque ? form.cheque_fecha_cobro : '' };
  const referencia = referenciaPago(datos);
  const detalle = String(form.detalle || '').trim();
  const pago = {
    ...(id ? { id } : {}),
    numero, fecha: form.fecha, proveedor: proveedor.slice(0, 160), unidad_id: caja.unidad_id || null, moneda: caja.moneda === 'USD' ? 'USD' : 'ARS',
    importe_bruto: r2(bruto), retenciones: r2(ret), neto,
    referencia: String(form.referencia || '').trim().slice(0, 120) || null, detalle: detalle.slice(0, 500) || null,
    forma, caja_id: caja.id,
    cheque_nro: cheque ? datos.cheque_nro.slice(0, 40) : null,
    cheque_banco: cheque ? String(form.cheque_banco || '').trim().slice(0, 80) || null : null,
    cheque_fecha_cobro: cheque ? form.cheque_fecha_cobro : null,
    ordenes: ids, creado_por: userId,
  };
  const mov = {
    caja_id: caja.id, fecha: fechaDeCaja(pago), importe: -neto, concepto: 'pago_proveedor', contraparte: pago.proveedor,
    referencia: referencia.slice(0, 120), descripcion: detalle.slice(0, 300) || null, creado_por: userId,
    ...(id ? { pago_proveedor_id: id } : {}),
  };
  const avisos = [];
  if (ids.length && [...monedas].some((moneda) => moneda !== pago.moneda)) avisos.push(`Ojo: alguna orden está en ${[...monedas].join(' y ')} y el pago sale de una caja en ${pago.moneda}.`);
  if (cheque && pago.cheque_fecha_cobro > pago.fecha) avisos.push(`La caja se descuenta el ${corto(pago.cheque_fecha_cobro)}, cuando se cobra el cheque.`);
  return { pago, mov, ordenes: ids, referencia, avisos };
}

/** Lo que se escribe en cada orden que cancela el pago. */
export function ordenPagada(pago = {}, referencia = '') {
  return { paid: true, paid_at: pago.fecha, payment_ref: String(referencia).slice(0, 200), pago_proveedor_id: pago.id || null };
}

/** Cheques propios entregados que todavía no se cobraron (la caja los descuenta en su fecha). */
export function chequesPorCobrar(pagos = [], hoy = '') {
  return pagos
    .filter((pago) => !pago.anulada && esChequePropio(pago.forma) && pago.cheque_fecha_cobro && pago.cheque_fecha_cobro > hoy)
    .sort((a, b) => a.cheque_fecha_cobro.localeCompare(b.cheque_fecha_cobro));
}

/** Totales de los cheques por cobrar, por moneda. */
export function totalPorCobrar(cheques = []) {
  return cheques.reduce((acc, pago) => { const moneda = pago.moneda === 'USD' ? 'USD' : 'ARS'; acc[moneda] = r2(acc[moneda] + (Number(pago.neto) || 0)); return acc; }, { ARS: 0, USD: 0 });
}
