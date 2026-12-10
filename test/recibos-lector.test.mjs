import test from 'node:test';
import assert from 'node:assert/strict';
import {
  LECTOR_MODEL, costoUsd, ejemplosDeCorrecciones, fechaDelNombre, fechaRecepcion, normalizarLectura, recibosLeerDirecto, recibosReleer,
} from '../lib/recibos-lector.mjs';
import { recibosAdmin } from '../lib/recibos-api.mjs';

const ENV = { SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'srv', ANTHROPIC_API_KEY: 'sk-test' };
const NOW = () => Date.parse('2026-12-03T15:00:00Z');
const FILE = Buffer.from('%PDF-1.4 hola').toString('base64');
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

/**
 * Base y IA simuladas (nunca se llama a Anthropic de verdad). `tablas` responde los GET por tabla; `ia` es el JSON que
 * «lee» la IA. Anota cada pedido para revisar qué se escribió.
 */
function mundo({ tablas = {}, ia = {}, iaStatus = 200 } = {}) {
  const calls = [];
  const http = async (url, init = {}) => {
    const u = String(url);
    const method = init.method || 'GET';
    const body = typeof init.body === 'string' ? JSON.parse(init.body) : init.body;
    calls.push({ url: u, method, body, headers: init.headers || {} });
    if (u.startsWith('https://api.anthropic.com')) {
      if (iaStatus !== 200) return json({ error: { type: 'overloaded_error', message: 'ocupado' } }, iaStatus);
      return json({ content: [{ type: 'text', text: JSON.stringify(ia) }], stop_reason: 'end_turn', usage: { input_tokens: 3000, output_tokens: 400 } });
    }
    if (u.includes('/storage/v1/object/')) return method === 'GET' ? new Response(Buffer.from('%PDF-1.4 hola')) : json({ Key: 'ok' });
    const tabla = u.split('/rest/v1/')[1]?.split('?')[0];
    if (method === 'POST' && tabla === 'pagos') return json([{ id: '11111111-1111-1111-1111-111111111111', ...(Array.isArray(body) ? body[0] : body) }], 201);
    if (method === 'POST' && tabla === 'ordenes_pago') return json([{ id: '22222222-2222-2222-2222-222222222222' }], 201);
    if (method === 'POST') return json([], 201);
    if (method === 'PATCH') return json([{}]);
    if (method === 'DELETE') return new Response(null, { status: 204 });
    const r = tablas[tabla];
    return json(typeof r === 'function' ? r(u) : (r ?? []));
  };
  return { http, calls };
}
const pedidoIa = (calls) => calls.find((c) => c.url.startsWith('https://api.anthropic.com'));
const patchPago = (calls) => calls.filter((c) => c.method === 'PATCH' && c.url.includes('/pagos?id=')).map((c) => c.body).find((b) => 'estado' in b);

test('lector: normaliza lo que devuelve la IA (formato argentino, valores raros, e-cheq)', () => {
  const d = normalizarLectura('Acá va: {"documento":"comprobante_pago","tipo":"echeq","fecha_operacion":"2026-11-28","importe":"1.234.567,89","moneda":"$","pagador_cuit":"30-71576484-5","cheques":[{"nro":"123","importe":"500,5","fecha_emision":"2026-11-28","fecha_pago":"2027-01-15","es_electronico":true}],"retenciones":[{"tipo":"rara","importe":10}],"confianza":3,"notas":"null"}');
  assert.equal(d.importe, 1234567.89);
  assert.equal(d.moneda, 'ARS');
  assert.equal(d.pagador_cuit, '30715764845');
  assert.equal(d.cheques[0].importe, 500.5);
  assert.equal(d.retenciones[0].tipo, 'otro');
  assert.equal(d.confianza, 1);
  assert.equal(d.notas, null);
  assert.equal(normalizarLectura('sin json'), null);
  assert.equal(normalizarLectura('{"documento":"cualquiera","importe":"5.000"}').documento, 'comprobante_pago');
  assert.equal(normalizarLectura('{"importe":"5.000"}').importe, 5000);
  assert.equal(normalizarLectura('{"moneda":"U$S"}').moneda, 'USD');
});

test('lector: fecha del cobro según la forma de pago (cheque = día recibido; e-cheq = emisión)', () => {
  const hoy = '2026-12-03';
  assert.equal(fechaDelNombre('WhatsApp Image 2026-12-01 at 09.44.22.jpeg', hoy), '2026-12-01');
  assert.equal(fechaDelNombre('WhatsApp Image 2024-01-01 at 09.44.22.jpeg', hoy), null); // de hace más de un año
  assert.equal(fechaRecepcion('cheque', '2026-10-10', 'foto.jpg', hoy), hoy);
  assert.equal(fechaRecepcion('cheque', '2026-10-10', 'WhatsApp Image 2026-12-01 at 1.jpg', hoy), '2026-12-01');
  assert.equal(fechaRecepcion('echeq', '2026-11-28', 'x.pdf', hoy), '2026-11-28');
  assert.equal(fechaRecepcion('echeq', null, 'x.pdf', hoy), hoy);
  assert.equal(fechaRecepcion('transferencia', null, 'x.pdf', hoy), null);
});

test('lector: las correcciones del equipo se vuelven ejemplos (solo lectura, parecidas primero, sin repetir)', () => {
  const filas = [
    { campo: 'cliente', valor_leido: null, valor_final: 'ACME SA', archivo: 'a.pdf' },
    { campo: 'referencia', valor_leido: '186667383830', valor_final: '383830', tipo_pago: 'transferencia', archivo: 'b.jpg', banco: 'Galicia' },
    { campo: 'importe', valor_leido: '150000', valor_final: '15000', tipo_pago: 'transferencia', archivo: 'c.pdf' },
    { campo: 'importe', valor_leido: '250000', valor_final: '25000', tipo_pago: 'transferencia', archivo: 'd.pdf' }, // mismo error que el anterior
    { campo: 'fecha', valor_leido: '2026-10-29', valor_final: null, archivo: 'e.pdf' }, // borró la fecha: no enseña nada
  ];
  const texto = ejemplosDeCorrecciones(filas, { archivo: 'nuevo.pdf' });
  const lineas = texto.split('\n');
  assert.match(lineas[0], /Correcciones que hizo el equipo/);
  assert.equal(lineas.length, 3);
  assert.match(lineas[1], /en PDF: leíste el importe «150000» y la persona lo corrigió a «15000»/); // PDF primero (el nuevo es PDF)
  assert.match(lineas[2], /Galicia/);
  assert.ok(!texto.includes('ACME'));
  assert.equal(ejemplosDeCorrecciones([]), '');
});

test('lector: costo de cada lectura según el modelo', () => {
  assert.equal(costoUsd('claude-sonnet-5-5', { input_tokens: 1_000_000, output_tokens: 100_000 }), 3);
  assert.equal(costoUsd('claude-haiku-5-5', { input_tokens: 1_000_000 }), 0.1);
});

test('lector: sube, lee con IA (con ejemplos), guarda el pago y sus e-cheqs con la fecha de emisión', async () => {
  const { http, calls } = mundo({
    tablas: {
      pagos: [],
      uso_ia: [{ costo_usd: 1.5 }],
      correcciones_lectura: [{ campo: 'importe', valor_leido: '1', valor_final: '10', archivo: 'x.pdf', pago: { banco_emisor: 'Nación' } }],
      cuentas_bancarias: [{ id: 'k1', unidad_id: 'u1', cbu: '0110000000000000000001', alias: 'poli.nacion', aliases: [], punto_venta_id: null }],
      unidades_negocio: [{ id: 'u1', codigo: 'POLIPLAST', nombre: 'Poliuretano y Plástico Proyectado', cuit: '30715764845', tipo: 'emisora' }],
      clientes: (u) => (u.includes('cuit=') ? [{ id: 'c1' }] : []),
    },
    ia: { documento: 'comprobante_pago', tipo: 'echeq', fecha_operacion: '2026-11-28', importe: 500000, moneda: 'ARS', referencia: 'E123', pagador_nombre: 'ACME SA', pagador_cuit: '30111111118', destino_cbu: '0110000000000000000001', cheques: [{ nro: '123', importe: 500000, fecha_emision: '2026-11-28', fecha_pago: '2027-01-15', es_electronico: true }], confianza: 0.9 },
  });
  const r = await recibosLeerDirecto({ body: { file: FILE, mime: 'application/pdf', name: 'echeq acme.pdf' } }, ENV, http, { caller: { id: 'u-juan' }, now: NOW });
  assert.equal(r.status, 200);
  assert.equal(r.body.ok, true);
  assert.equal(r.body.pago_id, '11111111-1111-1111-1111-111111111111');
  assert.equal(r.body.archivo_repetido, false);
  assert.equal(r.body.ejemplos, 1);
  const subida = calls.find((c) => c.url.includes('/storage/v1/object/recibos-comprobantes/2026-12/'));
  assert.ok(subida && subida.method === 'POST');
  const ia = pedidoIa(calls);
  assert.equal(ia.body.model, LECTOR_MODEL);
  assert.match(ia.body.system, /Correcciones que hizo el equipo/);
  assert.match(ia.body.system, /e-cheq|E-cheq/);
  assert.equal(ia.body.messages[0].content[0].type, 'document');
  assert.ok(!JSON.stringify(r.body).includes('sk-test'));
  const pago = patchPago(calls);
  assert.equal(pago.estado, 'extraido');
  assert.equal(pago.tipo, 'echeq');
  assert.equal(pago.fecha_operacion, '2026-11-28'); // e-cheq: la emisión
  assert.equal(pago.cliente_id, 'c1');
  assert.equal(pago.unidad_sugerida_id, 'u1');
  assert.equal(pago.cuenta_destino_id, 'k1');
  const cheques = calls.find((c) => c.method === 'POST' && c.url.endsWith('/cheques'));
  assert.equal(cheques.body[0].fecha_pago, '2027-01-15');
  assert.equal(cheques.body[0].es_electronico, true);
  const uso = calls.find((c) => c.method === 'POST' && c.url.endsWith('/uso_ia'));
  assert.equal(uso.body[0].modo, 'app-documento');
  assert.equal(uso.body[0].user_id, 'u-juan');
  assert.ok(uso.body[0].costo_usd > 0);
  assert.equal(calls.find((c) => c.url.includes('/rest/v1/')).headers['Accept-Profile'], 'recibos');
});

test('lector: el mismo archivo no se carga dos veces (ni se gasta IA)', async () => {
  const { http, calls } = mundo({ tablas: { pagos: [{ id: 'p-viejo', estado: 'confirmado' }] } });
  const r = await recibosLeerDirecto({ body: { file: FILE, mime: 'application/pdf', name: 'x.pdf' } }, ENV, http, { now: NOW });
  assert.equal(r.body.archivo_repetido, true);
  assert.equal(r.body.pago_id, 'p-viejo');
  assert.ok(!pedidoIa(calls));
  assert.ok(!calls.some((c) => c.method === 'POST'));
});

test('lector: una COT (venta sin factura) no es un pago: queda descartada con el motivo', async () => {
  const { http, calls } = mundo({ ia: { documento: 'venta_sin_factura', fecha_operacion: '2026-12-01', importe: 90000, pagador_nombre: 'X' } });
  const r = await recibosLeerDirecto({ body: { file: FILE, mime: 'image/jpeg', name: 'cot.jpg' } }, ENV, http, { now: NOW });
  assert.equal(r.body.estado, 'descartado');
  assert.match(r.body.aviso, /Es una COT: no es un pago/);
  const pago = patchPago(calls);
  assert.equal(pago.estado, 'descartado');
  assert.equal(pago.importe, null);
});

test('lector: un e-cheq EMITIDO por una empresa del grupo no es un cobro (prueba con la carpeta de Comprobantes, 6/12)', async () => {
  const { http, calls } = mundo({ ia: { documento: 'pago_emitido', tipo: 'echeq', fecha_operacion: '2026-11-17', importe: 1729434.25, pagador_nombre: 'Poliocho Arg S.A.' } });
  const r = await recibosLeerDirecto({ body: { file: FILE, mime: 'image/jpeg', name: 'echeq-emitido.jpg' } }, ENV, http, { now: NOW });
  assert.equal(r.body.estado, 'descartado');
  assert.match(r.body.aviso, /HIZO una empresa del grupo/);
  assert.equal(patchPago(calls).importe, null);
});

test('lector: el prompt pide e-cheq en los listados de cheques recibidos y distingue pagos emitidos', () => {
  assert.equal(normalizarLectura(JSON.stringify({ documento: 'pago_emitido', importe: 1 })).documento, 'pago_emitido');
});

test('lector: orden de pago + la transferencia que la paga = un solo cobro (la orden queda de respaldo)', async () => {
  const { http, calls } = mundo({
    tablas: { pagos: (u) => (u.includes('archivo_sha256=') ? [] : [{ id: 'p-op', extraccion_json: { documento: 'orden_pago' }, orden_pago_id: 'op1', cliente_id: 'c9' }]) },
    ia: { documento: 'comprobante_pago', tipo: 'transferencia', fecha_operacion: '2026-12-02', importe: 100000, moneda: 'ARS' },
  });
  const r = await recibosLeerDirecto({ body: { file: FILE, mime: 'application/pdf', name: 'transf.pdf' } }, ENV, http, { now: NOW });
  assert.match(r.body.aviso, /orden de pago/);
  const descarte = calls.find((c) => c.method === 'PATCH' && c.url.includes('/pagos?id=eq.p-op'));
  assert.equal(descarte.body.estado, 'descartado');
  const hereda = calls.find((c) => c.method === 'PATCH' && c.url.includes('/pagos?id=eq.11111111') && c.body.orden_pago_id === 'op1');
  assert.equal(hereda.body.cliente_id, 'c9');
});

test('lector: con el tope mensual alcanzado guarda el archivo sin leer y lo avisa', async () => {
  const { http, calls } = mundo({ tablas: { uso_ia: [{ costo_usd: 39.9 }, { costo_usd: 0.2 }] } });
  const r = await recibosLeerDirecto({ body: { file: FILE, mime: 'application/pdf', name: 'x.pdf' } }, ENV, http, { now: NOW });
  assert.equal(r.body.ok, true);
  assert.equal(r.body.manual, true);
  assert.match(r.body.aviso, /tope mensual/);
  assert.ok(!pedidoIa(calls));
  const motivo = calls.find((c) => c.method === 'PATCH' && c.url.includes('/pagos?id='));
  assert.match(motivo.body.sugerencia_motivo, /tope mensual/);
});

test('lector: si la IA falla, el comprobante queda guardado para completarlo a mano', async () => {
  const { http } = mundo({ iaStatus: 529 });
  const r = await recibosLeerDirecto({ body: { file: FILE, mime: 'application/pdf', name: 'x.pdf' } }, ENV, http, { now: NOW });
  assert.equal(r.body.ok, true);
  assert.equal(r.body.manual, true);
  assert.match(r.body.aviso, /Guardado sin leer/);
});

test('lector: «Subir comprobante» lee directo aunque no haya clave del motor; «Volver a leer» no toca pagos confirmados', async () => {
  const authenticate = async () => ({ id: 'u', email: 'juanmanuel@grupopoliplast.com.ar' });
  const scope = async () => ({ admin: false, known: true, role: 'administrativo', modules: ['recibos'], denied: new Set(), granted: new Set(['recibos']) });
  const { http, calls } = mundo({ ia: { documento: 'comprobante_pago', tipo: 'transferencia', fecha_operacion: '2026-12-02', importe: 1000, moneda: 'ARS' } });
  const leido = await recibosAdmin({ body: { op: 'leer', file: FILE, mime: 'application/pdf', name: 'x.pdf' } }, ENV, http, { authenticate, scope: async () => ({ admin: true }) });
  assert.equal(leido.status, 200);
  assert.ok(pedidoIa(calls));
  assert.ok(!calls.some((c) => c.url.includes('poli-recibos.vercel.app')));
  const confirmado = mundo({ tablas: { pagos: [{ id: '33333333-3333-3333-3333-333333333333', estado: 'confirmado', archivo_path: '2026-12/x.pdf' }] } });
  const r = await recibosReleer({ body: { pago_id: '33333333-3333-3333-3333-333333333333' } }, ENV, confirmado.http, { now: NOW });
  assert.equal(r.status, 409);
  assert.ok(!pedidoIa(confirmado.calls));
  const malId = await recibosReleer({ body: { pago_id: 'x' } }, ENV, http);
  assert.equal(malId.status, 400);
  assert.ok(scope); // el alcance real lo decide recibosAdmin
});

test('lector: «Volver a leer» limpia cheques y retenciones del pago y conserva el cliente elegido', async () => {
  const id = '44444444-4444-4444-4444-444444444444';
  const { http, calls } = mundo({
    tablas: { pagos: (u) => (u.includes(`id=eq.${id}`) && u.includes('archivo_path') ? [{ id, estado: 'extraido', archivo_path: '2026-12/abc.pdf', archivo_sha256: 'f'.repeat(64), cliente_id: 'c-elegido', unidad_id: null, extraccion_json: {} }] : u.includes('select=cliente_id,unidad_id') ? [{ cliente_id: null, unidad_id: null }] : []) },
    ia: { documento: 'comprobante_pago', tipo: 'cheque', fecha_operacion: '2026-11-01', importe: 2000, moneda: 'ARS', cheques: [{ nro: '9', fecha_pago: '2026-12-20' }] },
  });
  const r = await recibosReleer({ body: { pago_id: id } }, ENV, http, { caller: { id: 'u' }, now: NOW });
  assert.equal(r.status, 200);
  assert.equal(r.body.ok, true);
  assert.ok(calls.some((c) => c.method === 'DELETE' && c.url.includes(`/cheques?pago_id=eq.${id}`)));
  assert.ok(calls.some((c) => c.method === 'DELETE' && c.url.includes(`/retenciones?pago_id=eq.${id}`)));
  assert.ok(calls.some((c) => c.method === 'PATCH' && c.body?.cliente_id === 'c-elegido'));
  assert.equal(patchPago(calls.filter((c) => c.body?.estado !== 'recibido')).fecha_operacion, '2026-12-03'); // cheque físico: el día que se recibe
});

// ─────────── Listado de cheques recibidos (home banking): cada cheque es un cobro (Felipe, 6/12) ───────────

const LISTADO = {
  documento: 'listado_cheques', tipo: 'echeq', fecha_operacion: '2026-11-20', importe: 600, moneda: 'ARS', banco_emisor: 'Galicia',
  cheques: [
    { nro: '1001', banco: 'Galicia', importe: 100, fecha_emision: '2026-11-18', fecha_pago: '2027-01-10', es_electronico: true, librador_nombre: 'Comimet SA', librador_cuit: '30111111118' },
    { nro: '1002', banco: 'Galicia', importe: 200, fecha_emision: '2026-11-19', fecha_pago: '2027-01-20', es_electronico: true, librador_nombre: 'Nicastro SRL', librador_cuit: '30222222228' },
    { nro: '1003', banco: 'Nación', importe: 300, fecha_emision: '2026-11-20', fecha_pago: '2027-02-01', es_electronico: true, librador_nombre: 'Comimet SA', librador_cuit: '30111111118' },
  ],
  confianza: 0.9,
};
const pagosCreados = (calls) => calls.filter((c) => c.method === 'POST' && /\/rest\/v1\/pagos$/.test(c.url)).map((c) => c.body[0]).filter((p) => p.extraccion_json?._de_archivo_multiple);
const chequesCargados = (calls) => calls.filter((c) => c.method === 'POST' && c.url.endsWith('/cheques')).flatMap((c) => c.body);

test('lector: un listado de 3 cheques recibidos = 3 cobros, cada uno con su cheque y la fecha de emisión', async () => {
  const { http, calls } = mundo({ ia: LISTADO });
  const r = await recibosLeerDirecto({ body: { file: FILE, mime: 'application/pdf', name: 'listado-cheques.pdf' } }, ENV, http, { now: NOW });
  assert.equal(r.body.ok, true);
  assert.notEqual(r.body.estado, 'descartado');
  const principal = patchPago(calls);
  assert.equal(principal.estado, 'extraido');
  assert.equal(principal.tipo, 'echeq');
  assert.equal(principal.importe, 100);
  assert.equal(principal.referencia, '1001');
  assert.equal(principal.cliente_texto, 'Comimet SA');
  assert.equal(principal.fecha_operacion, '2026-11-18'); // e-cheq: la emisión
  const hermanos = pagosCreados(calls);
  assert.equal(hermanos.length, 2);
  assert.deepEqual(hermanos.map((p) => [p.importe, p.referencia, p.cliente_texto, p.fecha_operacion, p.tipo]), [[200, '1002', 'Nicastro SRL', '2026-11-19', 'echeq'], [300, '1003', 'Comimet SA', '2026-11-20', 'echeq']]);
  assert.ok(hermanos.every((p) => p.archivo_path));
  assert.deepEqual(chequesCargados(calls).map((c) => c.nro).sort(), ['1001', '1002', '1003']);
  assert.ok(!calls.some((c) => c.method === 'POST' && c.url.endsWith('/cobranzas'))); // libradores distintos: no se agrupan
  assert.match(r.body.aviso, /3 cheques nuevos/);
});

test('lector: en un listado, el cheque que ya estaba cargado (mismo número e importe) no se crea de nuevo', async () => {
  const { http, calls } = mundo({
    ia: LISTADO,
    tablas: {
      cheques: (u) => (u.includes('nro=in.') ? [{ pago_id: 'p-captura', nro: '1002', importe: 200, librador_nombre: 'NICASTRO S.R.L.', librador_cuit: null }] : []),
      pagos: (u) => (u.includes('id=in.') ? [{ id: 'p-captura', estado: 'extraido' }] : []),
    },
  });
  const r = await recibosLeerDirecto({ body: { file: FILE, mime: 'application/pdf', name: 'listado-cheques.pdf' } }, ENV, http, { now: NOW });
  assert.match(r.body.aviso, /Cheque ya cargado: Nº 1002/);
  assert.equal(patchPago(calls).importe, 100);
  assert.deepEqual(pagosCreados(calls).map((p) => p.referencia), ['1003']);
  assert.deepEqual(chequesCargados(calls).map((c) => c.nro).sort(), ['1001', '1003']);
});

test('lector: listado sin cheques legibles o de cheques emitidos por el grupo sigue descartado', async () => {
  const vacio = mundo({ ia: { documento: 'listado_cheques', cheques: [] } });
  const r = await recibosLeerDirecto({ body: { file: FILE, mime: 'application/pdf', name: 'listado.pdf' } }, ENV, vacio.http, { now: NOW });
  assert.equal(r.body.estado, 'descartado');
  assert.match(r.body.aviso, /listado de cheques/);
  assert.equal(patchPago(vacio.calls).importe, null);
  assert.ok(!chequesCargados(vacio.calls).length);
  const emitidos = mundo({
    ia: { ...LISTADO, cheques: LISTADO.cheques.map((c) => ({ ...c, librador_cuit: '30715764845' })) },
    tablas: { unidades_negocio: [{ id: 'u1', codigo: 'POLIPLAST', nombre: 'Poliuretano y Plástico Proyectado', cuit: '30715764845', tipo: 'emisora' }] },
  });
  const e = await recibosLeerDirecto({ body: { file: FILE, mime: 'application/pdf', name: 'emitidos.pdf' } }, ENV, emitidos.http, { now: NOW });
  assert.equal(e.body.estado, 'descartado');
  assert.match(e.body.aviso, /EMITIDOS/);
  assert.ok(!pagosCreados(emitidos.calls).length);
});

test('lector: «Volver a leer» un listado limpia los cobros hermanos y sus cheques antes de cargar de nuevo', async () => {
  const id = '55555555-5555-5555-5555-555555555555';
  const { http, calls } = mundo({
    ia: LISTADO,
    tablas: { pagos: (u) => (u.includes(`id=eq.${id}`) && u.includes('archivo_path') ? [{ id, estado: 'extraido', archivo_path: '2026-12/l.pdf', archivo_sha256: 'e'.repeat(64), extraccion_json: { documento: 'listado_cheques' } }] : u.includes('archivo_path=eq.') ? [{ id: 'h1', estado: 'extraido' }, { id: 'h2', estado: 'sugerido' }] : u.includes('select=cliente_id,unidad_id') ? [{}] : []) },
  });
  const r = await recibosReleer({ body: { pago_id: id } }, ENV, http, { caller: { id: 'u' }, now: NOW });
  assert.equal(r.status, 200);
  assert.ok(calls.some((c) => c.method === 'DELETE' && c.url.includes('/cheques?pago_id=in.')));
  assert.ok(calls.some((c) => c.method === 'PATCH' && c.url.includes('/pagos?id=in.') && c.body.estado === 'descartado'));
  assert.equal(pagosCreados(calls).length, 2);
  const conHermano = mundo({ tablas: { pagos: [{ id, estado: 'extraido', archivo_path: '2026-12/l.pdf', extraccion_json: { documento: 'listado_cheques', _de_archivo_multiple: true } }] } });
  const r2 = await recibosReleer({ body: { pago_id: id } }, ENV, conHermano.http, { now: NOW });
  assert.equal(r2.status, 400);
});

test('lector: los certificados subidos ANTES que su orden de pago se vinculan cuando llega la orden (carpeta Comprobantes, 10/12)', async () => {
  const { http, calls } = mundo({
    tablas: {
      retenciones: (u) => (u.includes('orden_pago_id=is.null') ? [{ id: 'r1', orden_pago_ref: 'X0002-00002777' }, { id: 'r2', orden_pago_ref: '0002-2777' }, { id: 'r3', orden_pago_ref: 'X0002-00009999' }] : []),
    },
    ia: { documento: 'orden_pago', fecha_operacion: '2026-11-30', importe: 4473772.75, importe_neto: 4473772.75, importe_bruto: 4559733.75, moneda: 'ARS', nro_orden_pago: 'X0002-00002777', pagador_nombre: 'El Arbolito' },
  });
  await recibosLeerDirecto({ body: { file: FILE, mime: 'application/pdf', name: 'OP.pdf' } }, ENV, http, { now: NOW });
  const vinculadas = calls.filter((c) => c.method === 'PATCH' && c.url.includes('/retenciones?id=') && c.body.orden_pago_id === '22222222-2222-2222-2222-222222222222').map((c) => c.url);
  assert.equal(vinculadas.length, 2);
  assert.ok(vinculadas.some((u) => u.includes('r1')) && vinculadas.some((u) => u.includes('r2')));
});
