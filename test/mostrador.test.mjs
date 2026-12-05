import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_FAMILY, MOSTRADOR_FAMILIES, addToCart, adjustedLines, asPriced, buildResponse, canMove, cartTotals, depotSummary,
  inbox, invoiceMissing, invoiceText, missingTable, orderLines, presupuestoText, pricedCart, removeFromCart, setQuantity,
} from '../src/mostrador.mjs';
import { filterItems } from '../src/mostrador-store.js';
import { SALES_TABS } from '../src/screen-tabs.mjs';
import { OPT_IN } from '../src/poliplast-app-plan.mjs';
import { canSeeMostrador, withMostrador } from '../src/mostrador-nav.mjs';

// Lista minorista 21 % (1-9 u.) y tramo desde 10 u.; mayorista aparte (igual que currentListPrices).
const rows = [
  { list: 'Minorista', wholesale: false, from: 1, to: 9, gross: 121, net: 100, vat: 0.21, currency: 'USD' },
  { list: 'Minorista', wholesale: false, from: 10, to: null, gross: 110, net: 110 / 1.21, vat: 0.21, currency: 'USD' },
  { list: 'Mayorista', wholesale: true, from: 1, to: null, gross: 96.8, net: 80, vat: 0.21, currency: 'USD' },
];
const resina = { key: 'v1', variant_id: 'v1', sku: 'RE-608-1', name: 'Resina 608 1 kg', rows };
const fibra = { key: 'v2', variant_id: 'v2', sku: 'FV-450', name: 'Fibra 450', rows: [{ list: 'Minorista', wholesale: false, from: 1, to: null, gross: 12.1, net: 10, vat: 0.21, currency: 'USD' }] };
const sinPrecio = { key: 'v3', variant_id: 'v3', sku: 'X-1', name: 'Sin precio', rows: [] };

test('Mostrador: Resinplast es la familia de fábrica y va primero', () => {
  assert.equal(DEFAULT_FAMILY, 'RESINPLAST');
  assert.equal(MOSTRADOR_FAMILIES[0][0], 'RESINPLAST');
});

test('Mostrador: carrito suma, cambia cantidad y quita', () => {
  let cart = addToCart([], resina, 2);
  cart = addToCart(cart, resina);
  assert.equal(cart.length, 1);
  assert.equal(cart[0].quantity, 3);
  cart = addToCart(cart, fibra, 4);
  cart = setQuantity(cart, 'v1', 5);
  assert.equal(cart.find((line) => line.key === 'v1').quantity, 5);
  assert.equal(setQuantity(cart, 'v2', 0).length, 1, 'cantidad 0 lo saca');
  assert.deepEqual(removeFromCart(cart, 'v1').map((line) => line.key), ['v2']);
});

test('Mostrador: totales como el cotizador (lista final con IVA, tramo por cantidad, pesos al BNA)', () => {
  const cart = addToCart(addToCart([], resina, 2), fibra, 3);
  const totals = cartTotals(pricedCart(cart, 'minorista'), 1000);
  assert.equal(totals.gross, 2 * 121 + 3 * 12.1);
  assert.ok(Math.abs(totals.net - (200 + 30)) < 1e-9);
  assert.ok(Math.abs(totals.vat - (totals.gross - totals.net)) < 1e-9);
  assert.equal(totals.ars.gross, totals.gross * 1000);
  // Desde 10 u. entra el tramo de 110.
  const ten = cartTotals(pricedCart(setQuantity(cart, 'v1', 10), 'minorista'));
  assert.equal(ten.gross, 10 * 110 + 3 * 12.1);
  assert.equal(ten.ars, null, 'sin dólar no inventa pesos');
  // Mayorista: la fibra no tiene mayorista y cae en su lista única.
  const may = cartTotals(pricedCart(cart, 'mayorista'));
  assert.ok(Math.abs(may.gross - (2 * 96.8 + 3 * 12.1)) < 1e-9);
});

test('Mostrador: un producto sin precio no rompe el total y queda «a confirmar»', () => {
  const priced = pricedCart(addToCart(addToCart([], resina, 1), sinPrecio, 2), 'minorista');
  const totals = cartTotals(priced);
  assert.equal(totals.gross, 121);
  assert.equal(totals.withoutPrice, 1);
  const text = presupuestoText({ client: 'Taller Náutico', lines: orderLines(priced), rate: 1500, seller: 'Ezequiel', deposito: 'Mar del Plata' });
  assert.match(text, /precio a confirmar/);
  assert.match(text, /Total: USD 121,00/);
  assert.match(text, /Mar del Plata/);
});

test('Mostrador: los renglones guardados congelan el precio y vuelven a dar el mismo total', () => {
  const priced = pricedCart(addToCart(addToCart([], resina, 2), fibra, 3), 'minorista');
  const lines = orderLines(priced);
  assert.equal(lines[0].gross, 121);
  assert.equal(cartTotals(asPriced(lines)).gross, cartTotals(priced).gross);
});

test('Mostrador: depósito «Todo ok» y «Faltantes» → remito ajustado', () => {
  const lines = orderLines(pricedCart(addToCart(addToCart([], resina, 5), fibra, 3), 'minorista'));
  const ok = buildResponse(lines, {}, { by: 'Braian' });
  assert.equal(ok.kind, 'ok');
  assert.deepEqual(adjustedLines(lines, ok).map((line) => line.quantity), [5, 3]);
  // Hay 2 de resina y nada de fibra; un número mayor a lo pedido no cuenta como faltante.
  const falt = buildResponse(lines, { v1: '2', v2: 0 }, { by: 'Braian', nota: 'entra el jueves' });
  assert.equal(falt.kind, 'faltantes');
  assert.equal(falt.lines.length, 2);
  const summary = depotSummary(lines, falt);
  assert.deepEqual(summary.faltantes.map((row) => [row.key, row.hay, row.falta]), [['v1', 2, 3], ['v2', 0, 3]]);
  const final = adjustedLines(lines, falt);
  assert.deepEqual(final.map((line) => [line.key, line.quantity]), [['v1', 2]], 'lo que queda en 0 sale del remito');
  assert.equal(cartTotals(asPriced(final)).gross, 2 * 121);
  assert.equal(buildResponse(lines, { v1: 9 }).kind, 'ok');
});

test('Mostrador: estados permitidos y contadores', () => {
  assert.ok(canMove('pendiente', 'respondido'));
  assert.ok(canMove('respondido', 'confirmado'));
  assert.ok(!canMove('pendiente', 'facturado'), 'no se factura sin la respuesta del depósito');
  assert.ok(!canMove('facturado', 'cancelado'));
  const orders = [
    { estado: 'pendiente', vendedor_email: 'ezequiel@x' },
    { estado: 'respondido', vendedor_email: 'ezequiel@x' },
    { estado: 'respondido', vendedor_email: 'otro@x' },
    { estado: 'confirmado', vendedor_email: 'Ezequiel@x' },
  ];
  assert.deepEqual(inbox(orders, 'ezequiel@x'), { deposito: 1, respondidos: 1, paraFacturar: 1 });
});

test('Mostrador: listo para facturar pide empresa, punto de venta, tipo y CUIT si es FC', () => {
  const lines = orderLines(pricedCart(addToCart([], resina, 2), 'minorista'));
  const order = { numero: 7, cliente: 'Taller', cuit: '', lineas: lines, lineas_finales: lines, deposito: 'Mar del Plata' };
  assert.deepEqual(invoiceMissing(order), ['unidad de negocio', 'punto de venta', 'tipo (FC o COT)']);
  assert.deepEqual(invoiceMissing({ ...order, unidad: 'POLIPLAST', punto_venta: '0006', tipo_comprobante: 'FC' }), ['CUIT del cliente']);
  assert.deepEqual(invoiceMissing({ ...order, unidad: 'POLIPLAST', punto_venta: '0006', tipo_comprobante: 'COT' }), []);
  const text = invoiceText({ ...order, unidad: 'POLIPLAST', punto_venta: '0006', tipo_comprobante: 'COT' }, 1000);
  assert.match(text, /N° 7/);
  assert.match(text, /Punto de venta: 0006 · Tipo: COT/);
  assert.match(text, /neto USD 100,00 \+ IVA 21 %/);
  assert.doesNotMatch(text, /venta sin factura/, "5/12: no se explica qué es la COT");
});

test('Mostrador: búsqueda sin acentos por nombre o SKU y aviso de tabla faltante', () => {
  const items = [{ name: 'Resina Poliéster', sku: 'RE-608', search: 'resina poliester re-608' }, { name: 'Fibra', sku: 'FV', search: 'fibra fv' }];
  assert.equal(filterItems(items, 'poliéster').length, 1);
  assert.equal(filterItems(items, 're-608').length, 1);
  assert.equal(filterItems(items, '').length, 2);
  assert.ok(missingTable({ code: '42P01' }));
  assert.ok(missingTable({ code: 'PGRST205', message: "Could not find the table 'public.mostrador_pedidos'" }));
  assert.ok(!missingTable({ code: '23505', message: 'duplicate' }));
});

test('4/12: Mostrador ya no es pestaña de Ventas: módulo propio solo para administradores y Ezequiel', () => {
  assert.ok(!SALES_TABS.some((tab) => tab.id === 'mostrador'));
  assert.ok(!OPT_IN.has('sales.mostrador'));
  assert.equal(canSeeMostrador({ email: 'ezequiel@grupopoliplast.com.ar' }), true);
  assert.equal(canSeeMostrador({ email: 'EZEQUIEL@grupopoliplast.com.ar ' }), true);
  assert.equal(canSeeMostrador({ email: 'brenda@grupopoliplast.com.ar' }), false);
  assert.equal(canSeeMostrador({ email: 'felipe@grupopoliplast.com.ar', isAdmin: true, previewRole: 'admin' }), true);
  assert.equal(canSeeMostrador({ email: 'felipe@grupopoliplast.com.ar', isAdmin: true, previewRole: 'comercial' }), false, 'mirando como Comercial');
  assert.equal(canSeeMostrador({ email: 'felipe@grupopoliplast.com.ar', isAdmin: true, previewRole: 'person:ezequiel@grupopoliplast.com.ar' }), true, 'mirando como Ezequiel');
  assert.equal(canSeeMostrador({ email: 'felipe@grupopoliplast.com.ar', isAdmin: true, previewRole: 'person:brenda@grupopoliplast.com.ar' }), false);
});

test('4/12: Mostrador va en Vender después de Ventas (Clientes, Presupuestos, Ventas, Mostrador)', () => {
  const item = ['mostrador', 'Mostrador', null];
  const groups = [['Inicio', [['dashboard', 'Inicio']]], ['Vender', [['clients', 'C'], ['quoter', 'P'], ['sales', 'V'], ['tasks', 'T']]], ['Aprender', [['academy', 'A']]]];
  const ids = (list, name) => list.find(([n]) => n === name)[1].map(([id]) => id);
  assert.deepEqual(ids(withMostrador(groups, true, item), 'Vender'), ['clients', 'quoter', 'sales', 'mostrador', 'tasks']);
  assert.deepEqual(ids(withMostrador(groups, false, item), 'Vender'), ['clients', 'quoter', 'sales', 'tasks']);
  // sin Ventas: después de Presupuestos; sin grupo Vender: lo crea después de Inicio
  assert.deepEqual(ids(withMostrador([['Vender', [['clients', 'C'], ['quoter', 'P']]]], true, item), 'Vender'), ['clients', 'quoter', 'mostrador']);
  const created = withMostrador([['Inicio', [['dashboard', 'I']]], ['Depósito', [['entregas', 'E']]]], true, item);
  assert.deepEqual(created.map(([n]) => n), ['Inicio', 'Vender', 'Depósito']);
});
