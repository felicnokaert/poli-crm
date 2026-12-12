import "./setup-dom.mjs"; // arma el DOM (jsdom) también si se corre este archivo solo: node --test <archivo>
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { claveNueva, crearClave, crearEnlace, enviarComentario, itemsDeHoy, porCampo, tokenNuevo, urlCarga } from '../src/cobros-extra.mjs';
import { cargaPublica, enlaceSirve } from '../lib/cobros-carga.mjs';
import { EMPRESA_CLAVES, diagnosticoContabilium } from '../lib/cobros-diagnostico.mjs';
import { COBROS_SOLO_DUENO, COBROS_TABS } from '../src/cobros-logic.mjs';
import { SUBMODULES, OPT_IN } from '../src/poliplast-app-plan.mjs';
import { accessAllows } from '../src/team-access.mjs';

function fakeDb(result = { error: null }) {
  const calls = [];
  const db = { calls, from(table) { return { insert(row) { calls.push([table, row]); return Promise.resolve(result); } }; } };
  return db;
}

test('cobros hoy: urgentes primero, ceros aparte, lo no leído aparte', () => {
  const now = Date.parse('2026-12-03T12:00:00Z');
  const r = itemsDeHoy({ cheques: 2, sercob: 0, porConfirmar: 5, sinCliente: 1, listos: 0, filasBanco: null, sinMail: 3, masViejo: '2026-11-30T12:00:00Z', sync: [{ ultima_at: '2026-11-28T00:00:00Z' }], recibos: [{ envios: [] }, { envios: [{ estado: 'enviado', destino: 'a@b.com' }] }, { envios: [{ estado: 'enviado', destino: '[PRUEBA] x' }] }] }, now);
  assert.equal(r.pendientes[0].clave, 'cheques');
  assert.equal(r.pendientes.find((i) => i.clave === 'enviar').cantidad, 2);
  assert.match(r.pendientes.find((i) => i.clave === 'confirmar').detalle, /3 días/);
  assert.equal(r.pendientes.find((i) => i.clave === 'sync').cantidad, 1);
  assert.ok(r.alDia.some((i) => i.clave === 'sercob'));
  assert.ok(r.sinDato.some((i) => i.clave === 'banco'));
  for (const i of r.pendientes) assert.ok([...COBROS_TABS, ...COBROS_SOLO_DUENO].some(([id]) => id === i.tab), i.tab);
});

test('cobros entrenamiento: dónde corrige la gente', () => {
  const c = porCampo([{ pago_id: 'a', campo: 'importe' }, { pago_id: 'b', campo: 'importe' }, { pago_id: 'b', campo: 'cliente' }], 4);
  assert.deepEqual(c.map((x) => [x.nombre, x.veces, x.pct]), [['Importe', 2, 50], ['Cliente', 1, 25]]);
});

test('cobros: «¿Falta algo?» y enlaces de carga', async () => {
  const db = fakeDb();
  assert.equal((await enviarComentario(db, { texto: 'x' })).ok, false);
  assert.equal((await enviarComentario(db, { texto: 'Falta filtrar por banco', pagina: 'cobros:cheques', por: 'Ana' })).ok, true);
  assert.deepEqual(db.calls[0], ['comentarios_equipo', { texto: 'Falta filtrar por banco', pagina: 'cobros:cheques', por: 'Ana' }]);
  assert.match(tokenNuevo(), /^[A-Za-z0-9_-]{32}$/);
  const db2 = fakeDb();
  const r = await crearEnlace(db2, { nombre: ' Metalúrgica Sur ', dias: 7, user: { id: 'u' } }, { token: 'T'.repeat(32), now: Date.parse('2026-12-03T00:00:00Z') });
  assert.equal(r.ok, true);
  assert.deepEqual(db2.calls[0], ['enlaces_carga', { nombre: 'Metalúrgica Sur', tipo: 'carga', token: 'T'.repeat(32), created_by: 'u', vence_at: '2026-12-10T00:00:00.000Z' }]);
  assert.equal(urlCarga('https://poli-crm.vercel.app/', 'abc'), 'https://poli-crm.vercel.app/subir/?t=abc');
  assert.equal(enlaceSirve({ activo: true, tipo: 'carga', vence_at: null }), true);
  assert.equal(enlaceSirve({ activo: true, tipo: 'admin' }), false);
  assert.equal(enlaceSirve({ activo: true, tipo: 'carga', vence_at: '2026-01-01T00:00:00Z' }, Date.parse('2026-12-03')), false);
  assert.equal(enlaceSirve({ activo: false, tipo: 'carga' }), false);
});

test('cobros claves: igual que PoliRecibos (pr_ + 43, hash sha256), solo admins', async () => {
  const k = await claveNueva();
  assert.match(k.clave, /^pr_[A-Za-z0-9_-]{43}$/);
  assert.equal(k.hash, createHash('sha256').update(k.clave).digest('hex'));
  assert.equal(k.prefijo, k.clave.slice(0, 9));
  const db = fakeDb();
  assert.equal((await crearClave(db, { nombre: 'X', scopes: [] })).ok, false);
  const r = await crearClave(db, { nombre: 'Pruebas', scopes: ['leer', 'otro'], entorno: 'real' });
  assert.equal(r.ok, true);
  assert.deepEqual(db.calls[0][1].scopes, ['leer']);
  assert.equal(db.calls[0][1].entorno, 'real');
  assert.ok(!('clave' in db.calls[0][1]), 'la clave completa no se guarda');
  const negado = await crearClave(fakeDb({ error: { message: 'new row violates row-level security policy', code: '42501' } }), { nombre: 'X', scopes: ['leer'] });
  assert.match(negado.aviso, /administrador/);
  // 04/12: la pestaña «Claves de API» salió de Cobros (la lógica queda por si vuelve).
  assert.ok(!COBROS_TABS.some(([id]) => id === 'claves'));
  assert.deepEqual(COBROS_TABS.map(([, t]) => t), SUBMODULES.recibos);
});

test('cobros carga pública: valida el enlace, lee con el motor y anota quién subió', async () => {
  const env = { SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'srv', RECIBOS_API_KEY: 'k', RECIBOS_LECTOR: 'motor', COBROS_CARGA_PUBLICA: '1' };
  // 11/12: sin COBROS_CARGA_PUBLICA=1 la carga por enlace está apagada (no lee nada).
  const apagada = await cargaPublica({ method: 'GET', query: { t: 'A'.repeat(32) } }, { ...env, COBROS_CARGA_PUBLICA: '' }, async () => { throw new Error('no debería llamar'); });
  assert.equal(apagada.status, 410);
  const token = 'A'.repeat(32);
  const calls = [];
  const http = async (url, init = {}) => {
    calls.push([String(url), init.method || 'GET', init.headers?.['Accept-Profile'], init.body]);
    if (String(url).includes('/enlaces_carga?select=')) return { ok: true, json: async () => [{ id: 'e1', nombre: 'Cliente X', activo: true, tipo: 'carga', vence_at: null }] };
    if (String(url).includes('/api/v1/comprobantes')) return { ok: true, status: 200, json: async () => ({ comprobante: { id: '11111111-2222-3333-4444-555555555555', estado: 'extraido' } }) };
    return { ok: true, json: async () => ({}) };
  };
  const get = await cargaPublica({ method: 'GET', query: { t: token } }, env, http);
  assert.deepEqual(get, { status: 200, body: { ok: true, nombre: 'Cliente X' } });
  assert.equal(calls[0][2], 'recibos');
  const mal = await cargaPublica({ method: 'GET', query: { t: 'corto' } }, env, http);
  assert.equal(mal.status, 404);
  const post = await cargaPublica({ method: 'POST', body: { t: token, quien: 'Ana', mime: 'application/pdf', file: 'JVBERi0=', name: 'pago.pdf' } }, env, http);
  assert.equal(post.status, 200);
  assert.equal(post.body.ok, true);
  assert.ok(!('pago_id' in post.body), 'no devuelve datos del pago');
  const parche = calls.find(([url, m]) => m === 'PATCH' && url.includes('/pagos?id=eq.'));
  assert.deepEqual(JSON.parse(parche[3]), { enlace_id: 'e1', subido_por: 'Ana', origen: 'enlace' });
  assert.ok(calls.some(([url, m]) => m === 'PATCH' && url.includes('/enlaces_carga?id=eq.e1')));
});

test('cobros diagnóstico: empresas de Cobros → claves de Contabilium y búsqueda en vivo', async () => {
  assert.equal(EMPRESA_CLAVES.BENOSILIO, 'FOAMFACTORY');
  assert.equal(EMPRESA_CLAVES.FOAMFACTORY, 'COMARG');
  assert.equal((await diagnosticoContabilium({ body: { empresa: 'SERCOB', q: 'abc' } }, {}, null)).status, 400);
  const env = { CONTABILIUM_POLIPLAST_CLIENT_ID: 'i', CONTABILIUM_POLIPLAST_CLIENT_SECRET: 's' };
  const http = async (url) => {
    const u = String(url);
    if (u.endsWith('/token')) return { ok: true, json: async () => ({ access_token: 't' }) };
    if (u.includes('/api/clientes/search')) return { ok: true, json: async () => ({ Items: [{ Id: 7, RazonSocial: 'Thorne', NroDoc: '30111' }] }) };
    if (u.includes('/api/comprobantes/search')) return { ok: true, json: async () => ({ Items: [{ Id: 1, IdCliente: 7, TipoFc: 'FCA', Numero: '0006-1', FechaEmision: '2026-12-01T00:00:00', ImporteTotalNeto: '1.000,50', Saldo: '0' }, { Id: 2, IdCliente: 9 }] }) };
    return { ok: false, json: async () => ({}) };
  };
  const r = await diagnosticoContabilium({ body: { empresa: 'POLIPLAST', q: 'thorne' } }, env, http, { now: () => Date.parse('2026-12-03T15:00:00Z') });
  assert.equal(r.status, 200);
  assert.equal(r.body.comprobantes.length, 1);
  assert.equal(r.body.comprobantes[0].total, 1000.5);
  assert.equal(r.body.desde, '2026-10-19');
});

function chainDb(responder) {
  const builder = (table) => {
    const q = { table, ops: [] };
    const chain = new Proxy({}, {
      get(_, prop) {
        if (prop === 'then') { const r = responder(q) || { data: [], error: null, count: 0 }; return (res, rej) => Promise.resolve(r).then(res, rej); }
        return (...args) => { q.ops.push([prop, ...args]); return chain; };
      },
    });
    return chain;
  };
  return { from: builder };
}

test('cobros pantallas: Hoy, Enlaces y Cheques (cheques y e-cheqs separados)', async () => {
  const React = (await import('react')).default;
  const { render, waitFor, cleanup, fireEvent } = await import('@testing-library/react');
  const { loadJsxModule } = await import('./helpers/load-jsx.mjs');
  const { CobrosHoy, CobrosEnlaces } = await loadJsxModule('src/CobrosExtras.jsx');
  const { default: CobrosCheques } = await loadJsxModule('src/CobrosCheques.jsx');
  const db = chainDb((q) => {
    if (q.table === 'cheques' && q.ops.some(([op, sel]) => op === 'select' && /librador_cuit/.test(sel))) return { data: [
      { id: 'c1', nro: 'E123', importe: 100, estado: 'en_cartera', fecha_pago: '2026-12-20', pago: { tipo: 'echeq', cliente: { razon_social: 'A' } } },
      { id: 'c2', nro: '0042', importe: 50, estado: 'en_cartera', fecha_pago: '2026-12-21', es_electronico: false, pago: { tipo: 'cheque', cliente: { razon_social: 'B' } } },
    ], error: null };
    if (q.table === 'enlaces_carga') return { data: [{ id: 'e1', token: 'T'.repeat(32), nombre: 'Metalúrgica Sur', activo: true, tipo: 'carga', created_at: '2026-12-01' }], error: null };
    if (q.table === 'pagos' && q.ops.some(([op]) => op === 'not')) return { data: [{ enlace_id: 'e1' }, { enlace_id: 'e1' }], error: null };
    if (q.table === 'pagos') return { data: [], count: 4, error: null };
    return { data: [], count: 0, error: null };
  });
  const client = { schema: () => db, auth: { getUser: async () => ({ data: { user: { id: 'u' } } }) } };
  try {
    const irA = [];
    render(React.createElement(CobrosHoy, { client, irA: (t) => irA.push(t) }));
    await waitFor(() => assert.ok(document.querySelector('.cobros-hoy-item')));
    fireEvent.click(document.querySelector('.cobros-hoy-item button'));
    assert.ok(irA.length === 1);
    cleanup();
    render(React.createElement(CobrosEnlaces, { client }));
    await waitFor(() => assert.ok(document.querySelector('.recibos-pago')));
    assert.match(document.querySelector('.recibos-pago').textContent, /2 comprobantes/);
    cleanup();
    render(React.createElement(CobrosCheques, { client }));
    await waitFor(() => assert.ok(document.querySelector('.cobros-tipo-cheque')));
    const tipos = [...document.querySelectorAll('.cobros-tipo-cheque')].map((n) => n.textContent);
    assert.deepEqual(tipos, ['E-cheq N° 123', 'Cheque N° 0042']);
    const select = document.querySelector('select[aria-label="Cheques o e-cheqs"]');
    fireEvent.change(select, { target: { value: 'echeqs' } });
    await waitFor(() => assert.equal(document.querySelectorAll('.cobros-tipo-cheque').length, 1));
  } finally { cleanup(); }
});
