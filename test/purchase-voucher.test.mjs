// Compras → «Subir comprobante de compra» (06/12): clasificación, comparación con entregas parciales, freno de
// duplicados, gasto desde la lectura y que la mercadería se reciba por el MISMO camino que «Recibir mercadería».
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseReading } from '../lib/purchase-reader.mjs';
import { categoriaFor, classifyVoucher, documentRow, findDuplicate, gastoFormFromReading, knownSupplier, numberKey, openOrdersFor, receiptComparison, receptionsFrom } from '../src/purchase-voucher.mjs';
import { gastoRow } from '../src/gastos.mjs';

test('el lector suma clase, rubro, ticket y el IVA por alícuota', () => {
  const reading = parseReading('{"tipo":"ticket","clase":"gasto","rubro":"Librería","proveedor":"YPF","total":"45.000,00","iva_alicuotas":[{"alicuota":"21%","neto":"37.190,08","iva":"7.809,92"},{"alicuota":"9","iva":1}],"items":[]}');
  assert.equal(reading.kind, 'ticket');
  assert.equal(reading.clase, 'gasto');
  assert.equal(reading.rubro, 'libreria');
  assert.deepEqual(reading.ivaRates, [{ rate: '21', neto: 37190.08, iva: 7809.92 }]);
  const unknown = parseReading('{"clase":"inventada","rubro":"x"}');
  assert.equal(unknown.clase, '');
  assert.equal(unknown.rubro, '');
});

test('clasificación: orden abierta o catálogo mandan; nafta y ropa son gastos; luz es servicio', () => {
  const nafta = { supplier: 'YPF Estación de servicio', kind: 'ticket', items: [{ name: 'Nafta Infinia 40 L' }] };
  assert.deepEqual(classifyVoucher(nafta), { clase: 'gasto', rubro: 'combustible', why: 'Por lo que dice el comprobante: combustible.' });
  assert.equal(classifyVoucher({ supplier: 'Textil Sur', items: [{ name: 'Remera de trabajo bordada' }] }).rubro, 'indumentaria');
  assert.equal(classifyVoucher({ supplier: 'Edenor SA', items: [] }).clase, 'servicio');
  // Aunque diga «flete», si hay orden abierta del proveedor es mercadería.
  assert.equal(classifyVoucher({ supplier: 'MAS TIN', items: [{ name: 'Flete' }] }, { openOrders: 1 }).clase, 'mercaderia');
  assert.equal(classifyVoucher({ supplier: 'Química X', items: [{ name: 'Poliol' }] }, { catalogHits: 2 }).clase, 'mercaderia');
  // Lo que vio la IA vale si no hay señales más fuertes.
  assert.equal(classifyVoucher({ supplier: 'Otro', clase: 'gasto', rubro: 'comida', items: [] }).rubro, 'comida');
  assert.equal(classifyVoucher({ supplier: 'Desconocido', kind: 'ticket', items: [] }).clase, 'gasto');
  assert.equal(classifyVoucher({ supplier: 'Plásticos SA', kind: 'factura', items: [{ name: 'Tapa 20 L' }] }).clase, 'mercaderia');
});

test('rubro → categoría de Gastos (y «varios» si no está)', () => {
  assert.equal(categoriaFor('combustible'), 'combustible');
  assert.equal(categoriaFor('fletes'), 'envios');
  assert.equal(categoriaFor('libreria'), 'varios');
  assert.equal(categoriaFor('combustible', [{ id: 'combustible', activa: false }, { id: 'varios' }]), 'varios');
});

const order = { id: 'o1', supplier: 'MAS TIN S.A.', status: 'pedida', currency: 'USD', depot: 'vd' };
const items = [
  { id: 'a', order_id: 'o1', sku: 'PS-EASY-1', name: 'Easyspray', quantity: 24, received_qty: 0, unit_cost: 10 },
  { id: 'b', order_id: 'o1', sku: 'PS-PU46-1', name: 'Espuma PU-46', quantity: 12, received_qty: 6, unit_cost: 5 },
  { id: 'c', order_id: 'o1', sku: 'PS-L47-1', name: 'Limpiador', quantity: 10, received_qty: 0, unit_cost: 3 },
  { id: 'd', order_id: 'o1', sku: 'PS-OK', name: 'Ya recibido', quantity: 5, received_qty: 5 },
];

test('comparación como entregas parciales: coincide, parcial, falta y sobra contra lo pendiente', () => {
  const reading = { supplier: 'Mas Tin SA', currency: 'USD', items: [
    { sku: 'PS-EASY-1', name: 'Easyspray', quantity: 12, unit_cost: 10 }, // pedidos 24 → llegó parcial
    { sku: 'PS-PU46-1', name: 'Espuma', quantity: 6, unit_cost: 5 },      // faltaban 6 → coincide
    { sku: 'XX-9', name: 'Pistola', quantity: 1, unit_cost: 50 },         // no estaba → sobra
  ] };
  const result = receiptComparison(order, items, reading);
  const by = Object.fromEntries(result.rows.map((row) => [row.item?.id || row.line?.sku, row]));
  assert.equal(by.a.state, 'parcial');
  assert.equal(by.a.receive, 12);
  assert.equal(by.b.state, 'coincide');
  assert.equal(by.b.pending, 6);
  assert.equal(by.c.state, 'falta');
  assert.equal(by['XX-9'].state, 'sobra');
  assert.equal(by['XX-9'].receive, 0);
  assert.equal(result.rows.some((row) => row.item?.id === 'd'), false, 'lo ya recibido no se compara');
  assert.equal(result.leavesOpen, true);
  assert.equal(result.allMatch, false);
  const receptions = receptionsFrom(result);
  assert.deepEqual(receptions.map(({ item, qty }) => [item.id, qty, item.quantity]), [['a', 12, 24], ['b', 6, 12]], 'recibe sobre el renglón original');
});

test('si vino de más se recibe solo lo pendiente; sin cantidad leída se toma lo pendiente', () => {
  const result = receiptComparison(order, items.slice(0, 2), { supplier: 'MAS TIN', items: [{ sku: 'PS-EASY-1', name: 'Easyspray', quantity: 30 }, { sku: 'PS-PU46-1', name: 'Espuma' }] });
  const a = result.rows.find((row) => row.item?.id === 'a');
  assert.equal(a.state, 'sobra');
  assert.equal(a.receive, 24);
  assert.equal(a.extra, 6);
  const b = result.rows.find((row) => row.item?.id === 'b');
  assert.equal(b.noQty, true);
  assert.equal(b.receive, 6);
});

test('órdenes abiertas del mismo proveedor (por nombre o CUIT), la que más explica primero', () => {
  const orders = [order, { id: 'o2', supplier: 'Otro SRL', status: 'pedida' }, { id: 'o3', supplier: 'MAS TIN', status: 'recibida' }, { id: 'o4', supplier: 'Mas Tin', status: 'borrador' }];
  const all = [...items, { id: 'x', order_id: 'o4', sku: 'ZZ', name: 'Otra cosa', quantity: 1, received_qty: 0 }];
  const found = openOrdersFor({ supplier: 'MAS-TIN S.R.L.', items: [{ sku: 'PS-EASY-1', name: 'Easyspray', quantity: 1 }] }, orders, all);
  assert.deepEqual(found.map((row) => row.order.id), ['o1', 'o4']);
  assert.equal(found[0].matched, 1);
});

test('número comparable y freno de duplicados (archivo, comprobante, orden y gasto)', () => {
  assert.equal(numberKey('A 0001-00001234'), '1-1234');
  assert.equal(numberKey('0001-1234'), '1-1234');
  assert.equal(numberKey('000100001234'), '1-1234');
  assert.equal(numberKey(''), '');
  const reading = { supplier: 'YPF S.A.', cuit: '30546689979', number: 'B 0012-00004567' };
  assert.match(findDuplicate({ sha: 'abc', reading }, { docs: [{ sha256: 'abc', created_at: '2026-12-05T10:00:00Z', created_by: 'diego@x' }] }).text, /mismo archivo.*05\/12\/2026/);
  assert.equal(findDuplicate({ sha: 'abc', reading }, { docs: [{ sha256: 'zzz', supplier: 'YPF', cuit: '30546689979', number: '12-4567' }] }).where, 'comprobante');
  assert.equal(findDuplicate({ reading }, { docs: [{ supplier: 'Shell', cuit: '30111111111', number: '12-4567' }] }), null, 'mismo número de OTRO proveedor no es duplicado');
  assert.equal(findDuplicate({ reading }, { orders: [{ supplier: 'YPF SA', invoice_ref: '0012-00004567' }] }).where, 'orden');
  assert.equal(findDuplicate({ reading }, { gastos: [{ proveedor: 'YPF', cuit: '30546689979', numero: '0012 00004567', fecha: '2026-12-01' }] }).where, 'gasto');
  assert.equal(findDuplicate({ reading }, { gastos: [{ proveedor: 'YPF', numero: '0012-00004567', anulado: true }] }), null, 'un gasto anulado no frena');
});

test('gasto desde la lectura: crédito fiscal solo con factura A y pasa gastoRow', () => {
  const reading = { kind: 'factura', letter: 'A', supplier: 'YPF', cuit: '30546689979', number: 'A 0012-1', date: '2026-12-05', currency: 'ARS', total: 121000, ivaRates: [{ rate: '21', neto: 100000, iva: 21000 }], taxes: { percepciones: [{ tipo: 'Percepción IIBB ARBA', importe: 3000 }, { tipo: 'Percepción IVA', importe: 1500 }] }, items: [{ name: 'Nafta' }], rubro: 'combustible' };
  const form = gastoFormFromReading(reading, { categoria: 'combustible' });
  assert.equal(form.credito_fiscal, true);
  assert.equal(form.iva, '21000');
  assert.equal(form.iva_alicuota, '21');
  assert.equal(form.percepcion_iibb, '3000');
  assert.equal(form.percepcion_iva, '1500');
  const built = gastoRow(form, { email: 'diego@grupopoliplast.com.ar', tc: 1500 });
  assert.equal(built.error, undefined);
  assert.equal(built.row.categoria, 'combustible');
  assert.equal(built.row.total, 121000);
  assert.equal(gastoFormFromReading({ ...reading, kind: 'ticket', letter: '' }).credito_fiscal, false, 'ticket: el IVA es costo');
  assert.equal(gastoFormFromReading({ ...reading, letter: 'B' }).comprobante_tipo, 'factura');
});

test('proveedor conocido por ficha u órdenes; la fila del comprobante no lleva importes', () => {
  assert.equal(knownSupplier({ supplier: 'Mas Tin SA' }, { orders: [order] }).from, 'ordenes');
  assert.equal(knownSupplier({ supplier: 'Nuevo', cuit: '20123456789' }, { profiles: [{ name: 'Otro nombre', cuit: '20-12345678-9' }] }).from, 'ficha');
  assert.equal(knownSupplier({ supplier: 'Nuevo' }, { orders: [order] }), null);
  const row = documentRow({ sha: 'abc', reading: { kind: 'factura', supplier: 'MAS TIN SA', number: 'A 0001-00000123', total: 999, date: '2026-12-05' }, clase: 'mercaderia', orderId: 'o1', outcome: 'recibida' });
  assert.equal(row.number_key, '1-123');
  assert.equal(row.supplier_key, 'mas tin');
  assert.equal(JSON.stringify(row).includes('999'), false, 'sin importes');
});

test('la mercadería se recibe por el mismo camino que «Recibir mercadería» (sin duplicar stock ni costos)', () => {
  const source = readFileSync(new URL('../src/PurchaseVoucher.jsx', import.meta.url), 'utf8');
  assert.match(source, /import \{[^}]*\breceive\b[^}]*\} from "\.\/purchase-store\.js"/);
  assert.match(source, /await receive\(supabase, order, items, receptions, adds, who\)/);
  assert.equal(/product_costs|kv_store|appendCountLog|purchase_item_receive|received_qty:/.test(source), false, 'no escribe stock ni costos por su cuenta');
  assert.equal(/contabilium/i.test(source.replace(/\/\/.*$/gm, '').replace(/No se carga nada en Contabilium/g, '')), false, 'nunca escribe en Contabilium');
  // Nunca definir componentes dentro de otro (se desmontan y se pierde el archivo elegido).
  assert.equal(/function \w+\([^)]*\) \{\n(?:(?!\n\}).)*\n  function [A-Z]/s.test(source), false);
});
