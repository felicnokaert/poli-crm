import test from 'node:test';
import assert from 'node:assert/strict';
import { cobertura, estadoFull, filasFull } from '../src/logistica/stock-full.mjs';
import { loadJsxModule } from './helpers/load-jsx.mjs';

test('FULL: cobertura = stock ÷ venta por día; sin ventas no se calcula', () => {
  assert.equal(cobertura(30, 60), 15);
  assert.equal(cobertura(10, 0), null);
  assert.equal(estadoFull(0, null), 'sin-stock');
  assert.equal(estadoFull(5, 3), 'poco');
  assert.equal(estadoFull(5, null), 'sin-ventas');
  assert.equal(estadoFull(50, 40), 'ok');
});

test('FULL: solo publicaciones fulfillment, por cuenta, lo urgente primero', () => {
  const items = [
    { id: 'A', seller_id: '1', sku: 'S1', title: 'Uno', status: 'active', available_quantity: 100, logistic_type: 'fulfillment' },
    { id: 'B', seller_id: '1', sku: 'S2', title: 'Dos', status: 'active', available_quantity: 0, logistic_type: 'fulfillment' },
    { id: 'C', seller_id: '2', sku: 'S3', title: 'Tres', status: 'active', available_quantity: 5, logistic_type: 'xd_drop_off' },
  ];
  const r = filasFull({ items, economics: [{ id: 'A', units_30d: 30 }, { id: 'B', units_30d: 9 }], cuentas: { 1: 'POLIPLAST SRL' } });
  assert.equal(r.hayDato, true);
  assert.deepEqual(r.filas.map((f) => f.id), ['B', 'A']);
  assert.equal(r.filas[1].dias, 100);
  assert.deepEqual(r.porCuenta, [{ cuenta: 'POLIPLAST SRL', publicaciones: 2, unidades: 100, ventas30: 39, sinStock: 1, poco: 0 }]);
});

test('FULL: sin el dato de logística lo dice (no muestra ceros)', () => {
  const r = filasFull({ items: [{ id: 'A', seller_id: '1', status: 'active', available_quantity: 3 }] });
  assert.equal(r.hayDato, false);
  assert.equal(r.filas.length, 0);
});

test('FULL: pestaña solo para administradores', async () => {
  const { stockExtraTabIds } = await loadJsxModule('src/StockHub.jsx');
  assert.ok(stockExtraTabIds({ isAdmin: true, full: true }).includes('full'));
  assert.ok(!stockExtraTabIds({ isAdmin: false, full: true }).includes('full'));
});

test('Entregas parciales: vendedor por número o por mail, y pedidos de una factura', async () => {
  const { nombreVendedor, nombreDeMail, pedidosDeFactura } = await loadJsxModule('src/EntregasParciales.jsx');
  assert.equal(nombreVendedor('34829', { 34829: 'Brenda' }), 'Brenda');
  assert.equal(nombreVendedor('77', {}), 'Vendedor 77');
  assert.equal(nombreVendedor('0', {}), '');
  assert.equal(nombreDeMail('brenda@grupopoliplast.com.ar'), 'Brenda');
  assert.equal(nombreDeMail('juan.manuel@x.com'), 'Juan Manuel');
  assert.equal(nombreDeMail(''), '');
  const peds = pedidosDeFactura('P|1', [{ factura_id: 'P|1', remito_id: 'r1' }, { factura_id: 'P|2', remito_id: 'r2' }], [{ id: 'r1', codigo: 55, numero: '0001-1' }, { id: 'r2', codigo: 56 }]);
  assert.deepEqual(peds.map((p) => p.codigo), [55]);
});
