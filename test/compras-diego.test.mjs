// 11/12 (Felipe y Diego): Compras con estados de Contabilium, moneda, códigos del proveedor, puntaje y proveedores
// de Contabilium. Ejemplo real: OC 870 de POLIPLAST a UNIPLAST (USD, TC 1650) contra su factura A 0008-00001729 (pesos).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compareInvoice, codesToLearn, exchangeFor } from '../src/purchase-match.mjs';
import { receiptComparison, openOrdersFor, orderRefKey } from '../src/purchase-voucher.mjs';
import { buildSupplierBook, filterSuppliers, supplierScore, rankSuppliers } from '../src/suppliers.mjs';
import { companyOf, contabiliumState, isImportOrder } from '../src/purchase-orders.mjs';
import { docRows, filterDocs } from '../src/purchase-docs.mjs';
import { compraRow, comprasProbePaths, shapeOf } from '../lib/contabilium-compras.mjs';
import { parseReading } from '../lib/purchase-reader.mjs';

const order = { id: 'oc870', number: '00000870', supplier: 'UNIPLAST S A', company: 'POLIPLAST', currency: 'USD', status: 'pedida' };
const items = [
  { id: 'i1', order_id: 'oc870', sku: 'BT0.3R300AL', name: 'Botella de 300 cc', quantity: 500, unit_cost: 0.53, received_qty: 0 },
  { id: 'i2', order_id: 'oc870', sku: '', name: 'BOTELLA TAPA BIDON 1/2LT', quantity: 500, unit_cost: 0.69, received_qty: 0 },
  { id: 'i3', order_id: 'oc870', sku: 'BT1.H06048', name: 'Botella 1 litro reforzada', quantity: 500, unit_cost: 0.70, received_qty: 0 },
  { id: 'i4', order_id: 'oc870', sku: 'B2.BA10046NT', name: 'Bidón de 2 lts', quantity: 200, unit_cost: 1.02, received_qty: 0 },
  { id: 'i5', order_id: 'oc870', sku: 'B2.5C12046N', name: 'Bidón de 2,5 litros', quantity: 200, unit_cost: 1.13, received_qty: 0 },
];
const invoice = {
  supplier: 'UNIPLAST S.A.', cuit: '30663956325', currency: 'ARS', exchangeRate: 1650, orderRef: '870', number: 'A 0008-00001729',
  items: [
    { sku: 'BT0.3R300B46', name: 'BOTELLA 300 B46', quantity: 300, unit_cost: 874.5 },
    { sku: 'BT0.5H3046BLANI', name: 'BOTELLA 500 BLANCA', quantity: 500, unit_cost: 1138.5 },
    { sku: 'BT1.H06046N', name: 'BOTELLA 1 LT', quantity: 504, unit_cost: 1155 },
    { sku: 'B2.BA10046NT', name: 'BIDON 2 LT', quantity: 200, unit_cost: 1683 },
    { sku: 'B2.5C12046N', name: 'BIDON 2,5 LT NATURAL', quantity: 16, unit_cost: 1864.5 },
    { sku: 'TPD46.LEB', name: 'TAPA', quantity: 1546, unit_cost: 0 },
    { sku: 'B2.5C12046B', name: 'BIDON 2,5 LT BLANCO', quantity: 26, unit_cost: 1864.5 },
  ],
};

test('UNIPLAST: factura en pesos contra OC en dólares, códigos distintos y cantidades distintas', () => {
  const result = compareInvoice(order, items, invoice);
  assert.equal(result.exchange.rate, 1650);
  assert.match(result.notes[0], /TC 1\.650 \(de la factura\)/);
  const byItem = Object.fromEntries(result.rows.filter((row) => row.item).map((row) => [row.item.id, row]));
  for (const id of ['i1', 'i2', 'i3', 'i4', 'i5']) assert.ok(byItem[id], `${id} emparejado`);
  assert.ok(!result.rows.some((row) => row.kind === 'falta'), 'nada de la orden queda sin emparejar');
  // Ningún renglón con diferencia de PRECIO: 874,50 / 1650 = 0,53, etc.
  assert.ok(result.rows.every((row) => !row.issues.includes('precio')), 'los precios coinciden pasados a dólares');
  assert.ok(['nombre', 'parecido'].includes(byItem.i1.by)); assert.equal(byItem.i1.line.quantity, 300); assert.ok(byItem.i1.issues.includes('cantidad'));
  assert.equal(byItem.i2.by, 'parecido');
  assert.equal(byItem.i3.line.quantity, 504); assert.ok(byItem.i3.issues.includes('cantidad'));
  assert.equal(byItem.i4.kind, 'ok');
  assert.equal(byItem.i5.line.quantity, 42, '16 natural + 26 blanco suman al mismo renglón'); assert.ok(byItem.i5.issues.includes('cantidad'));
  const tapa = result.rows.find((row) => row.line?.sku === 'TPD46.LEB');
  assert.equal(tapa.kind, 'no-pedido'); assert.equal(tapa.free, true);
  assert.equal(result.matches, false);
  const learn = codesToLearn(result).map((row) => `${row.code}>${row.sku}`);
  assert.ok(learn.includes('BT0.3R300B46>BT0.3R300AL'));
  assert.ok(learn.includes('BT1.H06046N>BT1.H06048'));
});

test('UNIPLAST: recepción contra lo que falta y la orden que nombra la factura va primero', () => {
  const other = { ...order, id: 'otra', number: '00000900' };
  const list = openOrdersFor(invoice, [other, order], [...items, { ...items[0], id: 'x', order_id: 'otra' }], []);
  assert.equal(list[0].order.id, 'oc870');
  assert.equal(orderRefKey('O/C N° 00000870'), '870');
  const comparison = receiptComparison(order, items, invoice, []);
  const rowI1 = comparison.rows.find((row) => row.item?.id === 'i1');
  assert.equal(rowI1.state, 'parcial'); assert.equal(rowI1.receive, 300); assert.equal(rowI1.confirm, true);
  const rowI3 = comparison.rows.find((row) => row.item?.id === 'i3');
  assert.equal(rowI3.state, 'sobra'); assert.equal(rowI3.receive, 500); assert.equal(rowI3.extra, 4);
  assert.equal(comparison.leavesOpen, true);
});

test('«Es este»: vincular a mano manda sobre lo automático; sin tipo de cambio avisa', () => {
  const links = new Map([[1, 'i5']]);
  const result = compareInvoice(order, items, invoice, [], { links });
  assert.equal(result.rows.find((row) => row.item?.id === 'i5').by, 'manual');
  const noRate = compareInvoice(order, items, { ...invoice, exchangeRate: null });
  assert.ok(noRate.warnings.some((text) => /tipo de cambio/.test(text)));
  assert.equal(exchangeFor(order, { currency: 'ARS' }, { fallback: 1500 }).source, 'dólar BNA de hoy (estimado)');
  assert.equal(exchangeFor(order, { currency: 'USD' }).convert, false);
});

test('la IA lee el tipo de cambio y la O/C de la factura', () => {
  const reading = parseReading('{"tipo":"factura","proveedor":"UNIPLAST S A","moneda":"$","tipo_cambio":"1650.0","orden_compra":"870","remito":"0007-5028","items":[]}');
  assert.equal(reading.exchangeRate, 1650);
  assert.equal(reading.orderRef, '870');
  assert.equal(reading.currency, 'ARS');
});

test('estados como Contabilium: Pendiente → Aceptado → Pagado → Conciliado', () => {
  assert.equal(contabiliumState({ id: 'a', status: 'borrador' }).id, 'borrador');
  assert.equal(contabiliumState({ id: 'a', status: 'pedida' }).id, 'pendiente');
  assert.equal(contabiliumState({ id: 'a', status: 'pedida' }, [{ order_id: 'a', kind: 'aceptada', at: '2026-12-01' }]).id, 'aceptado');
  assert.equal(contabiliumState({ id: 'a', status: 'en_camino', paid: true }).id, 'pagado');
  assert.equal(contabiliumState({ id: 'a', status: 'recibida', paid: true }, [{ order_id: 'a', kind: 'factura', at: '2026-12-02', detail: { coincide: true } }]).id, 'conciliado');
  assert.equal(contabiliumState({ id: 'a', status: 'cancelada' }).id, 'anulada');
});

test('empresa del grupo e importación', () => {
  assert.equal(companyOf('Poliuretano y Plástico Proyectado SRL'), 'POLIPLAST');
  assert.equal(companyOf('poliocho'), 'POLIOCHO');
  assert.equal(companyOf('Foam Factory Latam'), 'COMARG');
  assert.equal(companyOf('FOAMFACTORY'), 'FOAMFACTORY');
  assert.equal(companyOf('otra'), '');
  assert.equal(isImportOrder({ origin: 'Ningbo, China' }), true);
  assert.equal(isImportOrder({ origin: 'Quilmes' }), false);
  assert.equal(isImportOrder({ taxes: { importacion: { activo: true } } }), true);
});

test('BUG 11/12: los proveedores traídos de Contabilium aparecen en la lista, con su empresa', () => {
  const directory = [
    { name: 'UNIPLAST S A', cuit: '30663956325', companies: ['POLIPLAST', 'POLIOCHO'], telefono: '11' },
    { name: 'QUIMICA SUR SRL', cuit: '30111111111', companies: ['FOAMFACTORY'] },
  ];
  const book = buildSupplierBook({ orders: [{ ...order, status: 'recibida', ordered_at: '2026-11-13', eta: '2026-11-20' }], items, directory, today: '2026-12-11' });
  assert.equal(book.length, 2, 'UNIPLAST se une con su orden; Química Sur entra sola');
  const ranked = rankSuppliers(book, { today: '2026-12-11' });
  assert.equal(filterSuppliers(ranked, { estado: 'activo' }).length, 2);
  assert.deepEqual(filterSuppliers(ranked, { empresa: 'FOAMFACTORY' }).map((row) => row.name), ['QUIMICA SUR SRL']);
  const uniplast = book.find((row) => row.name.startsWith('UNIPLAST'));
  assert.deepEqual(uniplast.companies, ['POLIPLAST', 'POLIOCHO']);
  assert.equal(uniplast.cuit, '30663956325');
  assert.equal(book.find((row) => row.name.startsWith('QUIMICA')).origen, 'contabilium');
});

test('puntaje del proveedor: sin datos, cumple y con problemas', () => {
  assert.equal(supplierScore({}).score, null);
  assert.equal(supplierScore({ measured: 3, onTimePct: 100, leadDays: 5 }).tone, 'verde');
  const bad = supplierScore({ measured: 3, onTimePct: 40, leadDays: 30, confirmSamples: 2, confirmDays: 20, partial: 2, invoices: 2, invoiceDiffs: 2 });
  assert.equal(bad.tone, 'rojo');
  assert.ok(bad.reasons.some((text) => /confirmar/.test(text)));
});

test('Compras (comprobantes): empresa de la orden, con y sin stock, y lo de Contabilium', () => {
  const docs = [
    { id: 'd1', clase: 'mercaderia', supplier: 'UNIPLAST', doc_type: 'factura', letter: 'A', number: '0008-00001729', order_id: 'oc870', created_at: '2026-12-10T10:00:00Z' },
    { id: 'd2', clase: 'gasto', supplier: 'YPF', doc_type: 'ticket', gasto_id: 'g1', created_at: '2026-12-09T10:00:00Z' },
  ];
  const rows = docRows(docs, { orders: [order], gastos: new Map([['g1', 'POLIOCHO']]), mirror: [{ kind: 'compra', company: 'COMARG', id: '5', numero: '1', fecha: '2026-12-01', proveedor: 'X' }, { kind: 'oc', company: 'COMARG', id: '6' }] });
  assert.equal(rows.length, 3, 'las OC de Contabilium no van en comprobantes');
  assert.equal(filterDocs(rows, { clase: 'stock' }).length, 2);
  assert.equal(filterDocs(rows, { clase: 'sin-stock' })[0].empresa, 'POLIOCHO');
  assert.equal(filterDocs(rows, { empresa: 'POLIPLAST' })[0].orderNumber, '00000870');
});

test('Contabilium: rutas a probar y lectura tolerante de una compra', () => {
  const paths = comprasProbePaths('2026-10-01', '2026-12-11');
  assert.ok(paths.some(([kind]) => kind === 'oc') && paths.some(([kind]) => kind === 'compra'));
  assert.ok(paths.every(([, path]) => path.startsWith('/api/') && /page=1&pageSize=5/.test(path)));
  const row = compraRow({ Id: 870, Numero: '00000870', FechaEmision: '2026-11-13T00:00:00', RazonSocial: 'UNIPLAST S A', NroDoc: '30-66395632-5', IDMoneda: 2, TipoDeCambio: 1650, Estado: 'Pendiente' }, 'POLIPLAST', 'oc');
  assert.equal(row.id, '870'); assert.equal(row.cuit, '30663956325'); assert.equal(row.moneda, 'USD'); assert.equal(row.estado, 'Pendiente'); assert.equal(row.fecha, '2026-11-13');
  assert.equal(compraRow({}, 'X'), null);
  assert.match(shapeOf({ Items: [{ Id: 1, Nombre: 'a' }] }), /Id:number, Nombre:string/);
});

test('soltar archivos: solo PDF y fotos; tipos de adjunto de la orden', async () => {
  const { filesFrom } = await (await import('./helpers/load-jsx.mjs')).loadJsxModule('src/FileDrop.jsx');
  const files = filesFrom({ dataTransfer: { files: [{ name: 'fc.pdf', type: 'application/pdf' }, { name: 'a.zip', type: 'application/zip' }, { name: 'foto.HEIC', type: '' }] } });
  assert.deepEqual(files.map((file) => file.name), ['fc.pdf', 'foto.HEIC']);
  const { ATTACH_KINDS, attachLabel } = await import('../src/purchase-voucher-data.js');
  assert.ok(ATTACH_KINDS.some(([id]) => id === 'orden_compra') && ATTACH_KINDS.some(([id]) => id === 'remito'));
  assert.equal(attachLabel('factura'), 'Factura del proveedor');
});
