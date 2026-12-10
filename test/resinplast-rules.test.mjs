import test from 'node:test';
import assert from 'node:assert/strict';
import { WHOLESALE_THRESHOLD_USD, autoList, packHint, pickTier, resinplastCategory, resinplastInfo, resinplastQuoteText, suggestComplements } from '../src/resinplast-rules.mjs';
import { CAJAS_MOSTRADOR, invoiceDefaults, resolveCart, buildCobro, cajaFor, cajaReport, cajaMovimiento, pointLabel, presupuestoText, suggestedCobro } from '../src/mostrador.mjs';

const row = (from, gross, wholesale = false, to = null) => ({ from, to, gross, net: gross / 1.21, vat: 0.21, wholesale, currency: 'USD', list: wholesale ? 'May' : 'Min' });
const R11 = [row(1, 7.33, false, 4.99), row(5, 6.75, false, 9.99), row(10, 6.37, false, 24.99), row(25, 5.4, false, 219.99), row(220, 5.02), row(1, 4.3, true)];

test('tramos: por debajo del primer tramo paga el primero, nunca el tambor', () => {
  assert.equal(pickTier(R11, 'minorista', 0.5).gross, 7.33);
  assert.equal(pickTier(R11, 'minorista', 0.5).belowMin, true);
  assert.equal(pickTier(R11, 'minorista', 12).gross, 6.37);
  assert.equal(pickTier(R11, 'minorista', 220).gross, 5.02);
  assert.equal(pickTier(R11, 'mayorista', 3).gross, 4.3);
  assert.equal(pickTier([], 'minorista', 1), null);
});

test('lista automática: mayorista desde USD 1.815', () => {
  assert.equal(WHOLESALE_THRESHOLD_USD, 1815);
  assert.deepEqual(autoList(1000), { mode: 'minorista', falta: 815, ahorro: 0 });
  const may = autoList(2000, 1300);
  assert.equal(may.mode, 'mayorista');
  assert.equal(may.ahorro, 700);
  const small = resolveCart([{ key: 'a', sku: 'R-11', quantity: 10, rows: R11 }], 'auto');
  assert.equal(small.mode, 'minorista');
  assert.ok(Math.abs(small.falta - (1815 - 63.7)) < 0.01);
  const big = resolveCart([{ key: 'a', sku: 'R-11', quantity: 400, rows: R11 }], 'auto');
  assert.equal(big.mode, 'mayorista');
  assert.equal(big.priced[0].row.gross, 4.3);
  assert.equal(resolveCart([{ key: 'a', quantity: 400, rows: R11 }], 'minorista').priced[0].row.gross, 5.02);
});

test('subfamilias, presentación y consejos', () => {
  assert.equal(resinplastInfo('fv-300').category, 'fibras');
  assert.equal(resinplastCategory({ sku: 'X', name: 'Gelcoat blanco 1 kg' }), 'gelcoat');
  assert.equal(resinplastCategory({ sku: '', name: 'Kit Resina Epoxi 1,6' }), 'kits-epoxi');
  assert.equal(resinplastCategory({ sku: '', name: 'Algo raro' }), 'otros');
  assert.deepEqual(packHint('R-11', 220), { pack: 'Tambor 220 kg', size: 220, reached: true });
  assert.equal(packHint('MH1001', 3), null);
  for (const category of ['resinas-catalizadores', 'fibras', 'gelcoat']) assert.ok(resinplastCategory({ sku: '', name: category === 'gelcoat' ? 'gel coat' : 'resina' }));
});

test('complementos de la resina poliéster', () => {
  assert.deepEqual(suggestComplements([{ sku: 'R-11', quantity: 50 }]).map((item) => [item.sku, item.quantity]), [['1001-MEK', 1], ['MH1001', 1]]);
  assert.deepEqual(suggestComplements([{ sku: 'R-29', quantity: 20 }]).map((item) => item.sku), ['1001-MEK']);
  assert.deepEqual(suggestComplements([{ sku: 'R-29', quantity: 20 }, { sku: '1001-MEK', quantity: 1 }]), []);
});

test('presupuesto con el formato del cotizador de Resinplast', () => {
  const text = resinplastQuoteText({ client: 'Taller', lines: [{ name: 'Resina R-11', sku: 'R-11', unit: 'kg', quantity: 10, row: { gross: 6.37 } }], totals: { net: 52.64, vat: 11.06, gross: 63.7 }, mode: 'minorista', rate: 1500, falta: 1751.3, today: new Date('2026-12-03T12:00:00Z') });
  assert.match(text, /RESINPLAST · Cotización/);
  assert.match(text, /CONSUMIDOR FINAL/);
  assert.match(text, /faltan USD 1\.751,30 para mayorista/);
  assert.match(text, /dólar BNA \$ 1\.500/);
  const viaMostrador = presupuestoText({ linea: 'resinplast', lines: [{ key: 'a', name: 'R-11', quantity: 1, gross: 7.33, net: 6.06, vat: 0.21 }], mode: 'mayorista' });
  assert.match(viaMostrador, /MAYORISTA/);
  assert.match(presupuestoText({ linea: 'otra', lines: [] }), /Presupuesto Grupo Poliplast/);
});

test('línea → empresa y punto de venta; cobro y caja', () => {
  assert.deepEqual(invoiceDefaults('resinplast'), { unidad: 'POLIPLAST', punto_venta: '0011', aConfirmar: false });
  assert.deepEqual(invoiceDefaults('imperpur'), { unidad: 'FOAMFACTORY', punto_venta: '0010', aConfirmar: false });
  assert.equal(pointLabel('FOAMFACTORY', '0010'), '0010 · IMPERPUR');
  assert.equal(pointLabel('FOAMFACTORY', '0008'), '0008');
  assert.equal(pointLabel('POLIPLAST', '0011'), '0011 · FE Resinplast');
  // 3/12 (Felipe): solo efectivo, caja en pesos o en dólares.
  assert.ok(buildCobro({ moneda: 'EUR', monto: 10 }).error);
  assert.ok(buildCobro({ moneda: 'ARS', monto: '0' }).error);
  const ars = buildCobro({ moneda: 'ARS', monto: '1.234.567,89' }).cobro;
  assert.equal(ars.monto, 1234567.89);
  assert.equal(ars.medio, 'efectivo');
  assert.equal(ars.caja, CAJAS_MOSTRADOR.ARS);
  assert.equal(buildCobro({ moneda: 'ARS', monto: '1.500.000' }).cobro.monto, 1500000);
  const dol = buildCobro({ moneda: 'USD', monto: '120,5', rate: 1500 }).cobro;
  assert.equal(dol.monto, 120.5);
  assert.equal(dol.caja, 'Caja Resinplast MdP (dólares)');
  assert.equal(dol.tipo_cambio, 1500);
  const order = { lineas: [{ quantity: 2, gross: 12.1, net: 10, vat: 0.21 }] };
  assert.equal(suggestedCobro(order, 1000, 'USD'), 24.2);
  assert.equal(suggestedCobro(order, 1000, 'ARS'), 24200);
  assert.equal(suggestedCobro(order, null, 'ARS'), null);
  const at = '2026-12-03T14:00:00Z';
  const orders = [
    { id: '1', numero: 1, cliente: 'A', estado: 'facturado', cobro: { medio: 'efectivo', moneda: 'ARS', monto: 1000, caja: 'Caja', at } },
    { id: '2', numero: 2, cliente: 'B', estado: 'confirmado', cobro: { medio: 'efectivo', moneda: 'USD', monto: 50.25, caja: 'Caja', at } },
    { id: '3', numero: 3, cliente: 'C', estado: 'cancelado', cobro: { medio: 'efectivo', moneda: 'ARS', monto: 9, caja: 'Caja', at } },
    { id: '4', numero: 4, cliente: 'D', estado: 'facturado', cobro: { medio: 'transferencia', monto: 70, caja: 'Caja', at: '2026-12-01T14:00:00Z' } },
  ];
  const report = cajaReport(orders, '2026-12-03', '2026-12-03');
  assert.equal(report.porMoneda.ARS.total, 1000);
  assert.equal(report.porMoneda.USD.total, 50.25);
  const week = cajaReport(orders, '2026-12-01', '2026-12-03');
  assert.equal(week.dias.length, 2);
  assert.equal(week.porMoneda.ARS.total, 1070); // un cobro viejo sin moneda cuenta como pesos
  const cajas = [{ id: 'p', nombre: 'Caja Resinplast MdP (pesos)', moneda: 'ARS' }, { id: 'd', nombre: 'caja resinplast mdp (dolares)', moneda: 'USD' }];
  assert.equal(cajaFor(cajas, 'ARS').id, 'p');
  assert.equal(cajaFor(cajas, 'USD').id, 'd');
  assert.equal(cajaFor([{ id: 'x', nombre: 'Otra', moneda: 'ARS' }], 'ARS'), null);
  assert.equal(cajaMovimiento({ numero: 1 }, { monto: 10 }, null), null);
  assert.equal(cajaMovimiento({ numero: 1 }, { monto: 10, moneda: 'ARS' }, { id: 'c', moneda: 'USD' }), null);
  const mov = cajaMovimiento({ numero: 5, cliente: 'Z' }, { monto: 10, moneda: 'ARS' }, { id: 'c', moneda: 'ARS' }, { today: '2026-12-03' });
  assert.equal(mov.concepto, 'cobro');
  assert.equal(mov.importe, 10);
  assert.equal(mov.tipo_cambio, null);
  assert.match(mov.descripcion, /Mostrador N° 5 · Efectivo pesos/);
  const movUsd = cajaMovimiento({ numero: 6 }, dol, { id: 'd', moneda: 'USD' }, { today: '2026-12-03' });
  assert.equal(movUsd.importe, 120.5);
  assert.equal(movUsd.tipo_cambio, 1500);
});
