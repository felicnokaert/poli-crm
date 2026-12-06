// Poli en vivo (6/12): intención → lector → texto con números, y permisos por perfil.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canReadLive, chequesText, cobrosText, deudoresText, entregasText, etiquetasText, liveTopicsFor, loadLiveParts,
  preguntasText, presupuestosText, ventasText, weekEnd, withTimeout,
} from '../src/assistant-live.mjs';
import { etiquetasPorCorte, liveReaders } from '../src/assistant-live-data.js';
import { scopedContext } from '../lib/assistant-scope.mjs';
import * as cortesLib from '../src/logistica/tableroCortes.mjs';

const all = () => true;
const ADMIN = { role: 'admin', allows: all };
const GERENCIA = { role: 'gerencia', allows: all };
const COMERCIAL = { role: 'comercial', allows: (m) => ['sales', 'quoter', 'clients', 'mercadolibre', 'entregas', 'tasks'].includes(m) };
const EXPEDICION = { role: 'expedicion', allows: (m) => ['entregas', 'etiquetas', 'conteo'].includes(m) };
const ADMINISTRATIVO = { role: 'administrativo', allows: (m) => ['recibos', 'facturacion', 'entregas', 'clients'].includes(m) };

// Lectores de mentira que anotan quién fue llamado y con qué.
function fakeReaders() {
  const calls = [];
  const make = (name, text, module = name) => async (opts) => { calls.push({ name, opts }); return { module, text }; };
  return {
    calls,
    readers: {
      cheques: make('cheques', chequesText([{ importe: 150000, fecha_pago: '2026-12-07', moneda: 'ARS', es_electronico: true, librador_nombre: 'ACME' }, { importe: 1200, fecha_pago: '2026-12-09', moneda: 'USD' }], '2026-12-07'), ['recibos', 'gerencia.administracion']),
      cobros: make('cobros', cobrosText({ count: 7, oldest: [{ created_at: '2026-12-01T10:00:00Z', importe: 50000, moneda: 'ARS', cliente_texto: 'Pérez' }] }, '2026-12-07'), 'recibos'),
      etiquetas: make('etiquetas', etiquetasText({ total: 12, cortes: [{ hora: 8, envios: 5, unidades: 9 }, { hora: 10, envios: 4, unidades: 4 }], atrasadas: 3 }), 'etiquetas'),
      entregas: make('entregas', entregasText({ pendientes: 6, porEstado: { impreso: 4, cargado: 2 }, trabados: [{ codigo: 12, cliente: 'Thorne', tipo: 'impreso', dias: 5 }] }), 'entregas'),
      preguntas: make('preguntas', preguntasText([{ seller_id: 1, asked_at: '2026-12-06T10:00:00Z' }, { seller_id: 2, asked_at: '2026-12-07T09:00:00Z' }], { 1: 'POLIPLAST', 2: 'FOAMHOME' }, Date.parse('2026-12-07T12:00:00Z')), 'mercadolibre'),
      presupuestos: async (opts) => { calls.push({ name: 'presupuestos', opts }); return { module: opts.team ? ['gerencia.ventas', 'radar.directa'] : 'sales', text: presupuestosText([{ quote_number: 3, client_name: 'X', status: 'enviada', created_at: '2026-11-20T00:00:00Z', owner_id: 'u1' }], { today: '2026-12-07', team: opts.team ? { u1: 'Juan' } : null }) }; },
      deudores: async (opts) => { calls.push({ name: 'deudores', opts }); return { module: opts.team ? ['facturacion', 'gerencia.ventas', 'radar.directa'] : 'sales', text: deudoresText([{ cliente: 'MAS TIN', debe: { ARS: 1000, USD: 500 }, days: 40 }], { mine: !opts.team }) }; },
      ventas: async (opts) => {
        calls.push({ name: 'ventas', opts });
        const parts = [{ module: 'sales', text: ventasText({ mine: { usd: 1234.5, clientes: 3 } }) }];
        if (opts.team) parts.push({ module: ['gerencia.ventas', 'radar.directa'], text: ventasText({ ranking: [{ name: 'Ana', usd: 9000 }, { name: 'Juan', usd: 5000 }] }) });
        return parts;
      },
    },
  };
}

const CASES = [
  ['¿Qué cheques vencen esta semana?', 'cheques', /HOY \(07\/12\): 1 · \$ 150\.000/],
  ['cobros por revisar', 'cobros', /por revisar \(sin confirmar\): 7/],
  ['¿cuántas etiquetas faltan para el corte de las 10?', 'etiquetas', /Corte de las 10:00: 4 etiquetas/],
  ['¿Qué sale hoy? ¿hay pedidos trabados?', 'entregas', /pendientes de salir: 6.*\n.*Trabados: 1/],
  ['preguntas sin responder de mercado libre', 'preguntas-ml', /sin responder: 2[\s\S]*POLIPLAST 1/],
  ['¿cuántos presupuestos abiertos tengo?', 'presupuestos', /abiertos del equipo: 1[\s\S]*Juan 1/],
  ['¿quiénes nos deben más?', 'deudores', /MAS TIN \$ 1\.000 y US\$ 500,00/],
  ['¿quién vende más este mes?', 'ventas', /US\$ 1\.234,50/],
];

for (const [question, topic, expected] of CASES) {
  test(`en vivo · ${topic}: detecta, lee y arma el texto con números`, async () => {
    assert.ok(liveTopicsFor(question).includes(topic), `${question} → ${liveTopicsFor(question)}`);
    const { readers, calls } = fakeReaders();
    const out = await loadLiveParts(question, { readers, access: ADMIN });
    const key = topic === 'preguntas-ml' ? 'preguntas' : topic;
    assert.ok(calls.some((call) => call.name === key), `no llamó a ${key}`);
    assert.ok(out.read.includes(topic));
    assert.match(out.parts.map((part) => part.text).join('\n'), expected);
    assert.ok(out.parts.every((part) => /^EN VIVO/.test(part.text)));
  });
}

test('pregunta de producto no dispara lecturas en vivo', () => {
  assert.deepEqual(liveTopicsFor('¿cuánto rinde el poxiplast por m2?'), []);
});

test('comercial: no lee cheques ni cobros; presupuestos, deudores y ventas solo lo suyo', async () => {
  assert.equal(canReadLive('cheques', COMERCIAL), false);
  assert.equal(canReadLive('cobros', COMERCIAL), false);
  const { readers, calls } = fakeReaders();
  const out = await loadLiveParts('¿qué cheques tenemos? ¿quién vende más? ¿quiénes nos deben? presupuestos abiertos', { readers, access: COMERCIAL });
  assert.ok(!calls.some((call) => call.name === 'cheques'));
  assert.ok(out.skipped.includes('cheques'));
  for (const name of ['ventas', 'deudores', 'presupuestos']) assert.equal(calls.find((call) => call.name === name)?.opts.team, false, name);
  const text = out.parts.map((part) => part.text).join('\n');
  assert.doesNotMatch(text, /Quién vende más|ranking de deudores|del equipo/);
});

test('gerencia: ranking de todo el equipo', async () => {
  const { readers, calls } = fakeReaders();
  const out = await loadLiveParts('¿quién vende más este mes?', { readers, access: GERENCIA });
  assert.equal(calls.find((call) => call.name === 'ventas').opts.team, true);
  assert.match(out.parts.map((part) => part.text).join('\n'), /1\) Ana US\$ 9\.000,00/);
});

test('expedición: nunca plata (cheques, cobros, deudores, ventas, presupuestos), sí etiquetas y pedidos', async () => {
  for (const topic of ['cheques', 'cobros', 'deudores', 'ventas', 'presupuestos']) assert.equal(canReadLive(topic, { ...EXPEDICION, allows: all }), false, topic);
  const { readers, calls } = fakeReaders();
  const out = await loadLiveParts('cheques, cobros por revisar, quién nos debe, etiquetas pendientes y qué sale hoy', { readers, access: EXPEDICION });
  assert.deepEqual(calls.map((call) => call.name).sort(), ['entregas', 'etiquetas']);
  assert.doesNotMatch(out.parts.map((part) => part.text).join('\n'), /\$|US\$/);
});

test('administrativo: cheques y cobros sí; deudores como ranking de Facturación', async () => {
  assert.equal(canReadLive('cheques', ADMINISTRATIVO), true);
  assert.equal(canReadLive('cobros', ADMINISTRATIVO), true);
  assert.equal(canReadLive('deudores', ADMINISTRATIVO), true);
  assert.equal(canReadLive('ventas', ADMINISTRATIVO), false);
});

test('servidor: a un comercial le saca el ranking del equipo y los cheques aunque el navegador los mande', () => {
  const scope = { admin: false, role: 'comercial', denied: new Set(), granted: new Set(), roleChanges: {}, known: true };
  const body = { contextParts: [
    { module: ['recibos', 'gerencia.administracion'], text: 'EN VIVO cheques' },
    { module: ['gerencia.ventas', 'radar.directa'], text: 'EN VIVO ranking' },
    { module: 'sales', text: 'EN VIVO mis ventas' },
  ] };
  const ctx = scopedContext(body, scope);
  assert.match(ctx, /mis ventas/);
  assert.doesNotMatch(ctx, /cheques|ranking/);
  const exp = scopedContext(body, { ...scope, role: 'expedicion' });
  assert.equal(exp, '');
  const ger = scopedContext(body, { ...scope, role: 'gerencia' });
  assert.match(ger, /ranking/);
  assert.match(ger, /cheques/);
});

test('si una lectura falla o tarda, no agrega nada (queda la derivación)', async () => {
  const out = await loadLiveParts('cobros por revisar y preguntas sin responder', {
    access: ADMIN, timeoutMs: 30,
    readers: { cobros: () => new Promise(() => {}), preguntas: async () => { throw new Error('red'); } },
  });
  assert.deepEqual(out.parts, []);
  assert.deepEqual(out.failed.sort(), ['cobros', 'preguntas-ml']);
  assert.equal(await withTimeout(new Promise((r) => setTimeout(() => r(1), 50)), 10), null);
});

test('cheques: por fecha de cobro, pesos y dólares por separado, vencidos aparte', () => {
  const text = chequesText([
    { importe: 100, fecha_pago: '2026-12-05', moneda: 'ARS' },
    { importe: 200, fecha_pago: '2026-12-07', moneda: 'ARS' },
    { importe: 300, fecha_pago: '2026-12-07', moneda: 'USD' },
    { importe: 400, fecha_pago: '2026-12-10', moneda: 'ARS' },
  ], '2026-12-07');
  assert.match(text, /HOY \(07\/12\): 2 · \$ 200 y US\$ 300,00/);
  assert.match(text, /esta semana \(hasta el domingo 13\/12\): 1 · \$ 400/);
  assert.match(text, /siguen en cartera.*: 1 · \$ 100/);
  assert.equal(weekEnd('2026-12-13'), '2026-12-13');
});

// Supabase de mentira: cada from() devuelve un constructor que anota los filtros y resuelve con lo que se le dio.
function fakeSupabase(tables = {}, rpcs = {}) {
  const log = [];
  const builder = (name) => {
    const entry = { table: name, filters: [] };
    log.push(entry);
    const result = () => (typeof tables[name] === 'function' ? tables[name](entry) : { data: tables[name] || [], error: null, count: (tables[name] || []).length });
    const chain = new Proxy({}, {
      get(_, prop) {
        if (prop === 'then') return (resolve, reject) => Promise.resolve(result()).then(resolve, reject);
        return (...args) => { entry.filters.push([prop, ...args]); return chain; };
      },
    });
    return chain;
  };
  return { log, from: builder, schema: () => ({ from: builder }), rpc: (name) => Promise.resolve({ data: rpcs[name] || [], error: null }) };
}

test('lectores reales: cheques en cartera hasta el domingo, moneda del pago', async () => {
  const sb = fakeSupabase({ cheques: [{ importe: 5000, fecha_pago: '2099-01-01', pago: { moneda: 'USD' } }] });
  const part = await liveReaders(sb, {}).cheques();
  const q = sb.log[0];
  assert.ok(q.filters.some(([op, col, val]) => op === 'eq' && col === 'estado' && val === 'en_cartera'));
  assert.ok(q.filters.some(([op, col]) => op === 'lte' && col === 'fecha_pago'));
  assert.ok(q.filters.some(([op, , n]) => op === 'limit' || n));
  assert.deepEqual(part.module, ['recibos', 'gerencia.administracion']);
});

test('lectores reales: cobros pendientes con cantidad exacta y 3 más viejos', async () => {
  const sb = fakeSupabase({ pagos: () => ({ data: [{ created_at: '2026-12-01T00:00:00Z', importe: 10, moneda: 'USD', cliente_texto: 'A' }], error: null, count: 42 }) });
  const part = await liveReaders(sb, {}).cobros();
  assert.match(part.text, /sin confirmar\): 42/);
  assert.ok(sb.log[0].filters.some(([op, n]) => op === 'limit' && n === 3));
});

test('lectores reales: presupuestos de un comercial filtrados por su usuario', async () => {
  const sb = fakeSupabase({ sales_quotes: [{ quote_number: 1, client_name: 'X', status: 'borrador', created_at: '2026-12-01T00:00:00Z', owner_id: 'yo' }] });
  const part = await liveReaders(sb, { userId: 'yo' }).presupuestos({ team: false });
  assert.ok(sb.log[0].filters.some(([op, col, val]) => op === 'eq' && col === 'owner_id' && val === 'yo'));
  assert.equal(part.module, 'sales');
  assert.match(part.text, /abiertos tuyos: 1/);
});

test('lectores reales: preguntas por cuenta con apodo', async () => {
  const sb = fakeSupabase({ ml_questions_pending: [{ seller_id: 7, asked_at: '2026-12-01T00:00:00Z' }] }, { ml_account_names: [{ seller_id: 7, nickname: 'PURMAC' }] });
  const part = await liveReaders(sb, {}).preguntas();
  assert.match(part.text, /PURMAC 1/);
});

test('lectores reales: etiquetas descuenta lo escaneado y reparte por corte', async () => {
  const now = new Date();
  const recent = new Date(now.getTime() - 60000).toISOString();
  const conteo = fakeSupabase({ etq_config: [{ key: 'cortes', value: [8, 10, 12] }], etq_escaneos: [{ envio: '2' }] });
  const part = await liveReaders(null, {}, {
    conteoDb: () => conteo,
    etiquetasCrm: async () => ({ ok: true, shipments: [{ id: 1, date_created: recent, lines: [{ qty: 2 }], account: 'POLIPLAST' }, { id: 2, date_created: recent }, { id: 3, full: true }] }),
  }).etiquetas();
  assert.match(part.text, /faltan preparar \(sin Full ni canceladas\): 1/);
  assert.match(part.text, /POLIPLAST 1/);
});

test('etiquetasPorCorte: llegó antes de un corte que ya pasó → atrasada', () => {
  // miércoles 9/12/2026 11:00 ART; llegó 07:30 → corte de las 8, ya pasó.
  const now = new Date('2026-12-09T14:00:00Z');
  const out = etiquetasPorCorte([{ id: 1, date_created: '2026-12-09T10:30:00Z' }, { id: 2, date_created: '2026-12-09T13:50:00Z', lines: [{ qty: 3 }] }], { cortes: [8, 10, 12] }, cortesLib, now);
  assert.equal(out.atrasadas, 1);
  assert.equal(out.cortes.find((c) => c.hora === 12).envios, 1);
  assert.equal(out.cortes.find((c) => c.hora === 12).unidades, 3);
});
