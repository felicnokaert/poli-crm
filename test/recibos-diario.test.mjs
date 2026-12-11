import test from 'node:test';
import assert from 'node:assert/strict';
import { enDiario, numerosDelPago, textoDiario } from '../src/recibos-diario.mjs';
import { leerDiario } from '../src/cobros-conciliacion.mjs';
import { diarioOp, limpiarCacheDiario } from '../lib/recibos-diario.mjs';

const tabla = [
  ['FECHA', 'TC fecha comprobante', 'CLIENTE', 'BANCO EMISOR', 'REF.', 'importe', 'tipo', 'CUENTA ', 'Bco Propio', 'Recibo cliente', 'Orden de Pago'],
  ['16 octubre, 2026', '1575', 'ANDRES N BERTOTTO S A I C', 'Credicoop', 'E40983222', '867,637.81', 'ECHEQ', 'POLIPLAST ', '', '6069'],
  ['2 noviembre, 2026', '1565', 'BRUNO CARLOS', 'Galicia', 'AY1199', '13,100,599.20', 'TRF', 'MASTIN ', '', '5880', '2273'],
  ['02/01/2026', '1495', 'surglobal', 'credicoop', '132340', '6.747.224.50', 'trf', 'MASTIN ', '', '3720'],
];

test('diario: lee recibo, orden de pago y banco', () => {
  const { filas } = leerDiario(tabla);
  assert.equal(filas.length, 3);
  assert.deepEqual([filas[1].recibo, filas[1].op, filas[1].banco], ['5880', '2273', 'Galicia']);
  assert.equal(filas[2].importe, 6747224.5);
});

test('diario: un cheque con su número (completo o los últimos números) y el mismo importe ya está en el diario', () => {
  const filas = leerDiario(tabla).filas.map((f) => ({ ...f, fuente: 'real' }));
  const pago = { id: 'p', tipo: 'echeq', importe: 900000, referencia: '', cheques: [{ nro: '40983222', importe: 867637.81 }, { nro: '999999', importe: 32362.19 }] };
  const hits = enDiario(pago, filas);
  assert.equal(hits.length, 1);
  assert.equal(hits[0].recibo, '6069');
  assert.match(textoDiario(hits[0]), /Ya está en el DIARIO: fila 2 del 16\/10, ANDRES N BERTOTTO S A I C, Nº E40983222 por \$ 867\.637,81 \(recibo 6069\)/);
  // los últimos 4+ números y el importe del pago
  assert.equal(enDiario({ referencia: '2340', importe: 6747224.5 }, filas).length, 1);
  // mismo número, otro importe: no es el mismo
  assert.equal(enDiario({ referencia: '132340', importe: 5 }, filas).length, 0);
  // número corto: no se compara
  assert.equal(enDiario({ referencia: '340', importe: 6747224.5 }, filas).length, 0);
});

test('diario: varios números en la referencia se buscan cada uno sin importe', () => {
  const lista = numerosDelPago({ referencia: '11223344, 55667788', importe: 10 });
  assert.deepEqual(lista.map((x) => [x.nro, x.importe]), [['11223344', null], ['55667788', null]]);
});

test('diario: el servidor busca con info@ y si no puede lo dice sin romper', async () => {
  limpiarCacheDiario();
  const env = { GOOGLE_CLIENT_ID: 'x', GOOGLE_CLIENT_SECRET: 'y', SUPABASE_URL: 'https://s', SUPABASE_SERVICE_ROLE_KEY: 'k' };
  const http = async (url) => {
    const u = String(url);
    if (u.includes('gmail_accounts')) return new Response(JSON.stringify([{ email: 'info@grupopoliplast.com.ar', refresh_token: 'r' }]), { status: 200, headers: { 'content-type': 'application/json' } });
    if (u.includes('oauth2')) return new Response(JSON.stringify({ access_token: 't' }), { status: 200, headers: { 'content-type': 'application/json' } });
    if (u.includes('14-6ML6CQ')) return new Response(JSON.stringify({ values: tabla }), { status: 200 });
    if (u.includes('10r4SJj')) return new Response(JSON.stringify({ error: { message: 'no' } }), { status: 403 });
    return new Response('{}', { status: 404 });
  };
  const r = await diarioOp({ body: { modo: 'buscar', pagos: [{ id: 'a', referencia: 'AY1199', importe: 13100599.2 }] } }, env, http);
  assert.equal(r.status, 200);
  assert.equal(r.body.hits.a[0].recibo, '5880');
  assert.match(r.body.fuentes.find((f) => f.fuente === 'prueba').error, /compartila con info@/);
});

test('diario: si el número ya está en el DIARIO real, no se avisa además por el de prueba', () => {
  const real = leerDiario(tabla).filas.map((f) => ({ ...f, fuente: 'real' }));
  const prueba = leerDiario(tabla).filas.map((f) => ({ ...f, fila: f.fila + 500, fuente: 'prueba' }));
  const hits = enDiario({ referencia: 'E40983222', importe: 867637.81 }, [...prueba, ...real]);
  assert.deepEqual(hits.map((h) => h.fuente), ['real']);
  // solo en el de prueba: se sigue avisando
  assert.deepEqual(enDiario({ referencia: 'E40983222', importe: 867637.81 }, prueba).map((h) => h.fuente), ['prueba']);
});
