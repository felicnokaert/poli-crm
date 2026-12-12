import "./setup-dom.mjs"; // arma el DOM (jsdom) también si se corre este archivo solo: node --test <archivo>
import test from 'node:test';
import assert from 'node:assert/strict';
import { brutoDelRecibo, chequeYaMovido, desconfirmarPago, guardarPago, opcionesEmpresaYCuenta, terceroDeCuenta, textoConfirmar } from '../src/recibos-bandeja.mjs';
import { AVISO_RECHAZO, moverCheque, pagosDeTercero } from '../src/cobros-data.mjs';
import { recibosLeerDirecto } from '../lib/recibos-lector.mjs';

// 04/12: QA de Cobros pensando en el día de Juan Manuel (administración). Datos inventados; nunca se llama a la IA real.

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

const CHEQUE_PAGO = { id: 'p2', estado: 'extraido', tipo: 'cheque', importe: 850000, fecha_operacion: '2026-12-04', moneda: 'ARS', cliente_id: null, unidad_id: null, unidad_sugerida_id: 'u1', cliente_texto: 'FERRETERIA CENTRAL', extraccion_json: { documento: 'comprobante_pago' } };
const BORRADOR_CHEQUE = { fecha: '2026-12-04', importe: '850000', moneda: 'ARS', tipo: 'cheque', unidad_id: 'u1', cuenta_id: '', cliente_id: 'c1', referencia: '' };

test('juan manuel: confirmar un cheque lo deja EN CARTERA (no acreditado) para depositarlo después', async () => {
  const db = fakeDb((q) => {
    if (q.table === 'pagos' && op(q, 'maybeSingle')) return { data: CHEQUE_PAGO };
    if (q.table === 'pagos' && op(q, 'update')) return { data: [{ id: 'p2' }] };
    return { data: [] };
  });
  const cheques = [{ id: 'ch1', nro: '00012345', fecha_emision: '2026-11-20', fecha_pago: '2026-12-20' }];
  const r = await guardarPago(db, { pago: CHEQUE_PAGO, borrador: BORRADOR_CHEQUE, cheques, confirmar: true, user: { id: 'u-jm' }, por: 'Juan Manuel' });
  assert.equal(r.confirmado, true);
  const estados = db.calls.filter((q) => q.table === 'cheques' && op(q, 'update')).map((q) => op(q, 'update')[1].estado);
  assert.ok(!estados.includes('acreditado'), 'confirmar no acredita el cheque');
});

test('juan manuel: el botón de confirmar dice lo que pasa según la forma de pago', () => {
  assert.equal(textoConfirmar('transferencia'), 'Confirmar: llegó al banco');
  assert.equal(textoConfirmar('cheque'), 'Confirmar: tengo el cheque');
  assert.equal(textoConfirmar('echeq'), 'Confirmar: recibí el e-cheq');
  assert.equal(textoConfirmar('efectivo'), 'Confirmar: recibí el efectivo');
});

test('juan manuel: no se deshace una confirmación si el cheque ya se depositó o endosó', async () => {
  assert.equal(chequeYaMovido({ estado: 'en_cartera' }), false);
  assert.equal(chequeYaMovido({ estado: 'acreditado', caja_deposito_id: null }), false); // lo viejo: confirmar acreditaba
  assert.equal(chequeYaMovido({ estado: 'depositado' }), true);
  assert.equal(chequeYaMovido({ estado: 'acreditado', caja_deposito_id: 'k3' }), true);
  const db = fakeDb((q) => {
    if (q.table === 'pagos' && op(q, 'maybeSingle')) return { data: { id: 'p2', estado: 'confirmado', cobranza_id: null, caja_id: null } };
    if (q.table === 'cheques' && op(q, 'select')) return { data: [{ id: 'ch1', estado: 'endosado', caja_deposito_id: null }] };
    return { data: [] };
  });
  const r = await desconfirmarPago(db, { pago: { id: 'p2' } });
  assert.equal(r.ok, false);
  assert.match(r.aviso, /volvelo a cartera/);
  assert.ok(!db.calls.some((q) => q.table === 'pagos' && op(q, 'update')));
});

test('juan manuel: orden de pago con retenciones avisa que el recibo va por el BRUTO', () => {
  assert.equal(brutoDelRecibo({ importe: 100000 }), null);
  const b = brutoDelRecibo({ importe: 20848456.8, orden_pago: { nro_op: '218106', total_retenciones: 421891.2, importe_bruto: 21270348 } });
  assert.equal(b.nroOp, '218106');
  assert.equal(b.retenciones, 421891.2);
  assert.equal(b.bruto, 21270348); // OP real de PoliRecibos: 11 cheques + ARBA + Ganancias
  assert.equal(brutoDelRecibo({ importe: null, orden_pago: [{ total_retenciones: 10, importe_bruto: 110 }] }).bruto, 110);
});

test('juan manuel: un cheque rechazado avisa que el cobro sigue confirmado', async () => {
  const db = fakeDb(() => ({ data: [] }));
  const r = await moverCheque(db, { cheque: { id: 'ch1', importe: 1000 }, accion: 'rechazar', fecha: '2026-12-10', motivo: 'sin fondos', cajas: [], user: { id: 'u' } });
  assert.equal(r.ok, true);
  assert.equal(r.aviso, AVISO_RECHAZO);
  assert.match(r.aviso, /nota de débito/);
});

// ── Lector con respuestas simuladas de la IA ──
const ENV = { SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'srv', ANTHROPIC_API_KEY: 'sk-test' };
const NOW = () => Date.parse('2026-12-07T13:00:00Z'); // lunes 7/12, primer día de Juan Manuel
const FILE = Buffer.from('%PDF-1.4 prueba').toString('base64');
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
function mundo({ tablas = {}, ia = {} } = {}) {
  const calls = [];
  const http = async (url, init = {}) => {
    const u = String(url);
    const method = init.method || 'GET';
    const body = typeof init.body === 'string' ? JSON.parse(init.body) : init.body;
    calls.push({ url: u, method, body });
    if (u.startsWith('https://api.anthropic.com')) return json({ content: [{ type: 'text', text: JSON.stringify(ia) }], stop_reason: 'end_turn', usage: { input_tokens: 2000, output_tokens: 300 } });
    if (u.includes('/storage/v1/object/')) return json({ Key: 'ok' });
    const tabla = u.split('/rest/v1/')[1]?.split('?')[0];
    if (method === 'POST' && tabla === 'pagos') return json([{ id: '33333333-3333-3333-3333-333333333333', ...(Array.isArray(body) ? body[0] : body) }], 201);
    if (method === 'POST' && tabla === 'ordenes_pago') return json([{ id: 'op-1' }], 201);
    if (method === 'POST') return json([], 201);
    if (method === 'PATCH') return json([{}]);
    const r = tablas[tabla];
    return json(typeof r === 'function' ? r(u) : (r ?? []));
  };
  return { http, calls };
}
const patchPago = (calls) => calls.filter((c) => c.method === 'PATCH' && c.url.includes('/pagos?id=')).map((c) => c.body).find((b) => 'estado' in b);

test('juan manuel lector: cheque en papel = el día que se recibe (no la fecha del cheque) y queda en la bandeja', async () => {
  const { http, calls } = mundo({ ia: { documento: 'comprobante_pago', tipo: 'cheque', fecha_operacion: '2026-11-15', importe: 420000, moneda: 'ARS', pagador_nombre: 'PANELES PAMPA SA', cheques: [{ nro: '00099', banco: 'Nación', importe: 420000, fecha_emision: '2026-11-15', fecha_pago: '2026-12-30', es_electronico: false }], confianza: 0.8 } });
  const r = await recibosLeerDirecto({ body: { file: FILE, mime: 'image/jpeg', name: 'cheque.jpg' } }, ENV, http, { caller: { id: 'u-jm' }, now: NOW });
  assert.equal(r.status, 200);
  const pago = patchPago(calls);
  assert.equal(pago.estado, 'extraido');
  assert.equal(pago.tipo, 'cheque');
  assert.equal(pago.fecha_operacion, '2026-12-07'); // día recibido
  const ch = calls.find((c) => c.method === 'POST' && c.url.endsWith('/cheques'));
  assert.equal(ch.body[0].fecha_emision, '2026-11-15');
  assert.equal(ch.body[0].fecha_pago, '2026-12-30');
});

test('juan manuel lector: orden de pago con retenciones guarda la orden, las retenciones y cobra el NETO', async () => {
  const { http, calls } = mundo({ ia: { documento: 'orden_pago', tipo: 'transferencia', fecha_operacion: '2026-12-04', importe: 1000000, importe_neto: 960000, importe_bruto: 1000000, moneda: 'ARS', nro_orden_pago: '5521', pagador_nombre: 'CONSTRUCTORA DEL SUR SA', pagador_cuit: '30711111118', retenciones: [{ tipo: 'iibb', jurisdiccion: 'ARBA', nro_certificado: 'A-1', importe: 25000 }, { tipo: 'ganancias', nro_certificado: 'G-1', importe: 15000 }] } });
  const r = await recibosLeerDirecto({ body: { file: FILE, mime: 'application/pdf', name: 'op 5521.pdf' } }, ENV, http, { now: NOW });
  assert.equal(r.status, 200);
  const op1 = calls.find((c) => c.method === 'POST' && c.url.endsWith('/ordenes_pago'));
  assert.equal(op1.body[0].total_retenciones, 40000);
  const rets = calls.filter((c) => c.method === 'POST' && c.url.endsWith('/retenciones'));
  assert.equal(rets.length, 2);
  assert.equal(rets[0].body[0].orden_pago_id, 'op-1');
  const pago = patchPago(calls);
  assert.equal(pago.importe, 960000); // lo cobrado; el recibo va por neto + retenciones = 1.000.000
  assert.equal(pago.orden_pago_id, 'op-1');
  assert.equal(brutoDelRecibo({ importe: pago.importe, orden_pago: { total_retenciones: 40000 } }).bruto, 1000000);
});

test('juan manuel lector: un pago repetido (mismo Nº e importe) avisa «posible duplicado»', async () => {
  const { http } = mundo({
    tablas: { pagos_duplicados: [{ motivo: 'referencia_e_importe', otro_fecha: '2026-12-03' }] },
    ia: { documento: 'comprobante_pago', tipo: 'transferencia', fecha_operacion: '2026-12-03', importe: 350000, moneda: 'ARS', referencia: '000123' },
  });
  const r = await recibosLeerDirecto({ body: { file: FILE, mime: 'image/png', name: 'transf.png' } }, ENV, http, { now: NOW });
  assert.equal(r.body.posible_duplicado, true);
  assert.match(r.body.aviso, /Posible duplicado/);
});

test('juan manuel: Presupuestos — «Lo que ya sabemos» arranca plegado con un resumen de una línea', async () => {
  const React = (await import('react')).default;
  const { render, cleanup, fireEvent } = await import('@testing-library/react');
  const { loadJsxModule } = await import('./helpers/load-jsx.mjs');
  const { ClientHistory, clientHistoryLine } = await loadJsxModule('src/QuoteBuilder.jsx');
  const data = { found: true, names: ['FERRETERIA CENTRAL SRL'], lastPurchase: '2026-11-12', purchases12: 5, usd12: 12345, saldo: 150000, companies: ['POLIPLAST'], products: [{ code: 'BL-10', name: 'Balde 10 L', times: 3, last: '2026-11-12' }], lastInvoices: [] };
  assert.match(clientHistoryLine(data), /última compra 12\/11\/26 · 5 compras en 12 meses/);
  try { localStorage.removeItem('poliplast-quote-client-open'); } catch { /* sin almacenamiento */ }
  try {
    render(React.createElement(ClientHistory, { data, onAdd: () => {} }));
    const box = document.querySelector('details.quote-client');
    assert.ok(box);
    assert.equal(box.open, false);
    assert.match(box.querySelector('summary').textContent, /Lo que ya sabemos de FERRETERIA CENTRAL SRL/);
    assert.match(box.querySelector('summary').textContent, /saldo pendiente/i);
    assert.ok(box.textContent.includes('Balde 10 L')); // el contenido sigue ahí, solo plegado
    box.open = true;
    fireEvent(box, new box.ownerDocument.defaultView.Event('toggle'));
    assert.equal(localStorage.getItem('poliplast-quote-client-open'), '1');
  } finally { cleanup(); }
});

test('juan manuel: MASTIN y SERCOB son CUENTAS donde entra la plata; la empresa es la que emite el recibo (como PoliRecibos)', async () => {
  const cat = {
    unidades: [{ id: 'u1', codigo: 'POLIPLAST', tipo: 'emisora' }, { id: 'u2', codigo: 'POLIOCHO', tipo: 'emisora' }, { id: 'u3', codigo: 'MASTIN', tipo: 'tercero' }, { id: 'u4', codigo: 'SERCOB', tipo: 'tercero' }],
    cuentas: [{ id: 'b1', unidad_id: 'u1', banco: 'Galicia', moneda: 'ARS' }, { id: 'b2', unidad_id: 'u3', banco: 'Nación', moneda: 'ARS', alias: 'mastin' }],
  };
  const o = opcionesEmpresaYCuenta(cat, 'u2');
  assert.deepEqual(o.emisoras.map((u) => u.codigo), ['POLIPLAST', 'POLIOCHO']); // sin MASTIN ni SERCOB
  assert.deepEqual(o.cuentas.map((c) => c.etiqueta), ['POLIPLAST · Galicia · ARS', 'MASTIN · Nación · ARS · mastin']); // todas, con su dueño
  assert.equal(opcionesEmpresaYCuenta(cat, 'u3').cuentas[0].id, 'b2'); // las de la empresa elegida primero
  assert.equal(terceroDeCuenta(cat, 'b2'), 'MASTIN');
  assert.equal(terceroDeCuenta(cat, 'b1'), null);
  // La pestaña MASTIN y SERCOB busca por la cuenta y por lo cargado antes con empresa MASTIN, sin repetir.
  const db = fakeDb((q) => {
    const filtro = op(q, 'eq')?.[1];
    if (filtro === 'cuenta.dueno.codigo') return { data: [{ id: 'a', fecha_operacion: '2026-12-02', cuenta: { banco: 'Nación', dueno: { codigo: 'MASTIN' } }, unidad: { codigo: 'POLIOCHO' } }, { id: 'b', fecha_operacion: '2026-12-01' }] };
    if (filtro === 'tercero.codigo') return { data: [{ id: 'b', fecha_operacion: '2026-12-01', tercero: { codigo: 'MASTIN' } }] };
    return { data: [] };
  });
  const t = await pagosDeTercero(db, 'MASTIN', { desde: '2026-11-01', hasta: '2026-12-07' });
  assert.deepEqual(t.pagos.map((p) => p.id), ['b', 'a']);
  assert.deepEqual(t.pagos[1].cuenta, { banco: 'Nación' });
  assert.equal('tercero' in t.pagos[0], false);
});

test('juan manuel: Cobranzas deja afuera lo de SERCOB (COT, sin recibo) pero no lo que entró por MASTIN', async () => {
  const { loadJsxModule } = await import('./helpers/load-jsx.mjs');
  const { sinRecibo } = await loadJsxModule('src/CobrosCobranzas.jsx');
  assert.equal(sinRecibo({ unidad: { tipo: 'emisora' }, cuenta: { dueno: { codigo: 'MASTIN' } } }), false);
  assert.equal(sinRecibo({ unidad: { tipo: 'emisora' }, cuenta: { dueno: { codigo: 'SERCOB' } } }), true);
  assert.equal(sinRecibo({ unidad: { tipo: 'tercero' } }), true);
  assert.equal(sinRecibo({ unidad: { tipo: 'emisora' }, cuenta: null }), false);
});
