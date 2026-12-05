// lunes-compras (5/12): Proveedores (cómo factura, ¿conviene?, buscar a mano) y Pagos a proveedores (comprobante,
// cheque propio diferido, órdenes de compra canceladas).
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSupplierBook, supplierSearchLinks, supplierVerdict } from '../src/suppliers.mjs';
import {
  chequesPorCobrar, fechaDeCaja, ordenPagada, ordenesParaPagar, pagoProveedorDesde, problemaComprobante, proveedoresConDeuda, referenciaPago, rutaComprobante, totalPorCobrar,
} from '../src/supplier-payments.mjs';
import { anularPagoProveedor, registrarPagoProveedor } from '../src/supplier-payments-data.js';

const order = (id, supplier, extra = {}) => ({ id, supplier, status: 'recibida', currency: 'ARS', ordered_at: '2026-11-01', created_at: '2026-11-01T10:00:00Z', eta: '2026-11-10', paid: false, is_test: false, ...extra });

test('la ficha cuenta facturas comparadas, diferencias sin resolver y recibido sin pagar', () => {
  const orders = [order('a', 'Poliresinas S.A.'), order('b', 'POLIRESINAS'), order('c', 'Poliresinas', { paid: true })];
  const invoiceEvents = [
    { order_id: 'a', kind: 'factura', detail: { coincide: true, diferencias: [] }, at: '2026-11-12T10:00:00Z' },
    { order_id: 'b', kind: 'factura', detail: { coincide: false, diferencias: [{ sku: 'RE-608' }] }, at: '2026-11-12T10:00:00Z' },
  ];
  const [supplier] = buildSupplierBook({ orders, invoiceEvents, today: '2026-12-05' });
  assert.equal(supplier.invoices, 2);
  assert.equal(supplier.invoiceDiffs, 1);
  assert.equal(supplier.invoiceOpenDiffs, 1);
  assert.equal(supplier.unpaid, 2);
  assert.equal(supplier.noInvoice, 1); // la pagada sin factura
  // resuelta → ya no queda abierta
  const resolved = buildSupplierBook({ orders, invoiceEvents: [...invoiceEvents, { order_id: 'b', kind: 'factura-resuelta', detail: {}, at: '2026-11-13T10:00:00Z' }], today: '2026-12-05' })[0];
  assert.equal(resolved.invoiceOpenDiffs, 0);
  assert.equal(resolved.invoiceDiffs, 1);
});

test('¿nos conviene? se explica y no opina sin datos', () => {
  assert.equal(supplierVerdict({ products: [] }).id, 'sin-datos');
  const good = supplierVerdict({ measured: 4, onTimePct: 100, invoices: 3, invoiceDiffs: 0, orders: 4, products: [], profile: { pago_dias: 30 } });
  assert.equal(good.id, 'conviene');
  assert.ok(good.reasons.some((reason) => reason.includes('30 días')));
  const bad = supplierVerdict({ measured: 4, onTimePct: 25, invoices: 4, invoiceDiffs: 3, invoiceOpenDiffs: 2, orders: 4, products: [], profile: {} });
  assert.equal(bad.id, 'revisar');
  assert.ok(bad.reasons.some((reason) => reason.includes('nota de crédito')));
});

test('buscar a mano: solo links a buscadores públicos, con el producto y la zona', () => {
  assert.deepEqual(supplierSearchLinks(''), []);
  const links = supplierSearchLinks('resina poliéster', 'Rosario');
  assert.ok(links.length >= 4);
  for (const link of links) assert.match(link.url, /^https:\/\//);
  assert.ok(links[0].url.includes(encodeURIComponent('proveedor resina poliéster Rosario')));
  assert.ok(links.some((link) => link.url.startsWith('https://listado.mercadolibre.com.ar/resina-poli')));
});

const CAJAS = [{ id: 'banco', nombre: 'Galicia', tipo: 'banco', moneda: 'ARS', unidad_id: 'u1' }, { id: 'efe', nombre: 'Caja', tipo: 'caja', moneda: 'ARS' }];
const ORDERS = [order('o1', 'Plaquimet SRL', { number: 'OC-1' }), order('o2', 'PLAQUIMET', { number: 'OC-2', status: 'pedida' }), order('o3', 'Plaquimet', { paid: true }), order('o4', 'Otro'), order('o5', 'Plaquimet', { is_test: true }), order('o6', 'Plaquimet', { status: 'borrador' })];

test('órdenes para pagar: del mismo proveedor, compradas, sin pagar y no de práctica', () => {
  assert.deepEqual(ordenesParaPagar(ORDERS, 'plaquimet s.r.l.').map((row) => row.id), ['o1', 'o2']);
  assert.deepEqual(proveedoresConDeuda(ORDERS).find((row) => row.key === 'plaquimet')?.count, 2);
});

test('transferencia: neto = bruto - retenciones, la caja se descuenta el día del pago y las órdenes quedan pagadas', () => {
  const r = pagoProveedorDesde({ proveedor: 'Plaquimet', fecha: '2026-12-05', cajaId: 'banco', forma: 'transferencia', importe: '1.000.000,50', retenciones: '20000', ordenes: ['o1', 'o2'] }, { cajas: CAJAS, orders: ORDERS, numero: 7, id: 'p1' });
  assert.equal(r.error, undefined);
  assert.equal(r.pago.neto, 980000.5);
  assert.equal(r.pago.unidad_id, 'u1');
  assert.equal(r.mov.fecha, '2026-12-05');
  assert.equal(r.mov.importe, -980000.5);
  assert.equal(r.mov.pago_proveedor_id, 'p1');
  assert.deepEqual(r.ordenes, ['o1', 'o2']);
  assert.deepEqual(ordenPagada(r.pago, r.referencia), { paid: true, paid_at: '2026-12-05', payment_ref: 'Pago a proveedor N° 7 · Transferencia', pago_proveedor_id: 'p1' });
});

test('cheque propio diferido: la caja se descuenta en la fecha de cobro', () => {
  const form = { proveedor: 'Plaquimet', fecha: '2026-12-05', cajaId: 'banco', forma: 'cheque_propio', importe: '500000', cheque_nro: '123', cheque_fecha_cobro: '2027-01-15' };
  const r = pagoProveedorDesde(form, { cajas: CAJAS, orders: ORDERS, numero: 8 });
  assert.equal(r.mov.fecha, '2027-01-15');
  assert.equal(fechaDeCaja(r.pago), '2027-01-15');
  assert.match(r.referencia, /Cheque propio N° 123 \(cobra 15\/01\/27\)/);
  assert.ok(r.avisos.some((text) => text.includes('15/01/27')));
  assert.equal(pagoProveedorDesde({ ...form, cheque_fecha_cobro: '' }, { cajas: CAJAS }).error.includes('fecha de cobro'), true);
  assert.equal(pagoProveedorDesde({ ...form, cheque_fecha_cobro: '2026-12-01' }, { cajas: CAJAS }).error.includes('anterior'), true);
  assert.equal(pagoProveedorDesde({ ...form, cheque_nro: '' }, { cajas: CAJAS }).error.includes('número'), true);
  // transferencia ignora la fecha de cobro aunque venga cargada
  assert.equal(fechaDeCaja({ forma: 'transferencia', fecha: '2026-12-05', cheque_fecha_cobro: '2027-01-15' }), '2026-12-05');
});

test('valida proveedor, caja, importe, retenciones, efectivo y órdenes ajenas', () => {
  const base = { proveedor: 'Plaquimet', fecha: '2026-12-05', cajaId: 'banco', importe: '100' };
  assert.match(pagoProveedorDesde({ ...base, proveedor: '' }, { cajas: CAJAS }).error, /proveedor/);
  assert.match(pagoProveedorDesde({ ...base, cajaId: '' }, { cajas: CAJAS }).error, /caja/);
  assert.match(pagoProveedorDesde({ ...base, importe: '0' }, { cajas: CAJAS }).error, /importe/);
  assert.match(pagoProveedorDesde({ ...base, retenciones: '100' }, { cajas: CAJAS }).error, /retenciones/i);
  assert.match(pagoProveedorDesde({ ...base, forma: 'efectivo' }, { cajas: CAJAS }).error, /efectivo/);
  assert.match(pagoProveedorDesde({ ...base, ordenes: ['o4'] }, { cajas: CAJAS, orders: ORDERS }).error, /otro proveedor/);
  assert.match(pagoProveedorDesde({ ...base, ordenes: ['o3'] }, { cajas: CAJAS, orders: ORDERS }).error, /pagada/);
});

test('comprobante: tipo, peso y ruta sin nombres', () => {
  assert.equal(problemaComprobante(null), '');
  assert.equal(problemaComprobante({ name: 'transf.pdf', type: 'application/pdf', size: 1000 }), '');
  assert.equal(problemaComprobante({ name: 'foto.HEIC', type: '', size: 1000 }), '');
  assert.match(problemaComprobante({ name: 'x.exe', type: 'application/x-msdownload', size: 10 }), /PDF o foto/);
  assert.match(problemaComprobante({ name: 'x.pdf', type: 'application/pdf', size: 11 * 1024 * 1024 }), /10 MB/);
  assert.equal(rutaComprobante('2026-12-05', 'abc', 'Transferencia Plaquimet.PDF'), 'pagos-proveedor/2026-12/abc.pdf');
});

test('cheques por cobrar: solo propios, futuros y no anulados, con total por moneda', () => {
  const pagos = [
    { id: '1', forma: 'cheque_propio', cheque_fecha_cobro: '2027-01-15', neto: 100, moneda: 'ARS' },
    { id: '2', forma: 'echeq_propio', cheque_fecha_cobro: '2026-12-20', neto: 50, moneda: 'USD' },
    { id: '3', forma: 'cheque_propio', cheque_fecha_cobro: '2026-12-01', neto: 10, moneda: 'ARS' },
    { id: '4', forma: 'cheque_propio', cheque_fecha_cobro: '2027-02-01', neto: 10, moneda: 'ARS', anulada: true },
    { id: '5', forma: 'transferencia', cheque_fecha_cobro: '2027-02-01', neto: 10, moneda: 'ARS' },
  ];
  const list = chequesPorCobrar(pagos, '2026-12-05');
  assert.deepEqual(list.map((row) => row.id), ['2', '1']);
  assert.deepEqual(totalPorCobrar(list), { ARS: 100, USD: 50 });
  assert.equal(referenciaPago({ numero: 3, forma: 'efectivo' }), 'Pago a proveedor N° 3 · Efectivo');
});

// --- Base simulada: registrar y anular sin tocar nada real ---
function fakeDb(state) {
  const table = (name) => {
    const q = { filters: [], op: 'select', payload: null };
    const rows = () => (state[name] ||= []).filter((row) => q.filters.every(([kind, key, value]) => (kind === 'eq' ? row[key] === value : kind === 'in' ? value.includes(row[key]) : true)));
    const run = () => {
      if (state.fail?.[`${name}:${q.op}`]) return { data: null, error: { message: state.fail[`${name}:${q.op}`] } };
      if (q.op === 'insert') { const list = [].concat(q.payload); (state[name] ||= []).push(...list.map((row) => ({ ...row }))); return { data: list, error: null }; }
      if (q.op === 'update') { const hit = rows(); hit.forEach((row) => Object.assign(row, q.payload)); return { data: hit.map((row) => ({ id: row.id })), error: null }; }
      if (q.op === 'delete') { const hit = new Set(rows()); state[name] = state[name].filter((row) => !hit.has(row)); return { data: null, error: null }; }
      const sorted = [...rows()].sort((a, b) => (Number(b.numero) || 0) - (Number(a.numero) || 0));
      return { data: q.limit ? sorted.slice(0, q.limit) : sorted, error: null };
    };
    const api = {
      select() { return api; }, order() { return api; }, limit(n) { q.limit = n; return api; },
      eq(key, value) { q.filters.push(['eq', key, value]); return api; }, in(key, value) { q.filters.push(['in', key, value]); return api; },
      insert(payload) { q.op = 'insert'; q.payload = payload; return api; }, update(payload) { q.op = 'update'; q.payload = payload; return api; }, delete() { q.op = 'delete'; return api; },
      then(resolve, reject) { return Promise.resolve(run()).then(resolve, reject); },
    };
    return api;
  };
  return { from: table, storage: { from: () => ({ upload: async (path) => { (state.files ||= []).push(path); return { error: null }; } }) } };
}

test('registrar: pago, salida de caja, comprobante y órdenes pagadas; anular lo deshace', async () => {
  const state = { pagos_proveedor: [{ id: 'old', numero: 4 }], purchase_orders: ORDERS.map((row) => ({ ...row })) };
  const db = fakeDb(state);
  const form = { proveedor: 'Plaquimet', fecha: '2026-12-05', cajaId: 'banco', forma: 'cheque_propio', importe: '1000', cheque_nro: '9', cheque_fecha_cobro: '2027-01-10', ordenes: ['o1'] };
  const r = await registrarPagoProveedor({ db, client: db, form, file: { name: 'cheque.jpg', type: 'image/jpeg', size: 1000 }, cajas: CAJAS, orders: ORDERS, user: { id: 'u' } });
  assert.equal(r.ok, true);
  assert.equal(r.numero, 5);
  const pago = state.pagos_proveedor.find((row) => row.numero === 5);
  assert.match(pago.comprobante_path, /^pagos-proveedor\/2026-12\/.+\.jpg$/);
  const mov = state.movimientos_caja[0];
  assert.equal(mov.fecha, '2027-01-10');
  assert.equal(mov.pago_proveedor_id, pago.id);
  const o1 = state.purchase_orders.find((row) => row.id === 'o1');
  assert.equal(o1.paid, true);
  assert.equal(o1.pago_proveedor_id, pago.id);
  assert.match(o1.payment_ref, /N° 5/);
  assert.equal(state.purchase_order_events[0].kind, 'pagada');
  const a = await anularPagoProveedor({ db, client: db, pago });
  assert.equal(a.ok, true);
  assert.equal(pago.anulada, true);
  assert.equal((state.movimientos_caja || []).length, 0);
  assert.equal(o1.paid, false);
  assert.equal(o1.payment_ref, '');
});

test('si la salida de caja falla, el pago no queda a medias', async () => {
  const state = { pagos_proveedor: [], purchase_orders: [], fail: { 'movimientos_caja:insert': 'sin permiso' } };
  const db = fakeDb(state);
  await assert.rejects(registrarPagoProveedor({ db, client: db, form: { proveedor: 'X', fecha: '2026-12-05', cajaId: 'banco', importe: '10' }, cajas: CAJAS }), /sin permiso/);
  assert.equal(state.pagos_proveedor.length, 0);
});

test('sin la migración avisa qué falta', async () => {
  const state = { pagos_proveedor: [], fail: { 'pagos_proveedor:insert': 'column "forma" does not exist' } };
  const db = fakeDb(state);
  const r = await registrarPagoProveedor({ db, client: db, form: { proveedor: 'X', fecha: '2026-12-05', cajaId: 'banco', importe: '10' }, cajas: CAJAS });
  assert.equal(r.ok, false);
  assert.match(r.aviso, /20261205_pagos_proveedor_ordenes/);
});
