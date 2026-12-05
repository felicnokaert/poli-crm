import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CONDICIONES_PAGO, DEFAULT_CONDICION, TIPOS_COMPROBANTE, canEdit, canMove, cartFromOrder, cobroRegistrado, condicionesPago,
  invoiceText, orderCondicion, pricedCart, resendNote, resendPatch, withCondicion, cajaReport,
} from '../src/mostrador.mjs';

const order = {
  id: 'x', numero: 7, estado: 'respondido', linea: 'resinplast', cliente: 'Taller Sur',
  lineas: [{ key: 'a', variant_id: 'v1', sku: 'R-11', name: 'Resina', quantity: 4, gross: 12.1, net: 10, vat: 0.21, currency: 'USD' }],
  respuesta: { kind: 'faltantes', lines: [{ key: 'a', available: 2 }] },
};

test('editar y reenviar: desde respondido o rechazado, vuelve a pendiente sin respuesta', () => {
  assert.ok(canEdit(order));
  assert.ok(canEdit({ estado: 'rechazado' }));
  assert.ok(!canEdit({ estado: 'pendiente' }));
  assert.ok(!canEdit({ estado: 'confirmado' }));
  assert.ok(canMove('respondido', 'pendiente'));
  assert.ok(canMove('rechazado', 'pendiente'));
  assert.ok(canMove('rechazado', 'cancelado'));
  const patch = resendPatch({ cliente: 'Otro', lineas: [] });
  assert.equal(patch.estado, 'pendiente');
  assert.equal(patch.respuesta, null);
  assert.equal(patch.lineas_finales, null);
  assert.equal(patch.cliente, 'Otro');
  assert.match(resendNote(order), /reenvió al depósito \(el depósito había respondido faltantes\)/);
  assert.match(resendNote({ estado: 'rechazado' }), /tras rechazar/);
});

test('el pedido vuelve al carrito con el precio guardado si no hay lista', () => {
  const cart = cartFromOrder(order);
  assert.equal(cart.length, 1);
  assert.equal(cart[0].quantity, 4);
  const priced = pricedCart(cart, 'minorista');
  assert.equal(priced[0].row.gross, 12.1);
  const withRows = cartFromOrder(order, new Map([['v1', [{ list: 'minorista', min: 1, gross: 9 }]]]));
  assert.equal(withRows[0].rows.length, 1);
});

test('condición de pago: cuenta corriente por defecto, suma las del sistema sin repetir', () => {
  assert.equal(DEFAULT_CONDICION, 'cuenta_corriente');
  assert.equal(CONDICIONES_PAGO[0][1], 'Cuenta corriente');
  const list = condicionesPago([{ id: 'transferencia', name: 'Transferencia', active: true }, { id: 'echeq', name: 'E-cheq', active: true }, { id: 'viejo', name: 'Viejo', active: false }]);
  assert.equal(list.filter(([, label]) => label === 'Transferencia').length, 1);
  assert.ok(list.some(([id]) => id === 'echeq'));
  assert.ok(!list.some(([id]) => id === 'viejo'));
  assert.ok(list.some(([, label]) => label === 'Mercado Pago'));
  assert.deepEqual(orderCondicion({}), { condicion: 'cuenta_corriente', label: 'Cuenta corriente', efectivo: false });
  const cobro = withCondicion(null, { condicion: 'mercadopago', efectivo: false });
  assert.equal(cobro.condicion_label, 'Mercado Pago');
  assert.ok(!cobroRegistrado(cobro));
  // Un cobro ya registrado no se pisa al cambiar la condición, y sin monto no aparece en la caja.
  const paid = withCondicion({ medio: 'efectivo', moneda: 'ARS', monto: 500, at: '2026-12-05T12:00:00Z' }, { condicion: 'contado', efectivo: true });
  assert.equal(paid.monto, 500);
  assert.ok(cobroRegistrado(paid));
  assert.ok(orderCondicion({ cobro: { monto: 10 } }).efectivo, 'cobro viejo registrado = pagó en efectivo');
  assert.equal(cajaReport([{ id: 1, cobro }], '', '').rows.length, 0);
});

test('tipo de comprobante: solo «Factura» o «COT», sin explicar qué es la COT', () => {
  assert.deepEqual(TIPOS_COMPROBANTE.map(([, label]) => label), ['Factura', 'COT']);
  const text = invoiceText({ ...order, unidad: 'POLIPLAST', punto_venta: '0011', tipo_comprobante: 'COT' }, 1000);
  assert.doesNotMatch(text, /sin factura/i);
});
