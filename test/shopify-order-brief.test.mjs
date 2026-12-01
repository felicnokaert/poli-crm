import { test } from 'node:test';
import assert from 'node:assert/strict';
import { argentinePhone, orderBrief, orderMessage, orderWhatsApp } from '../src/shopify-order-brief.mjs';
import { familyOf } from '../src/shopify-family.mjs';

const order = {
  id: 'gid://shopify/Order/7850643423521', name: '#1198', createdAt: '2026-11-15T15:38:13Z', displayFulfillmentStatus: 'IN_PROGRESS',
  currentTotalPriceSet: { shopMoney: { amount: '210141.0' } }, shippingLine: { title: 'Envío a Domicilio Estándar' },
  lineItems: { nodes: [{ sku: 'PR-20MM-1', name: 'Plancha de Poliuretano Aislante Rígida - 20mm', quantity: 4 }, { sku: 'PR-10MM-1', name: 'Plancha - 10mm', quantity: 3 }] },
  customer: { displayName: 'Hernan Pablo Ronda' }, shippingAddress: { name: 'Hernan Pablo Ronda', phone: '2914270913', city: 'Bahia Blanca', province: 'Buenos Aires', address1: 'Calle 123' }, email: 'x@y.com',
};

test('teléfonos argentinos a formato de WhatsApp', () => {
  assert.equal(argentinePhone('2914270913'), '5492914270913');
  assert.equal(argentinePhone('+54 9 11 5262-7555'), '5491152627555');
  assert.equal(argentinePhone('011 15 5262 7555'), '5491152627555');
  assert.equal(argentinePhone('123'), '');
});

test('resumen del pedido con SKU, cliente y mensaje personalizado', () => {
  const brief = orderBrief(order);
  assert.equal(brief.estado, 'En preparación');
  assert.equal(brief.cliente.firstName, 'Hernan');
  assert.equal(brief.items[0].sku, 'PR-20MM-1');
  const message = orderMessage(brief, { days: 15 });
  assert.match(message, /Hola Hernan/);
  assert.match(message, /#1198/);
  assert.match(message, /4 × Plancha/);
  assert.match(message, /Perdón por la demora/);
  assert.match(message, /Bahia Blanca/);
  assert.doesNotMatch(message, /\$|precio/i);
  assert.match(orderWhatsApp(brief, message), /^https:\/\/wa\.me\/5492914270913\?text=/);
});

test('retiro: mensaje con dirección y horario; sin datos del comprador no hay WhatsApp', () => {
  const brief = orderBrief({ ...order, customer: null, shippingAddress: null, shippingLine: { title: 'Retiro en Villa Domínico' } }, { buyer: false });
  assert.equal(brief.pickup, true);
  assert.match(orderMessage(brief), /Magdalena 962/);
  assert.equal(orderWhatsApp(brief, 'x'), '');
});

test('familias de Shopify', () => {
  assert.equal(familyOf({ vendor: 'PENOSIL', product_type: 'espumas de construccion' }).family, 'Penosil');
  assert.equal(familyOf({ vendor: 'Comarg', product_type: '' }).family, 'Hogar');
  assert.equal(familyOf({ vendor: '3M', product_type: 'EPP' }).family, 'EPP');
  assert.equal(familyOf({ vendor: 'Grupo Poliplast', product_type: 'Baldes y botellas' }).family, 'Baldes y envases');
  assert.equal(familyOf({ vendor: 'Grupo Poliplast', product_type: 'Airless' }).family, 'PURMAC y máquinas');
  assert.equal(familyOf({ vendor: 'Grupo Poliplast', product_type: 'resina epoxi' }).family, 'Resinas y fibras');
  assert.equal(familyOf({ vendor: 'Poliplast', product_type: 'Espumas' }).family, 'Poliuretano');
  assert.equal(familyOf({ vendor: 'Grupo Poliplast', product_type: 'Calefacción' }).family, 'PURMAC y máquinas');
  assert.equal(familyOf({ vendor: 'Grupo Poliplast', product_type: 'Pistolas' }).family, 'PURMAC y máquinas');
  assert.equal(familyOf({ vendor: 'Poliplast', product_type: 'Limpieza' }).family, 'Resinas y fibras');
  assert.equal(familyOf({ vendor: 'Grupo Poliplast', product_type: 'Planchas de poliuretano' }).family, 'Poliuretano');
  assert.deepEqual(familyOf({ vendor: 'Grupo Poliplast', product_type: 'cortina pvc' }), { family: 'PVC y pisos', subfamily: 'Cortina pvc' });
});
