import "./setup-dom.mjs"; // arma el DOM (jsdom) también si se corre este archivo solo: node --test <archivo>
import test from 'node:test';
import assert from 'node:assert/strict';
import { cambiosDe, correccionesDe, crearPagoManual, desconfirmarPago, emisionPorDefecto, faltantes, guardarPago, descartarPago, leido, marcarConRecibo, pagoManual, parseMonto, recuperarPago, sugerirClientes, variantesCuit } from '../src/recibos-bandeja.mjs';
import { resumenEntrenamiento } from '../src/cobros-extra.mjs';
import { recibosAdmin, resultadoLectura } from '../lib/recibos-api.mjs';

// Cliente falso de Supabase: cada consulta es un objeto encadenable que anota lo que se pidió y responde según la tabla.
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

test('recibos bandeja: montos como los escribe la gente', () => {
  assert.equal(parseMonto('1.234,56'), 1234.56);
  assert.equal(parseMonto('5.000.000'), 5000000);
  assert.equal(parseMonto('$ 1500.5'), 1500.5);
  assert.equal(parseMonto(''), null);
  assert.deepEqual(variantesCuit('30-71576484-5'), ['30715764845', '30-71576484-5']);
  assert.deepEqual(variantesCuit('123'), []);
});

test('recibos bandeja: qué falta para confirmar', () => {
  const ok = { fecha: '2026-12-02', importe: '1000', cliente_id: 'c', unidad_id: 'u', tipo: 'transferencia' };
  assert.deepEqual(faltantes(ok), []);
  assert.deepEqual(faltantes({ ...ok, cliente_id: '' }), ['el cliente']);
  assert.deepEqual(faltantes({ ...ok, tipo: 'echeq' }, []), ['los datos del e-cheq']);
  assert.deepEqual(faltantes({ ...ok, tipo: 'cheque' }, [{ nro: '1', fecha_emision: '2026-12-01', fecha_pago: '' }]), ['la fecha de cobro del cheque']);
  assert.equal(faltantes({ ...ok, tipo: 'cheque' }, [{ nro: '1', fecha_emision: '2026-12-10', fecha_pago: '2026-12-01' }]).length, 1);
  assert.deepEqual(faltantes({ ...ok, tipo: 'cheque' }, [{ nro: '1', fecha_emision: '2026-12-01', fecha_pago: '2026-12-30' }]), []);
});

test('recibos bandeja: cambios y correcciones', () => {
  const actual = { tipo: 'transferencia', importe: '1000', fecha_operacion: '2026-12-01', cliente_id: null, unidad_id: null, unidad_sugerida_id: 'u1', cuenta_destino_id: null, referencia: null, moneda: 'ARS' };
  const cambios = cambiosDe(actual, { fecha: '2026-12-01', importe: '1.000', moneda: 'ARS', tipo: 'transferencia', unidad_id: 'u1', cuenta_id: '', cliente_id: 'c1', referencia: ' 123 ' });
  assert.equal(cambios.importe, 1000);
  assert.equal(cambios.referencia, '123');
  assert.equal(cambios.comprobantes_cb, null); // cambió el cliente
  assert.deepEqual(correccionesDe(actual, cambios).map((f) => f.campo), ['referencia', 'cliente']);
  assert.equal(leido({ extraccion_json: { pagador_nombre: 'JUAN', pagador_cuit: '20-1-2' } }).pagadorCuit, '2012');
});

const PAGO = { id: 'p1', estado: 'extraido', tipo: 'transferencia', importe: 5000, fecha_operacion: '2026-12-02', moneda: 'ARS', cliente_id: null, unidad_id: null, unidad_sugerida_id: 'u1', cliente_texto: 'JUAN PEREZ', banco_emisor: 'Galicia', extraccion_json: { documento: 'comprobante_pago', destino_cbu: '0'.repeat(22) }, archivo_path: 'api/2026-12/x.jpg' };
const BORRADOR = { fecha: '2026-12-02', importe: '5000', moneda: 'ARS', tipo: 'transferencia', unidad_id: 'u1', cuenta_id: 'k1', cliente_id: 'c1', referencia: '' };

test('recibos bandeja: confirmar escribe estado, auditoría y aprende el alias', async () => {
  const db = fakeDb((q) => {
    if (q.table === 'pagos' && op(q, 'maybeSingle')) return { data: PAGO };
    if (q.table === 'pagos_duplicados') return { data: [] };
    if (q.table === 'pagos' && op(q, 'update')) return { data: [{ id: 'p1' }] };
    if (q.table === 'clientes') return { data: { razon_social: 'PEREZ JUAN SRL' } };
    if (q.table === 'cuentas_bancarias' && op(q, 'maybeSingle')) return { data: { id: 'k1', cbu: null, alias: null, aliases: [] } };
    return { data: [] };
  });
  const result = await guardarPago(db, { pago: PAGO, borrador: BORRADOR, confirmar: true, user: { id: 'u-felipe', email: 'felipe@x' }, por: 'Felipe' });
  assert.equal(result.ok, true);
  assert.equal(result.confirmado, true);
  const upd = db.calls.find((q) => q.table === 'pagos' && op(q, 'update'));
  const payload = op(upd, 'update')[1];
  assert.equal(payload.estado, 'confirmado');
  assert.equal(payload.confirmado_por, 'u-felipe');
  assert.deepEqual(op(upd, 'in'), ['in', 'estado', ['recibido', 'extraido', 'sugerido']]); // no pisa si otro ya lo confirmó
  assert.ok(db.calls.some((q) => q.table === 'auditoria' && op(q, 'insert')[1].accion === 'confirmar'));
  assert.ok(db.calls.some((q) => q.table === 'clientes_alias' && op(q, 'upsert')[1].alias === 'JUAN PEREZ'));
  assert.ok(db.calls.some((q) => q.table === 'correcciones_lectura'));
});

test('recibos bandeja: freno anti doble recibo y datos incompletos', async () => {
  const dup = fakeDb((q) => {
    if (q.table === 'pagos' && op(q, 'maybeSingle')) return { data: PAGO };
    if (q.table === 'pagos_duplicados') return { data: [{ otro_id: 'p0' }] };
    if (q.table === 'pagos' && op(q, 'update')) return { data: [{ id: 'p1' }] };
    return { data: [] };
  });
  const blocked = await guardarPago(dup, { pago: PAGO, borrador: BORRADOR, confirmar: true, user: { id: 'u' } });
  assert.equal(blocked.confirmado, false);
  assert.match(blocked.aviso, /mismo número de operación/);
  assert.equal(op(dup.calls.find((q) => q.table === 'pagos' && op(q, 'update')), 'update')[1].estado, undefined);

  const incompleto = await guardarPago(dup, { pago: PAGO, borrador: { ...BORRADOR, cliente_id: '' }, confirmar: true, user: { id: 'u' } });
  assert.equal(incompleto.confirmado, false);
  assert.match(incompleto.aviso, /el cliente/);

  const yaNo = fakeDb((q) => (q.table === 'pagos' && op(q, 'maybeSingle') ? { data: { ...PAGO, estado: 'confirmado' } } : { data: [] }));
  assert.equal((await guardarPago(yaNo, { pago: PAGO, borrador: BORRADOR, confirmar: true })).ok, false);

  const carrera = fakeDb((q) => (q.table === 'pagos' && op(q, 'maybeSingle') ? { data: PAGO } : { data: [] }));
  const r = await guardarPago(carrera, { pago: PAGO, borrador: BORRADOR, confirmar: false });
  assert.equal(r.ok, false);
  assert.match(r.aviso, /Otra persona/);
});

test('recibos bandeja: descartar solo lo pendiente', async () => {
  const db = fakeDb((q) => (q.table === 'pagos' ? { data: [{ id: 'p1' }] } : { data: null }));
  assert.equal((await descartarPago(db, { pago: PAGO, motivo: 'repetido' })).ok, true);
  const upd = db.calls.find((q) => q.table === 'pagos');
  assert.equal(op(upd, 'update')[1].estado, 'descartado');
  assert.ok(op(upd, 'in'));
});

test('recibos bandeja: sugerencias por CUIT primero y sin repetir', async () => {
  const pago = { ...PAGO, extraccion_json: { pagador_nombre: 'Juan Perez', pagador_cuit: '20123456786' } };
  const db = fakeDb((q) => {
    if (q.table === 'clientes') return { data: [{ id: 'c1', razon_social: 'PEREZ JUAN', cuit: '20-12345678-6' }] };
    if (q.table === 'clientes_alias') return { data: [{ cliente: { id: 'c1', razon_social: 'PEREZ JUAN', cuit: null } }] };
    if (q.table === 'rpc:clientes_parecidos') return { data: [{ id: 'c2', razon_social: 'PEREZ HNOS', cuit: null, score: 0.6 }, { id: 'c3', razon_social: 'OTRO', score: 0.1 }] };
    return { data: [] };
  });
  const rows = await sugerirClientes(db, pago);
  assert.deepEqual(rows.map((r) => r.id), ['c1', 'c2']);
  assert.equal(rows[0].motivo, 'mismo CUIT');
  const cuitQuery = db.calls.find((q) => q.table === 'clientes');
  assert.deepEqual(op(cuitQuery, 'in')[2], ['20123456786', '20-12345678-6']);
});

test('recibos: leer un comprobante va al motor (si se pide) con la clave y no la devuelve', async () => {
  const authenticate = async () => ({ id: 'u', email: 'felipe@grupopoliplast.com.ar' });
  const scope = async () => ({ admin: true });
  const file = Buffer.from('hola').toString('base64');
  const sinClave = await recibosAdmin({ body: { op: 'leer', file, mime: 'image/jpeg' } }, {}, fetch, { authenticate, scope });
  assert.equal(sinClave.status, 503);
  const malTipo = await recibosAdmin({ body: { op: 'leer', file, mime: 'text/plain' } }, { RECIBOS_API_KEY: 'pr_x', RECIBOS_LECTOR: 'motor' }, fetch, { authenticate, scope });
  assert.equal(malTipo.status, 400);
  let sent = null;
  const http = async (url, options) => {
    sent = { url, key: options.headers['X-Api-Key'], method: options.method, file: options.body.get('file') };
    return new Response(JSON.stringify({ archivo_repetido: false, posible_duplicado: true, aviso: null, comprobante: { id: 'p9', estado: 'extraido' } }), { status: 201 });
  };
  const ok = await recibosAdmin({ body: { op: 'leer', file, mime: 'image/jpeg', name: 'foto rara!.jpeg' } }, { RECIBOS_API_KEY: 'pr_x', RECIBOS_LECTOR: 'motor' }, http, { authenticate, scope });
  assert.equal(ok.status, 200);
  assert.equal(sent.url, 'https://poli-recibos.vercel.app/api/v1/comprobantes');
  assert.equal(sent.method, 'POST');
  assert.equal(sent.key, 'pr_x');
  assert.equal(sent.file.name, 'foto_rara_.jpeg');
  assert.equal(ok.body.pago_id, 'p9');
  assert.equal(ok.body.posible_duplicado, true);
  assert.ok(!JSON.stringify(ok.body).includes('pr_x'));
  const sinPermiso = await recibosAdmin({ body: { op: 'leer', file, mime: 'image/jpeg' } }, { RECIBOS_API_KEY: 'pr_x', RECIBOS_LECTOR: 'motor' }, async () => new Response(JSON.stringify({ error: { codigo: 'sin_permiso' } }), { status: 403 }), { authenticate, scope });
  assert.equal(sinPermiso.status, 502);
  assert.match(sinPermiso.body.error, /permiso «leer»/);
  const denied = await recibosAdmin({ body: { op: 'leer', file, mime: 'image/jpeg' } }, { RECIBOS_API_KEY: 'pr_x', RECIBOS_LECTOR: 'motor' }, http, { authenticate, scope: async () => ({ admin: false, known: true, role: null, denied: new Set() }) });
  assert.equal(denied.status, 403);
  assert.deepEqual(resultadoLectura({}), { pago_id: null, archivo_repetido: false, posible_duplicado: false, aviso: null, estado: null });
});

test('recibos bandeja: pantalla — elegir el cliente sugerido habilita «Confirmar»', async () => {
  const React = (await import('react')).default;
  const { render, waitFor, cleanup, fireEvent } = await import('@testing-library/react');
  const { loadJsxModule } = await import('./helpers/load-jsx.mjs');
  const { default: RecibosBandeja } = await loadJsxModule('src/RecibosBandeja.jsx');
  const pago = { ...PAGO, extraccion_json: { pagador_nombre: 'Juan Perez', pagador_cuit: '20123456786' }, cliente: null, duplicados: [] };
  const db = fakeDb((q) => {
    if (q.table === 'pagos' && op(q, 'range')) return { data: [pago], count: 1 };
    if (q.table === 'pagos_duplicados') return { data: [] };
    if (q.table === 'unidades_negocio') return { data: [{ id: 'u1', codigo: 'POLIPLAST', nombre: 'Poliplast', activa: true }] };
    if (q.table === 'cuentas_bancarias') return { data: [] };
    if (q.table === 'clientes') return { data: [{ id: 'c1', razon_social: 'PEREZ JUAN', cuit: '20-12345678-6' }] };
    return { data: [] };
  });
  const client = { schema: () => db, auth: { getUser: async () => ({ data: { user: { id: 'u', email: 'felipe@grupopoliplast.com.ar' } } }) }, storage: null };
  try {
    render(React.createElement(RecibosBandeja, { client }));
    await waitFor(() => assert.ok(document.querySelector('.recibos-pago')));
    assert.match(document.querySelector('.recibos-pago').textContent, /\$ 5\.000/);
    const revisar = [...document.querySelectorAll('.recibos-pago button')].find((b) => /Revisar/.test(b.textContent));
    fireEvent.click(revisar);
    await waitFor(() => assert.ok(document.querySelector('.recibos-sugerencias button')));
    const confirmar = () => [...document.querySelectorAll('.recibos-editor button')].find((b) => /Confirmar/.test(b.textContent));
    assert.equal(confirmar().disabled, true);
    fireEvent.click(document.querySelector('.recibos-sugerencias button'));
    await waitFor(() => assert.ok(document.querySelector('.recibos-elegido')));
    assert.equal(confirmar().disabled, false);
  } finally { cleanup(); }
});


test('recibos bandeja: dólares piden y guardan el tipo de cambio (la base no deja confirmar USD sin TC)', () => {
  const ok = { fecha: '2026-12-02', importe: '1000', cliente_id: 'c', unidad_id: 'u', tipo: 'transferencia', moneda: 'USD', tc: '' };
  assert.deepEqual(faltantes(ok), ['el tipo de cambio']);
  assert.deepEqual(faltantes({ ...ok, tc: '1.475,50' }), []);
  const actual = { tipo: 'transferencia', moneda: 'USD', cliente_id: 'c', unidad_id: 'u' };
  const usd = cambiosDe(actual, { ...ok, tc: '1.475,50' });
  assert.equal(usd.tc_aplicado, 1475.5);
  assert.equal(usd.importe_ars, 1475500);
  const ars = cambiosDe(actual, { ...ok, moneda: 'ARS', tc: '1500' });
  assert.equal(ars.tc_aplicado, null);
  assert.equal(ars.importe_ars, 1000);
});

test('recibos bandeja: emisión del cheque por defecto = día recibido, nunca después del pago', () => {
  assert.equal(emisionPorDefecto('2026-12-03', '2027-01-15'), '2026-12-03');
  assert.equal(emisionPorDefecto('2026-12-03', '2026-11-30'), '2026-11-30');
  assert.equal(emisionPorDefecto('', '2026-11-30'), '2026-11-30');
  assert.equal(emisionPorDefecto('', ''), '');
});

test('recibos bandeja: las correcciones de cliente/empresa se guardan con el nombre, no con el id', () => {
  const nombres = (tipo, id) => ({ 'cliente:c1': 'ACME SA', 'empresa:u1': 'POLIPLAST' })[`${tipo}:${id}`] || id;
  const filas = correccionesDe({ cliente_id: null, unidad_sugerida_id: null }, { cliente_id: 'c1', unidad_id: 'u1' }, nombres);
  assert.deepEqual(filas.map((f) => [f.campo, f.final]), [['cliente', 'ACME SA'], ['empresa', 'POLIPLAST']]);
});

test('recibos bandeja: cargar a mano, «ya tenía recibo» y recuperar descartados', async () => {
  assert.equal(pagoManual({ importe: '', fecha: '2026-12-03' }).error, 'Poné el importe.');
  assert.equal(pagoManual({ importe: '100', fecha: '' }).error, 'Poné la fecha.');
  const { row } = pagoManual({ importe: '1.500', fecha: '2026-12-03', tipo: 'efectivo', pagador: ' Juan ' });
  assert.equal(row.estado, 'extraido');
  assert.equal(row.origen, 'manual');
  assert.equal(row.importe, 1500);
  assert.equal(row.cliente_texto, 'Juan');
  const db = fakeDb((q) => {
    if (q.table === 'pagos' && op(q, 'insert')) return { data: { id: 'nuevo' } };
    if (q.table === 'pagos' && op(q, 'update')) return { data: [{ id: 'p1' }] };
    return { data: [] };
  });
  assert.deepEqual(await crearPagoManual(db, { importe: '10', fecha: '2026-12-03' }, { por: 'Juan Manuel' }), { ok: true, id: 'nuevo' });
  assert.equal(op(db.calls.find((q) => q.table === 'pagos' && op(q, 'insert')), 'insert')[1].subido_por, 'Juan Manuel');
  assert.equal((await marcarConRecibo(db, { pago: { id: 'p1' }, nro: ' 0006-123 ' })).ok, true);
  const marca = db.calls.filter((q) => q.table === 'pagos' && op(q, 'update')).pop();
  assert.equal(op(marca, 'update')[1].estado, 'recibo_emitido');
  assert.match(op(marca, 'update')[1].sugerencia_motivo, /0006-123/);
  assert.deepEqual(op(marca, 'in'), ['in', 'estado', ['recibido', 'extraido', 'sugerido']]);
  assert.equal((await recuperarPago(db, { pago: { id: 'p1' } })).ok, true);
  const vuelta = db.calls.filter((q) => q.table === 'pagos' && op(q, 'update')).pop();
  assert.ok(vuelta.ops.some(([n, col, v]) => n === 'eq' && col === 'estado' && v === 'descartado'));
  assert.equal(op(vuelta, 'update')[1].estado, 'extraido');
});

test('cobros entrenamiento: separa lo que leyó la IA de lo que asignó la persona', () => {
  const r = resumenEntrenamiento([
    { pago_id: 'a', campo: 'importe', valor_leido: '1', valor_final: '10' },
    { pago_id: 'a', campo: 'cliente', valor_leido: null, valor_final: 'ACME' },
    { pago_id: 'b', campo: 'fecha', valor_leido: '2026-10-29', valor_final: null },
  ], 4);
  assert.deepEqual(r.lectura.map((c) => c.campo).sort(), ['fecha', 'importe']);
  assert.deepEqual(r.asignacion.map((c) => c.campo), ['cliente']);
  assert.equal(r.ejemplos, 1);
});

test('recibos bandeja: pantalla — ayuda para quien empieza, cargar a mano y TC en dólares', async () => {
  const React = (await import('react')).default;
  const { render, waitFor, cleanup, fireEvent } = await import('@testing-library/react');
  const { loadJsxModule } = await import('./helpers/load-jsx.mjs');
  const { default: RecibosBandeja } = await loadJsxModule('src/RecibosBandeja.jsx');
  const pago = { ...PAGO, moneda: 'USD', importe: 100, extraccion_json: { pagador_nombre: 'Juan Perez' }, cliente: null, duplicados: [] };
  const db = fakeDb((q) => {
    if (q.table === 'pagos' && op(q, 'range')) return { data: [pago], count: 1 };
    if (q.table === 'tipo_cambio') return { data: [{ fecha: '2026-12-02', venta: 1480 }] };
    if (q.table === 'unidades_negocio') return { data: [{ id: 'u1', codigo: 'POLIPLAST', nombre: 'Poliplast', activa: true }] };
    return { data: [] };
  });
  const client = { schema: () => db, auth: { getUser: async () => ({ data: { user: { id: 'u', email: 'juanmanuel@grupopoliplast.com.ar' } } }) }, storage: null };
  try {
    render(React.createElement(RecibosBandeja, { client }));
    await waitFor(() => assert.ok(document.querySelector('.recibos-pago')));
    const ayuda = document.querySelector('.recibos-ayuda');
    assert.match(ayuda.textContent, /Si no entendés un comprobante/);
    assert.match(ayuda.textContent, /COT/);
    const manual = [...document.querySelectorAll('button')].find((b) => /Cargar a mano/.test(b.textContent));
    fireEvent.click(manual);
    await waitFor(() => assert.ok(document.querySelector('.recibos-manual')));
    const revisar = [...document.querySelectorAll('.recibos-pago button')].find((b) => /Revisar/.test(b.textContent));
    fireEvent.click(revisar);
    await waitFor(() => {
      const tc = [...document.querySelectorAll('.recibos-pago .recibos-campos label')].find((l) => /Tipo de cambio/.test(l.textContent));
      assert.ok(tc && tc.querySelector('input').value === '1480');
    });
    assert.ok([...document.querySelectorAll('.recibos-editor button')].some((b) => /Ya tenía recibo/.test(b.textContent)));
  } finally { cleanup(); }
});

test('recibos bandeja: deshacer una confirmación (sin cobranza) devuelve el pago y saca el efectivo de la caja', async () => {
  const conCobranza = fakeDb((q) => (q.table === 'pagos' && op(q, 'maybeSingle') ? { data: { id: 'p1', estado: 'confirmado', cobranza_id: 'cb1' } } : { data: [] }));
  assert.match((await desconfirmarPago(conCobranza, { pago: { id: 'p1' } })).aviso, /cobranza/);
  const db = fakeDb((q) => {
    if (q.table === 'pagos' && op(q, 'maybeSingle')) return { data: { id: 'p1', estado: 'confirmado', cobranza_id: null, caja_id: 'k1' } };
    if (q.table === 'pagos' && op(q, 'update')) return { data: [{ id: 'p1' }] };
    return { data: [] };
  });
  assert.equal((await desconfirmarPago(db, { pago: { id: 'p1' } })).ok, true);
  assert.equal(op(db.calls.find((q) => q.table === 'pagos' && op(q, 'update')), 'update')[1].estado, 'extraido');
  assert.ok(db.calls.some((q) => q.table === 'movimientos_caja' && op(q, 'delete')));
  assert.ok(db.calls.some((q) => q.table === 'cheques' && op(q, 'update')?.[1].estado === 'en_cartera'));
});
