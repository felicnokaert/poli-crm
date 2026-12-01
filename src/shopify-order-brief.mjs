// Pedido de Shopify para atender (30/11, Felipe): resumen, productos con SKU, cliente, teléfono y un mensaje
// personalizado listo para copiar o abrir en WhatsApp. No envía nada: lo manda una persona.
import { whatsappLinkWithText } from './prospect-model.mjs';

const text = (value, max = 160) => String(value ?? '').trim().slice(0, max);
const FULFILLMENT = {
  UNFULFILLED: 'Sin preparar', IN_PROGRESS: 'En preparación', PARTIALLY_FULFILLED: 'Despachado en parte', ON_HOLD: 'En espera',
  SCHEDULED: 'Programado', FULFILLED: 'Despachado', RESTOCKED: 'Devuelto al stock', PENDING_FULFILLMENT: 'Pendiente', OPEN: 'Abierto',
};
const RETIRO = /retiro|retirar|pick.?up|sucursal|local|domínico|dominico/i;
const capital = (word = '') => word ? word.charAt(0).toUpperCase() + word.slice(1).toLowerCase() : '';

// Teléfono argentino → +54 9 área número (solo si parece un celular/fijo de 10 dígitos o ya viene con 54).
export function argentinePhone(raw = '') {
  let digits = String(raw).replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (digits.startsWith('54')) digits = digits.slice(2);
  if (digits.startsWith('9') && digits.length === 11) digits = digits.slice(1);
  if (digits.startsWith('0')) digits = digits.slice(1);
  digits = digits.replace(/^(\d{2,4})15(\d{6,8})$/, (all, area, rest) => (area.length + rest.length === 10 ? area + rest : all));
  return digits.length === 10 ? `549${digits}` : '';
}

export function orderBrief(order = {}, { buyer = true } = {}) {
  const ship = order.shippingAddress || {};
  const customer = order.customer || {};
  const items = (order.lineItems?.nodes || []).map((line) => ({ sku: text(line.sku, 60), title: text(line.name, 160), qty: Number(line.quantity) || 0 }));
  const shipping = text(order.shippingLine?.title, 120);
  const pickup = RETIRO.test(shipping);
  const nombre = text(customer.displayName || ship.name || [ship.firstName, ship.lastName].filter(Boolean).join(' '), 120);
  const firstName = capital(text(customer.firstName || ship.firstName || nombre.split(/\s+/)[0], 40));
  const telefono = text(ship.phone || customer.phone || order.phone, 40);
  return {
    id: order.id, name: text(order.name, 20), createdAt: order.createdAt,
    total: Number(order.currentTotalPriceSet?.shopMoney?.amount) || 0,
    estado: FULFILLMENT[order.displayFulfillmentStatus] || text(order.displayFulfillmentStatus, 30),
    entrega: pickup ? 'Retiro en Villa Domínico' : shipping || 'Envío',
    pickup, items, buyer,
    cliente: { nombre, firstName, telefono, email: text(order.email, 120), ciudad: text(ship.city, 80), provincia: text(ship.province, 80), direccion: text(ship.address1, 160) },
    wa: argentinePhone(telefono),
  };
}

const itemsPhrase = (items = []) => {
  const list = items.slice(0, 4).map((item) => `${item.qty} × ${item.title}`);
  if (items.length > 4) list.push(`y ${items.length - 4} producto${items.length - 4 === 1 ? '' : 's'} más`);
  return list.join(', ');
};

// Mensaje para el cliente: saluda por el nombre, nombra el pedido y lo que compró, pide disculpas por la demora y
// propone el próximo paso. No promete fechas ni números de seguimiento que no tenemos.
export function orderMessage(brief = {}, { days = 0 } = {}) {
  const hola = brief.cliente?.firstName ? `Hola ${brief.cliente.firstName}, ¿cómo estás?` : 'Hola, ¿cómo estás?';
  const pedido = `Te escribo de Grupo Poliplast por tu compra en nuestra tienda online (pedido ${brief.name}${brief.items?.length ? `: ${itemsPhrase(brief.items)}` : ''}).`;
  if (brief.pickup) {
    return [hola, pedido, 'Tu pedido te espera para retirar en Villa Domínico (Magdalena 962), de lunes a viernes de 8 a 16 h.', '¿Qué día te queda cómodo pasar? Así lo dejamos preparado.'].join('\n');
  }
  const destino = brief.cliente?.ciudad ? ` a ${brief.cliente.ciudad}` : '';
  return [
    hola, pedido,
    `${days >= 3 ? 'Perdón por la demora. ' : ''}Estamos coordinando el envío${destino} y apenas salga te pasamos el número de seguimiento.`,
    `¿Me confirmás que la dirección de entrega sigue siendo ${brief.cliente?.direccion ? `«${brief.cliente.direccion}»` : 'la que cargaste'} y un horario en que haya alguien para recibirlo?`,
  ].join('\n');
}

export const orderWhatsApp = (brief, message) => (brief?.wa ? whatsappLinkWithText(`+${brief.wa}`, message) : '');
