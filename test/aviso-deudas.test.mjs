// 04/12 · Aviso quincenal a comerciales: a quién le toca cada deuda, el mail y las respuestas («¿por qué no pagó?»).
import test from 'node:test';
import assert from 'node:assert/strict';
import { clientBalances } from '../src/client-balances.mjs';
import { AVISO_KEY, answersList, avisoMail, avisoToca, buildAvisos, byCompany, cleanAvisoAnswer, previewSummary, withAvisoAnswer } from '../src/aviso-deudas.mjs';
import { avisoDeudasAdmin, avisoDeudasCron } from '../lib/aviso-deudas.mjs';

const TODAY = '2026-12-04';
const comp = (over) => ({ company: 'POLIPLAST', id: '1', numero: '0006-00000001', cliente_id: '10', cliente: 'Cliente Uno SA', tipo: 'FCA', fecha: '2026-11-01', total: 1000, saldo: 1000, moneda: '12756', tc: 1500, synced_at: '2026-12-04', asociado: '', vendedor: '25011', origen: '', ...over });
const ROWS = [
  comp({}),
  comp({ id: '2', numero: '0006-00000002', fecha: '2026-12-01', total: 300000, saldo: 300000, moneda: 'ARS', tc: 1500 }), // en pesos: USD 200
  comp({ id: '3', company: 'FOAMFACTORY', cliente_id: '20', cliente: 'Cliente Dos', vendedor: '34829', saldo: 500, total: 500 }),
  comp({ id: '4', company: 'POLIOCHO', numero: '0003-00000004', cliente_id: '30', cliente: 'Cliente Tres', vendedor: '18003', saldo: 700, total: 700 }), // Nicolás: va por la ficha
  comp({ id: '5', cliente_id: '40', cliente: 'Sin dueño', vendedor: '', saldo: 50, total: 50 }),
  comp({ id: '6', cliente_id: '50', cliente: 'De Mercado Libre', origen: 'MercadoLibre', saldo: 90, total: 90 }),
  comp({ id: '7', cliente_id: '60', cliente: 'Viejo', fecha: '2025-10-01', saldo: 999, total: 999 }), // antes del corte: compensado
];
const DIRECTORY = new Map([
  ['25011', { email: 'brenda@grupopoliplast.com.ar', name: 'Brenda', isSeller: true }],
  ['34829', { email: 'ezequiel@grupopoliplast.com.ar', name: 'Ezequiel', isSeller: true }],
  ['18003', { email: 'nicolas@grupopoliplast.com.ar', name: 'Nicolás', isSeller: true }], // aunque figure, no es comercial
  ['27102', { email: 'nahuel@grupopoliplast.com.ar', name: 'Nahuel', isSeller: false }],
]);
const ASSIGN = new Map([['cuit:30111111118', [{ vendedor: '34829' }]]]);
const CUITS = new Map([['POLIOCHO|30', '30-11111111-8']]);

const build = (extra = {}) => buildAvisos({ clients: clientBalances(ROWS, { today: TODAY }).clients, directory: DIRECTORY, assignments: ASSIGN, cuits: CUITS, ...extra });

test('cada comercial recibe TODOS sus clientes, sin mínimo; sin Mercado Libre ni lo anterior al corte', () => {
  const { sellers, unassigned } = build();
  const brenda = sellers.find((row) => row.email === 'brenda@grupopoliplast.com.ar');
  assert.equal(brenda.clients.length, 1);
  assert.equal(brenda.clients[0].items.length, 2);
  assert.equal(brenda.totals.usd, 1200); // 1000 + 300.000/1.500
  const eze = sellers.find((row) => row.email === 'ezequiel@grupopoliplast.com.ar');
  assert.deepEqual(eze.clients.map((row) => row.cliente).sort(), ['Cliente Dos', 'Cliente Tres']);
  assert.ok(eze.clients.find((row) => row.cliente === 'Cliente Tres').viaFicha, 'POLIOCHO 0003 va al vendedor de la ficha');
  assert.ok(!sellers.some((row) => row.email.startsWith('nicolas')), 'Nicolás (18003) no recibe');
  assert.deepEqual(unassigned.clients.map((row) => row.cliente), ['Sin dueño']);
  const all = sellers.flatMap((row) => row.clients.map((c) => c.cliente));
  assert.ok(!all.includes('De Mercado Libre') && !all.includes('Viejo'));
});

test('el mail va por empresa y comprobante, con días y link a la app, sin productos', () => {
  const brenda = build({ answers: { 'POLIPLAST|10': { reason: 'promesa', date: '2026-12-10', note: 'paga el jueves', at: '2026-12-02T10:00:00Z' } } }).sellers[0];
  const { subject, html } = avisoMail(brenda, { today: TODAY });
  assert.match(subject, /^Tus clientes con saldo pendiente al 04\/12\/2026: 1 cliente, USD 1\.200,00$/);
  assert.match(html, /Poliplast · 1 cliente/);
  assert.match(html, /FCA 0006-00000001/);
  assert.match(html, /33 días · vencida hace 3/);
  assert.match(html, /3 días · en plazo/);
  assert.match(html, /Ventas → Deudores/);
  assert.match(html, /app\.grupopoliplast\.com\.ar/);
  assert.match(html, /Tu último motivo: <b>Promesa de pago<\/b> \(10\/12\/2026\)/);
  assert.match(html, /no se manda a clientes/);
  assert.match(avisoMail(brenda, { today: TODAY, prueba: true }).subject, /^\[PRUEBA\] \(para Brenda\)/);
});

test('el nombre del cliente se escapa en el HTML', () => {
  const rows = [comp({ cliente: '<script>x</script> & Cía' })];
  const seller = buildAvisos({ clients: clientBalances(rows, { today: TODAY }).clients, directory: DIRECTORY }).sellers[0];
  const { html } = avisoMail(seller, { today: TODAY });
  assert.ok(!html.includes('<script>'));
  assert.match(html, /&lt;script&gt;x&lt;\/script&gt; &amp; Cía/);
});

test('byCompany y la vista previa suman por razón social', () => {
  const eze = build().sellers.find((row) => row.email.startsWith('ezequiel'));
  assert.deepEqual(byCompany(eze.clients).map((row) => row.label).sort(), ['Foam Factory', 'Poliocho']);
  const preview = previewSummary(build());
  assert.equal(preview.unassigned.clients, 1);
  assert.ok(preview.sellers.every((row) => row.companies.length));
});

test('respuestas: motivo obligatorio, fecha en la promesa y texto en «otro»', () => {
  const caller = { email: 'Brenda@grupopoliplast.com.ar', user_metadata: { full_name: 'Brenda R' } };
  assert.match(cleanAvisoAnswer({ key: 'POLIPLAST|10' }, caller).error, /por qué no pagó/);
  assert.match(cleanAvisoAnswer({ key: 'POLIPLAST|10', reason: 'promesa' }, caller).error, /fecha/);
  assert.match(cleanAvisoAnswer({ key: 'POLIPLAST|10', reason: 'otro', note: '' }, caller).error, /motivo/);
  assert.match(cleanAvisoAnswer({ key: 'x', reason: 'sin_fondos' }, caller).error, /Cliente/);
  const { answer } = cleanAvisoAnswer({ key: 'POLIPLAST|10', reason: 'sin_fondos', date: '2026-12-10', note: ' espera  cobrar ' }, caller, new Date('2026-12-04T12:00:00Z'));
  assert.deepEqual([answer.reason, answer.date, answer.note, answer.by, answer.byName], ['sin_fondos', '', 'espera cobrar', 'brenda@grupopoliplast.com.ar', 'Brenda R']);
  const detail = withAvisoAnswer({}, 'POLIPLAST|10', answer, new Date('2026-12-04T12:00:00Z'));
  const second = withAvisoAnswer(detail, 'POLIPLAST|10', { ...answer, reason: 'disputa', at: '2026-12-05T12:00:00Z' }, new Date('2026-12-05T12:00:00Z'));
  assert.equal(second.answers['POLIPLAST|10'].prev.reason, 'sin_fondos');
  assert.equal(answersList(second)[0].label, 'Disputa o reclamo');
  // lo de hace más de 180 días se poda
  const old = withAvisoAnswer({ answers: { 'POLIPLAST|99': { reason: 'otro', at: '2026-01-01T00:00:00Z' } } }, 'POLIPLAST|10', answer, new Date('2026-12-04T12:00:00Z'));
  assert.ok(!old.answers['POLIPLAST|99']);
});

test('solo sale solo si está prendido y una vez por día', () => {
  assert.equal(avisoToca({}, TODAY).toca, false);
  assert.equal(avisoToca({ enabled: true }, TODAY).toca, true);
  assert.equal(avisoToca({ enabled: true, lastAuto: { day: TODAY } }, TODAY).toca, false);
});

// ── Servidor (con la base y Gmail simulados) ─────────────────────────────────────────────────────────────────────
function fakeServer({ detail = {}, mailbox = true } = {}) {
  const state = { detail, sent: [], writes: 0 };
  const env = { SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'k', GOOGLE_CLIENT_ID: 'g', GOOGLE_CLIENT_SECRET: 's', CRON_SECRET: 'c' };
  const json = (body) => ({ ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) });
  const http = async (url, init = {}) => {
    const u = decodeURIComponent(String(url));
    if (u.includes('/auth/v1/admin/users')) return json({ users: [{ email: 'brenda@grupopoliplast.com.ar', user_metadata: { full_name: 'Brenda' } }, { email: 'ezequiel@grupopoliplast.com.ar', user_metadata: {} }] });
    if (u.includes('oauth2.googleapis.com')) return json({ access_token: 'a' });
    if (u.includes('gmail.googleapis.com')) { state.sent.push(Buffer.from(JSON.parse(init.body).raw, 'base64url').toString('utf8')); return json({ id: 'm' }); }
    if (u.includes('/rest/v1/crm_system_status') && init.method === 'POST') { const [row] = JSON.parse(init.body); if (row.key === AVISO_KEY) { state.detail = row.detail; state.writes += 1; } return { ok: true, status: 201, json: async () => null }; }
    if (u.includes(`key=eq.${AVISO_KEY}`)) return json([{ detail: state.detail }]);
    if (u.includes('key=eq.contabilium-vendedores')) return json([{ detail: { names: { 25011: 'Brenda', 34829: 'Ezequiel', 18003: 'Francisco' }, emails: { 25011: 'brenda@grupopoliplast.com.ar' } } }]);
    if (u.includes('key=eq.vendedores-app')) return json([{ detail: { overrides: {} } }]);
    if (u.includes('key=eq.automations-pause')) return json([]);
    if (u.includes('app_user_roles')) return json([{ email: 'brenda@grupopoliplast.com.ar', role: 'comercial' }]);
    if (u.includes('gmail_accounts')) return json(mailbox ? [{ email: 'info@grupopoliplast.com.ar', refresh_token: 'r' }] : []);
    if (u.includes('cliente_vendedores')) return json([{ cliente_key: 'cuit:30111111118', vendedor: '34829' }]);
    if (u.includes('contabilium_clientes')) return json([{ company: 'POLIOCHO', id: '30', cuit: '30111111118' }]);
    if (u.includes('contabilium_comprobantes') && u.includes('cliente_id=eq.')) return json([{ vendedor: '25011' }]);
    if (u.includes('contabilium_comprobantes')) return json(ROWS);
    return json([]);
  };
  return { state, env, http };
}
const as = (email) => ({ authenticate: async () => ({ id: 'u', email }), isAdmin: (who) => who === 'felipe@grupopoliplast.com.ar', scope: async () => ({ known: true, role: 'comercial', denied: new Set() }), now: () => new Date('2026-12-04T15:00:00Z') });

test('vista previa: no manda nada y arma un mail por comercial', async () => {
  const { state, env, http } = fakeServer();
  const result = await avisoDeudasAdmin({ body: { op: 'preview', seller: 'brenda@grupopoliplast.com.ar' } }, env, http, as('felipe@grupopoliplast.com.ar'));
  assert.equal(result.status, 200);
  assert.deepEqual(result.body.sellers.map((row) => row.email).sort(), ['brenda@grupopoliplast.com.ar', 'ezequiel@grupopoliplast.com.ar']);
  assert.equal(result.body.unassigned.clients, 1);
  assert.match(result.body.mail.subject, /Tus clientes con saldo pendiente/);
  assert.equal(state.sent.length, 0);
  assert.equal(state.writes, 0);
});

test('solo un administrador ve la vista previa, prueba o cambia el interruptor', async () => {
  const { env, http } = fakeServer();
  for (const op of ['preview', 'send', 'config']) {
    const result = await avisoDeudasAdmin({ body: { op } }, env, http, as('brenda@grupopoliplast.com.ar'));
    assert.equal(result.status, 403, op);
  }
});

test('prueba: todos los mails van al administrador con [PRUEBA]; el real pide confirmar', async () => {
  const { state, env, http } = fakeServer();
  const result = await avisoDeudasAdmin({ body: { op: 'send', prueba: true } }, env, http, as('felipe@grupopoliplast.com.ar'));
  assert.equal(result.status, 200);
  assert.ok(state.sent.length >= 1);
  for (const raw of state.sent) { assert.match(raw, /To: felipe@grupopoliplast\.com\.ar/); assert.match(raw, /From: .*<info@grupopoliplast\.com\.ar>/); }
  assert.ok(!state.detail.lists, 'la prueba no guarda listas de comerciales');
  const real = await avisoDeudasAdmin({ body: { op: 'send' } }, env, http, as('felipe@grupopoliplast.com.ar'));
  assert.equal(real.status, 400);
});

test('AVISO_DEUDAS_PRUEBA_A desvía también el envío real', async () => {
  const { state, env, http } = fakeServer();
  env.AVISO_DEUDAS_PRUEBA_A = 'prueba@grupopoliplast.com.ar';
  const result = await avisoDeudasAdmin({ body: { op: 'send', confirmar: 'ENVIAR' } }, env, http, as('felipe@grupopoliplast.com.ar'));
  assert.equal(result.status, 200);
  assert.ok(state.sent.every((raw) => /To: prueba@grupopoliplast\.com\.ar/.test(raw)));
  assert.equal(state.detail.runs[0].prueba, true);
});

test('sin info@ conectada no manda y lo dice', async () => {
  const { state, env, http } = fakeServer({ mailbox: false });
  const result = await avisoDeudasAdmin({ body: { op: 'send', prueba: true } }, env, http, as('felipe@grupopoliplast.com.ar'));
  assert.equal(result.status, 502);
  assert.equal(state.sent.length, 0);
});

test('cron: apagado no hace nada; prendido manda a cada comercial y guarda su lista', async () => {
  const off = fakeServer();
  const skipped = await avisoDeudasCron({ headers: { authorization: 'Bearer c' } }, off.env, off.http, new Date('2026-12-16T12:30:00Z'));
  assert.match(skipped.body.skipped, /apagado/);
  assert.equal(off.state.sent.length, 0);
  assert.equal((await avisoDeudasCron({ headers: {} }, off.env, off.http)).status, 401);
  const on = fakeServer({ detail: { enabled: true } });
  const result = await avisoDeudasCron({ headers: { authorization: 'Bearer c' } }, on.env, on.http, new Date('2026-12-16T12:30:00Z'));
  assert.equal(result.body.ok, true);
  assert.ok(on.state.sent.some((raw) => /To: brenda@grupopoliplast\.com\.ar/.test(raw)));
  assert.ok(on.state.detail.lists['brenda@grupopoliplast.com.ar'].clients.some((row) => row.key === 'POLIPLAST|10'));
  const again = await avisoDeudasCron({ headers: { authorization: 'Bearer c' } }, on.env, on.http, new Date('2026-12-16T14:00:00Z'));
  assert.match(again.body.skipped, /Ya salió hoy/);
});

test('el comercial responde solo por sus clientes y administración lo ve', async () => {
  const { state, env, http } = fakeServer({ detail: { lists: { 'brenda@grupopoliplast.com.ar': { clients: [{ key: 'POLIPLAST|10' }] } } } });
  const ok = await avisoDeudasAdmin({ body: { op: 'answer', key: 'POLIPLAST|10', reason: 'pago_sin_comprobante', cliente: 'Cliente Uno SA' } }, env, http, as('brenda@grupopoliplast.com.ar'));
  assert.equal(ok.status, 200);
  assert.equal(state.detail.answers['POLIPLAST|10'].reason, 'pago_sin_comprobante');
  const otro = await avisoDeudasAdmin({ body: { op: 'answer', key: 'POLIPLAST|10', reason: 'sin_fondos' } }, env, http, as('juan@grupopoliplast.com.ar'));
  assert.equal(otro.status, 403);
  const mine = await avisoDeudasAdmin({ body: { op: 'mine', keys: ['POLIPLAST|10'] } }, env, http, { ...as('brenda@grupopoliplast.com.ar'), scope: async () => ({ known: true, role: 'comercial', denied: new Set() }) });
  assert.equal(mine.body.answers['POLIPLAST|10'].reason, 'pago_sin_comprobante');
  const list = await avisoDeudasAdmin({ body: { op: 'answers' } }, env, http, as('felipe@grupopoliplast.com.ar'));
  assert.equal(list.body.answers[0].label, 'Pagó y falta el comprobante');
  const denied = await avisoDeudasAdmin({ body: { op: 'answers' } }, env, http, as('brenda@grupopoliplast.com.ar'));
  assert.equal(denied.status, 403);
});
