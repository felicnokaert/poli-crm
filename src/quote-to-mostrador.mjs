// Presupuesto → pedido de Mostrador (5/12, testeo de Felipe). Lógica pura: arma el pedido para el depósito (tabla
// mostrador_pedidos, la misma que carga Vender → Mostrador) con el cliente, CUIT, teléfono, renglones con el precio del
// presupuesto y la condición de pago. NO escribe en Contabilium: la factura o la COT se sigue haciendo allá a mano.
import { DEFAULT_CONDICION, MOSTRADOR_DEPOSITO, condicionLabel, orderLines } from './mostrador.mjs';

const plain = (text) => String(text || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Línea de venta del pedido según la marca/familia de los productos: Resinplast, Imperpur u otra. */
export function lineaFromLines(lines = []) {
  const count = { resinplast: 0, imperpur: 0 };
  for (const line of lines) {
    const text = plain(`${line.brand || ''} ${line.family || ''}`);
    if (text.includes('resinplast')) count.resinplast += 1;
    else if (text.includes('imperpur') || text.includes('carrozado')) count.imperpur += 1;
  }
  if (!count.resinplast && !count.imperpur) return 'otra';
  return count.resinplast >= count.imperpur ? 'resinplast' : 'imperpur';
}

/** Forma de pago del presupuesto → condición del pedido (Efectivo habilita el cobro en caja). */
export function condicionFromPayment(payment = null) {
  if (!payment?.id) return { condicion: DEFAULT_CONDICION, condicion_label: condicionLabel(DEFAULT_CONDICION), efectivo: false };
  const label = String(payment.name || payment.id);
  return { condicion: String(payment.id), condicion_label: label, efectivo: /efectivo/i.test(`${payment.id} ${label}`) };
}

/**
 * Pedido de mostrador desde un presupuesto. lines: los renglones con precio (los mismos que se ven en el presupuesto:
 * `row` congelado o de la lista). Devuelve { order, missing } (missing = lo que falta para mandarlo).
 */
export function mostradorFromQuote({ number = '', client = '', cuit = '', phone = '', mode = 'minorista', payment = null, lines = [], seller = '', nota = '' } = {}) {
  const priced = lines.filter((line) => Number(line.quantity) > 0).map((line) => ({ ...line, variant_id: line.variant_id || line.id || null }));
  const missing = [];
  if (!String(client).trim()) missing.push('el cliente');
  if (!priced.length) missing.push('productos');
  const extra = [number ? `Desde el presupuesto ${number}.` : '', String(nota || '').trim()].filter(Boolean).join(' ');
  const order = {
    vendedor_nombre: String(seller || '').trim(),
    cliente: String(client || '').trim(),
    cuit: String(cuit || '').replace(/\D/g, ''),
    telefono: String(phone || '').trim(),
    deposito: MOSTRADOR_DEPOSITO,
    linea: lineaFromLines(priced),
    modo: mode === 'mayorista' ? 'mayorista' : 'minorista',
    lineas: orderLines(priced),
    nota: extra,
    cobro: condicionFromPayment(payment),
  };
  return { order, missing, withoutPrice: priced.filter((line) => !line.row).length };
}

/** Texto para buscar si ya se mandó (la nota lleva el número del presupuesto). */
export const quoteMarker = (number = '') => (number ? `Desde el presupuesto ${number}.` : '');
