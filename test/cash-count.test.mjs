import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DENOMINACIONES, billetesParaGuardar, importeCorto, coincideConContado, contarBilletes, denominacionesDe, nombreBillete, parseCantidad, parseImporte,
  puedeContarBilletes, resumenBilletes, totalComoTexto,
} from '../src/cash-count.mjs';
import { cerrarCaja, datosCierre } from '../src/cobros-data.mjs';
import { parseMonto } from '../src/recibos-bandeja.mjs';

test('contar billetes: denominaciones de pesos y dólares', () => {
  assert.deepEqual(DENOMINACIONES.ARS.principales, [20000, 10000, 2000, 1000]);
  assert.deepEqual(DENOMINACIONES.ARS.otros, [500, 200, 100]);
  assert.deepEqual(denominacionesDe('USD').principales, [100, 50, 20, 10, 5, 1]);
  assert.equal(denominacionesDe('EUR'), null);
  assert.equal(puedeContarBilletes({ tipo: 'caja', moneda: 'ARS' }), true);
  assert.equal(puedeContarBilletes({ tipo: 'caja', moneda: 'USD' }), true);
  assert.equal(puedeContarBilletes({ tipo: 'banco', moneda: 'ARS' }), false);
  assert.equal(puedeContarBilletes(null), false);
});

test('contar billetes: subtotales, monedas y total', () => {
  const c = contarBilletes('ARS', { 20000: '3', 10000: 2, 1000: 'x', 500: '1', monedas: '1.250,50' });
  assert.equal(c.filas.find((f) => f.valor === 20000).subtotal, 60000);
  assert.equal(c.filas.find((f) => f.valor === 1000).cantidad, 0);
  assert.equal(c.monedas, 1250.5);
  assert.equal(c.total, 60000 + 20000 + 500 + 1250.5);
  assert.equal(c.billetes, 6);
  assert.equal(c.vacio, false);
  assert.equal(contarBilletes('ARS', {}).vacio, true);
  const u = contarBilletes('USD', { 100: 2, 5: 3, monedas: '99' });
  assert.equal(u.total, 215); // los dólares no llevan monedas
  assert.equal(contarBilletes('XXX', { 1: 1 }).total, 0);
});

test('contar billetes: lectura de cantidades e importes', () => {
  assert.equal(parseCantidad('12'), 12);
  assert.equal(parseCantidad(''), 0);
  assert.equal(parseCantidad('-3'), 3);
  assert.equal(parseImporte('1250.5'), 1250.5);
  assert.equal(parseImporte('1.250'), 1250);
  assert.equal(parseImporte('abc'), 0);
});

test('contar billetes: el total llena «Lo que contaste» y lo lee el arqueo', () => {
  assert.equal(totalComoTexto(81750.5), '81750.50');
  assert.equal(totalComoTexto(81000), '81000');
  assert.equal(parseMonto(totalComoTexto(81750.5)), 81750.5);
  assert.equal(parseMonto(totalComoTexto(81000)), 81000);
  assert.ok(coincideConContado(100, 100.001));
  assert.ok(!coincideConContado(100, 101));
});

test('contar billetes: lo que se guarda y cómo se muestra', () => {
  assert.equal(billetesParaGuardar('ARS', {}), null);
  const g = billetesParaGuardar('ARS', { 20000: 3, 1000: '0', 100: 4, monedas: '50' });
  assert.deepEqual(g, { moneda: 'ARS', detalle: { 20000: 3, 100: 4 }, total: 60450, monedas: 50 });
  const r = resumenBilletes(g);
  assert.deepEqual(r.filas.map((f) => f.valor), [20000, 100]);
  assert.equal(r.total, 60450);
  assert.equal(resumenBilletes(null), null);
  assert.equal(resumenBilletes({ detalle: 'x' }), null);
  assert.equal(resumenBilletes({ detalle: {} }), null);
  assert.equal(nombreBillete(20000, 'ARS'), '$ 20.000');
  assert.equal(nombreBillete(100, 'USD'), 'US$ 100');
  assert.equal(importeCorto(120000, 'ARS'), '$ 120.000');
  assert.equal(importeCorto(350.5, 'ARS'), '$ 350,50');
  assert.equal(importeCorto(400, 'USD'), 'US$ 400');
});

function fakeDb(responder) {
  const calls = [];
  const builder = (table) => {
    const q = { table, ops: [] };
    const chain = new Proxy({}, {
      get(_, prop) {
        if (prop === 'then') {
          const result = responder(q) || { data: null, error: null };
          calls.push(q);
          return (resolve, reject) => Promise.resolve(result).then(resolve, reject);
        }
        return (...args) => { q.ops.push([prop, ...args]); return chain; };
      },
    });
    return chain;
  };
  return { calls, from: builder, rpc: (name, args) => builder(`rpc:${name}`).select(args) };
}
const op = (q, name) => q.ops.find(([n]) => n === name);
const sinColumna = { code: 'PGRST204', message: "Could not find the 'billetes' column of 'cierres_caja'" };

test('cierre con billetes: se guarda el detalle en cierres_caja.billetes', async () => {
  const db = fakeDb((q) => (q.table === 'rpc:saldos_cajas_al' ? { data: [{ caja_id: 'k', cierre: 60450 }], error: null } : { data: [], error: null }));
  const billetes = billetesParaGuardar('ARS', { 20000: 3, 100: 4, monedas: '50' });
  const r = await cerrarCaja(db, { cajaId: 'k', fecha: '2026-12-07', contado: '60450', billetes });
  assert.deepEqual([r.ok, r.diferencia, r.sinBilletes], [true, 0, false]);
  const up = db.calls.find((q) => q.table === 'cierres_caja' && op(q, 'upsert'));
  assert.deepEqual(op(up, 'upsert')[1].billetes, billetes);
});

test('cierre con billetes: sin la migración se cierra igual con el total', async () => {
  const db = fakeDb((q) => {
    if (q.table === 'rpc:saldos_cajas_al') return { data: [{ caja_id: 'k', cierre: 1000 }], error: null };
    if (q.table === 'cierres_caja' && op(q, 'upsert')?.[1]?.billetes) return { data: null, error: sinColumna };
    return { data: [], error: null };
  });
  const r = await cerrarCaja(db, { cajaId: 'k', fecha: '2026-12-07', contado: '1000', billetes: { moneda: 'ARS', detalle: { 1000: 1 }, total: 1000 } });
  assert.deepEqual([r.ok, r.sinBilletes], [true, true]);
  const ups = db.calls.filter((q) => q.table === 'cierres_caja' && op(q, 'upsert'));
  assert.equal(ups.length, 2);
  assert.equal('billetes' in op(ups[1], 'upsert')[1], false);
});

test('datos del cierre: sin la columna billetes se leen los cierres como antes', async () => {
  const db = fakeDb((q) => {
    if (q.table === 'rpc:saldos_cajas_al') return { data: [{ caja_id: 'k', apertura: '1', entradas: '2', salidas: '0', cierre: '3' }], error: null };
    if (q.table === 'cierres_caja' && /billetes/.test(op(q, 'select')[1])) return { data: null, error: { code: '42703', message: 'column cierres_caja.billetes does not exist' } };
    return { data: [{ id: 'c1', caja_id: 'k' }], error: null };
  });
  const d = await datosCierre(db, '2026-12-07');
  assert.equal(d.cierres[0].id, 'c1');
  assert.equal(d.saldos[0].cierre, 3);
});
