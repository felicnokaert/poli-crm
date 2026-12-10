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
