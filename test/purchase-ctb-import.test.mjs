import test from 'node:test';
import assert from 'node:assert/strict';
import { appStatus, companyFromFile, depotFromText, fileKind, importPlan, importSummary, matchInvoices, parseComprasTable, parseOrdersTable, toDay } from '../src/purchase-ctb-import.mjs';

const ORD = [
  ['Numero Orden', 'Proveedor', 'Documento', 'Area', 'Solicitante', 'Fecha', 'Fecha Entrega', 'Moneda', 'Importe Neto', 'Total', 'Estado', 'Observaciones', 'Cantidad', 'Codigo', 'Nombre', 'Precio Unitario', 'Bonificiacion', 'Iva', 'Subtotal'],
  ['893', 'SPEC CHEM SRL', 'CUIT 30682967664', 'COMPRAS', 'Diego', '11/12/2026', '21/12/2026', 'U$S', 3989.3, 4827.05, 'Pendiente', 'Entrega en Magdalena 966 - Villa Domínico', 470, 'RE-828', 'RESINA', 4.39, 0, 21, 2496.59],
  ['893', 'SPEC CHEM SRL', 'CUIT 30682967664', 'COMPRAS', 'Diego', '11/12/2026', '21/12/2026', 'U$S', 3989.3, 4827.05, 'Pendiente', 'Entrega en Magdalena 966 - Villa Domínico', 200, 'RE-608-CAT', 'CATALIZADOR', 9.63, 0, 21, 2330.46],
  ['894', 'PROSIL SRL', 'CUIT 30699138807', 'COMPRAS', 'Diego', '11/12/2026', '15/12/2026', 'U$S', 285.6, 345.58, 'Pagado', 'Entregar en Transporte Vicente para sucursal Mar del Plata', 60, 'DR-1', 'DESMOLDANTE', 4.76, 10, 21, 345.58],
];
const COM = [
  ['Razon Social', 'Documento', 'Fecha Emision', 'Fecha Contable', 'Tipo', 'Nro Factura', 'Importe', 'Moneda', 'Iva', 'No Gravado', 'Retenciones', 'Descuento Global', 'Total', 'Deposito', 'Categoria', 'Rubro', 'Observaciones', 'Fecha Alta'],
  ['PROSIL SRL', 'CUIT 30699138807', '12/12/2026', '12/12/2026', 'FCA', '00003-00009762', 285.6, 'U$S', 59.98, 0, 0, 0, 360, 'MAR DEL PLATA ', '', '', '', ''],
  ['VIA BARILOCHE', 'CUIT 30643922157', '13/10/2026', '13/10/2026', 'FCA', '08578-00000932', 100, '$', 21, 0, 0, 0, 121, '', '', '', '', ''],
];

test('lee el Excel de órdenes de Contabilium: una orden por número con sus renglones', () => {
  assert.equal(fileKind(ORD), 'ordenes');
  assert.equal(fileKind(COM), 'compras');
  const orders = parseOrdersTable(ORD);
  assert.equal(orders.length, 2);
  assert.equal(orders[0].items.length, 2);
  assert.equal(orders[0].cuit, '30682967664');
  assert.equal(orders[0].currency, 'USD');
  assert.equal(orders[0].depot, 'vd');
  assert.equal(orders[1].depot, 'mdq');
  assert.equal(orders[1].items[0].unit_cost, 4.284); // con la bonificación del 10 %
  assert.equal(toDay('11/12/2026'), '2026-12-11');
});

test('encuentra la factura por CUIT y neto (el total cambia por percepciones)', () => {
  const orders = parseOrdersTable(ORD);
  const { matches, unmatched } = matchInvoices(orders, parseComprasTable(COM));
  assert.equal(matches.get('894').compra.ref, 'FCA 00003-00009762');
  assert.ok(matches.get('894').exact);
  assert.equal(matches.has('893'), false);
  assert.equal(unmatched.length, 1);
});

test('plan: empresa, práctica, factura y depósito; no repite lo que ya está', () => {
  const orders = parseOrdersTable(ORD);
  const matched = matchInvoices(orders, parseComprasTable(COM));
  const plan = importPlan(orders, { company: 'POLIPLAST', matches: matched.matches, practice: true });
  const prosil = plan.create.find((entry) => entry.source.number === '894').row;
  assert.equal(prosil.is_test, true);
  assert.equal(prosil.number, 'OC 894 · Poliplast');
  assert.equal(prosil.paid, true);
  assert.equal(prosil.depot, 'mdq');
  assert.match(prosil.invoice_ref, /^FCA 00003-00009762 · 12\/12\/2026$/);
  const again = importPlan(orders, { company: 'POLIPLAST', matches: matched.matches, practice: true, existing: [{ number: 'OC 894 · Poliplast', company: 'POLIPLAST', is_test: true }] });
  assert.equal(again.create.length, 1);
  assert.equal(again.skip.length, 1);
  const summary = importSummary(orders, new Set(['RE-828']), matched);
  assert.equal(summary.missing.length, 2);
  assert.equal(summary.withoutInvoice.length, 1);
});

test('empresa por el nombre del archivo, depósito y estados', () => {
  assert.equal(companyFromFile('_tmp_Ordenes_13619_20261212.xlsx').company, 'POLIPLAST');
  assert.equal(companyFromFile('Ordenes_99999_20261212.xlsx').company, '');
  assert.equal(depotFromText('Retiro por depósito del proveedor').sure, false);
  assert.deepEqual(appStatus('Conciliado'), { status: 'pedida', paid: true, accepted: true });
  assert.equal(appStatus('Aceptado').accepted, true);
  assert.equal(appStatus('Pendiente').paid, false);
});
