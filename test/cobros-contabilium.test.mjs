import test from 'node:test';
import assert from 'node:assert/strict';
import { bancoCb, cargarEnContabilium, cuerpoCobranza, motivoNoCarga } from '../lib/cobros-contabilium.mjs';

const pago = (extra = {}) => ({
  id: '11111111-1111-1111-1111-111111111111', estado: 'confirmado', tipo: 'transferencia', importe: 1000, moneda: 'ARS', importe_ars: 1000,
  referencia: 'R1', cliente_id: 'c1', unidad_id: 'u1', cuenta: { banco: 'Nación', contabilium_banco_id: 108333, unidad_id: 'u1', unidad: { codigo: 'POLIPLAST', tipo: 'empresa' } },
  unidad: { codigo: 'POLIPLAST', punto_venta_recibo: 18228 }, ...extra,
});

test('Contabilium: bloquea lo que no se puede cargar solo', () => {
  assert.equal(motivoNoCarga({ pagos: [pago()] }), null);
  assert.match(motivoNoCarga({ pagos: [pago({ tipo: 'echeq' })] }), /transferencias y los depósitos/);
  assert.match(motivoNoCarga({ pagos: [pago()], retenciones: 1 }), /retenciones/);
  assert.match(motivoNoCarga({ pagos: [pago({ estado: 'extraido' })] }), /confirmá/);
  assert.match(motivoNoCarga({ pagos: [pago({ cuenta: { banco: 'Galicia', contabilium_banco_id: null, unidad_id: 'u1', unidad: { tipo: 'empresa' } } })] }), /vincular la cuenta Galicia/);
});

test('Contabilium: banco de un tercero (SERCOB) en la empresa que emite', () => {
  const p = pago({ unidad_id: 'u8', cuenta: { banco: 'SERCOB', unidad_id: 'us', unidad: { codigo: 'SERCOB', tipo: 'tercero' } } });
  assert.equal(bancoCb(p, new Map()), null);
  assert.equal(bancoCb(p, new Map([['us:u8', 124306]])), 124306);
});

test('Contabilium: imputa en pesos (dólares al TC) y lo que sobra va a cuenta', () => {
  const r = cuerpoCobranza({
    pagos: [pago({ importe: 150000, importe_ars: 150000 })], idCliente: 77, tc: 1000, puntoVenta: 18228, hoy: '2026-12-10',
    facturas: [{ contabilium_id: 5, tipo: 'FCA', numero: '0006-1', saldo: 100, moneda: 'USD', punto_venta_cb: 18228 }, { contabilium_id: 6, tipo: 'NCA', saldo: 50, moneda: 'ARS' }],
  });
  assert.deepEqual(r.cuerpo.Detalle, [{ IDComprobante: 5, Importe: 100000 }, { IDComprobante: 0, Importe: 50000 }]);
  assert.equal(r.cuerpo.TipoDeCambio, 1000);
  assert.deepEqual(r.cuerpo.FormasDePago, [{ FormaDePago: 'Transferencia', NroReferencia: 'R1', Importe: 150000, IdBanco: 108333 }]);
  assert.equal(r.cuerpo.IdPuntoVenta, 18228);
  assert.match(cuerpoCobranza({ pagos: [pago()], idCliente: 1, tc: 0, puntoVenta: 1, hoy: 'x', facturas: [{ contabilium_id: 1, saldo: 5, moneda: 'USD' }] }).error, /tipo de cambio/);
});

test('Contabilium: el servidor solo simula y nunca llama a Contabilium', async () => {
  const llamadas = [];
  const http = async (url) => {
    llamadas.push(String(url));
    const u = String(url);
    const json = u.includes('/pagos?') ? [pago()] : u.includes('clientes_contabilium') ? [{ contabilium_id: 77 }] : [];
    return new Response(JSON.stringify(json), { status: 200 });
  };
  const env = { SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'k' };
  const req = { body: { pagoIds: ['11111111-1111-1111-1111-111111111111'], facturaIds: [] } };
  const r = await cargarEnContabilium(req, env, http);
  assert.equal(r.body.simulado, true);
  assert.deepEqual(r.body.cuerpo.Detalle, [{ IDComprobante: 0, Importe: 1000 }]);
  const emitir = await cargarEnContabilium({ body: { ...req.body, emitir: true } }, env, http);
  assert.equal(emitir.status, 409);
  assert.ok(llamadas.every((u) => !u.includes('contabilium.com')));
});

function fakeHttp({ cobranza = { status: 200, text: '9001' }, delDia = [] } = {}) {
  const llamadas = [];
  const http = async (url, init = {}) => {
    const u = String(url); const m = init.method || 'GET';
    llamadas.push(`${m} ${u}`);
    const j = (x, status = 200) => new Response(JSON.stringify(x), { status });
    if (u.endsWith('/token')) return j({ access_token: 't' });
    if (u.includes('/api/comprobantes/cobranza')) return new Response(cobranza.text, { status: cobranza.status });
    if (u.includes('/api/cobranzas/search')) return j({ Items: delDia });
    if (u.includes('/api/cobranzas/9001')) return j({ Numero: '0006-00000123' });
    if (u.includes('/pagos?select')) return j([pago()]);
    if (u.includes('clientes_contabilium')) return j([{ contabilium_id: 77 }]);
    if (u.endsWith('/recibos') && m === 'POST') return j([{ id: '22222222-2222-2222-2222-222222222222' }]);
    if (m === 'PATCH') return j([{ id: 'x' }]);
    return j([]);
  };
  return { http, llamadas };
}
const envOn = { SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'k', CONTABILIUM_EMITIR: '1', CONTABILIUM_POLIPLAST_CLIENT_ID: 'i', CONTABILIUM_POLIPLAST_CLIENT_SECRET: 's' };
const pedir = { body: { pagoIds: ['11111111-1111-1111-1111-111111111111'], facturaIds: [], emitir: true } };

test('Contabilium: emite de verdad con la numeración de Contabilium y marca el pago', async () => {
  const { http, llamadas } = fakeHttp();
  const r = await cargarEnContabilium(pedir, envOn, http);
  assert.equal(r.body.emitido, true);
  assert.equal(r.body.numero, '0006-00000123');
  assert.ok(llamadas.some((l) => l.startsWith('POST https://rest.contabilium.com/api/comprobantes/cobranza')));
  assert.ok(llamadas.some((l) => l.startsWith('PATCH') && l.includes('/pagos?id=in.')));
});

test('Contabilium: sin la llave o en otra empresa no emite', async () => {
  const { http, llamadas } = fakeHttp();
  assert.equal((await cargarEnContabilium(pedir, { ...envOn, CONTABILIUM_EMITIR: '' }, http)).status, 409);
  assert.equal((await cargarEnContabilium(pedir, { ...envOn, CONTABILIUM_EMITIR_EMPRESAS: 'POLIOCHO' }, http)).status, 409);
  assert.ok(llamadas.every((l) => !l.includes('contabilium.com')));
});

test('Contabilium: avisa si el cliente ya tiene recibo hoy y si Contabilium rechaza', async () => {
  const conOtro = fakeHttp({ delDia: [{ RazonSocial: 'X', NroDocumento: '', Numero: '0006-9', ImporteTotal: '10' }] });
  const p = await cargarEnContabilium(pedir, envOn, async (u, i) => (String(u).includes('/pagos?select') ? new Response(JSON.stringify([pago({ cliente: { razon_social: 'X' } })])) : conOtro.http(u, i)));
  assert.match(p.body.mismoDia, /0006-9/);
  const rechazo = fakeHttp({ cobranza: { status: 500, text: '{"Message":"error"}' } });
  const r = await cargarEnContabilium(pedir, envOn, rechazo.http);
  assert.equal(r.body.ok, false);
  assert.match(r.body.motivo, /no creó/);
  assert.ok(rechazo.llamadas.some((l) => l.startsWith('PATCH') && l.includes('/recibos?id=eq.')));
});

test('Duplicados: Nº de operación escrito a medias + mismo importe', async () => {
  const { mismoNroParcial, duplicadosParciales, esDuplicadoReal } = await import('../src/pagos-duplicados.mjs');
  assert.equal(mismoNroParcial('8694', '101008694'), true);
  assert.equal(mismoNroParcial('OP 008694', '101008694'), true);
  assert.equal(mismoNroParcial('694', '101008694'), false);
  assert.equal(mismoNroParcial('8695', '101008694'), false);
  const d = duplicadosParciales({ id: 'a', importe: 100, referencia: '8694' }, [{ id: 'b', estado: 'recibo_emitido', importe: 100, referencia: '101008694' }, { id: 'c', estado: 'confirmado', importe: 99, referencia: '101008694' }]);
  assert.deepEqual(d.map((x) => [x.otro_id, x.motivo]), [['b', 'nro_parcial_e_importe']]);
  assert.equal(esDuplicadoReal({ referencia: '8694' }, { motivo: 'importe_fecha_cliente', otro_referencia: '101008694' }), true);
});

test('Archivo repetido: dice quién lo subió y en qué quedó', async () => {
  const { yaCargadoTexto } = await import('../src/recibos-bandeja.mjs');
  const t = yaCargadoTexto({ subido_por: 'Nahuel', subido_at: '2026-12-10T15:00:00Z', estado: 'descartado' });
  assert.match(t, /por Nahuel el 10\/12/);
  assert.match(t, /Ver descartados/);
});
