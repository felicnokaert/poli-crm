// 06/12 · Mail de estado de cuenta al CLIENTE: comprobantes, mail, mails permitidos, frenos y servidor (Gmail simulado).
import test from 'node:test';
import assert from 'node:assert/strict';
import { clientBalances } from '../src/client-balances.mjs';
import { MAIL_DEUDA_KEY, cleanDestinos, cuentasDePago, deudaItems, deudaMail, deudaWhatsapp, eligibleMails, envioToca, keysDeFicha, notaEnvio, splitMails, tipoLabel, totalesPorMoneda, withEnvio } from '../src/mail-deuda-cliente.mjs';
import { loadJsxModule } from './helpers/load-jsx.mjs';
import { mailDeudaClienteAdmin } from '../lib/mail-deuda-cliente.mjs';

const { defaultSelection } = await loadJsxModule('src/MailDeudaCliente.jsx');

const TODAY = '2026-12-06';
const comp = (over) => ({ company: 'POLIPLAST', id: '1', numero: '0006-00000001', cliente_id: '10', cliente: 'Cliente Uno SA', tipo: 'FCA', fecha: '2026-11-01', total: 1000, saldo: 1000, moneda: '12756', tc: 1500, synced_at: TODAY, asociado: '', vendedor: '25011', origen: '', ...over });
const ROWS = [
  comp({}),
  comp({ id: '2', numero: '0006-00000002', fecha: '2026-12-01', total: 300000, saldo: 150000.5, moneda: 'ARS' }),
  comp({ id: '3', numero: '0006-00000003', origen: 'MercadoLibre', saldo: 90, total: 90 }),
  comp({ id: '4', numero: '0006-00000004', fecha: '2025-10-01', saldo: 999, total: 999 }), // antes del corte
];
const client = () => clientBalances(ROWS, { today: TODAY }).clients.find((row) => row.key === 'POLIPLAST|10');

test('van solo los comprobantes adeudados desde el corte, sin Mercado Libre, con vencimiento a 30 días', () => {
  const items = deudaItems(client());
  assert.deepEqual(items.map((item) => item.numero), ['0006-00000001', '0006-00000002']);
  assert.equal(items[0].vence, '2026-12-01');
  assert.equal(items[1].currency, 'ARS');
  assert.deepEqual(totalesPorMoneda(items).map((row) => [row.currency, row.total]), [['ARS', 150000.5], ['USD', 1000]]);
  assert.equal(tipoLabel('FCA'), 'Factura A');
  assert.equal(tipoLabel('COT'), 'COT');
});

test('el mail tiene la tabla por comprobante y un total por moneda (nunca suma pesos y dólares)', () => {
  const items = deudaItems(client());
  const { subject, html, text } = deudaMail({ cliente: 'Cliente <Uno>', company: 'POLIPLAST', items, today: TODAY, comercial: { name: 'Brenda R' }, cuentas: [] });
  assert.match(subject, /^Estado de cuenta de Cliente <Uno> con Poliplast al 06\/12\/2026$/);
  assert.ok(!html.includes('<Uno>') && html.includes('&lt;Uno&gt;'));
  assert.match(html, /Factura A 0006-00000001/);
  assert.match(html, /Saldo total en pesos/);
  assert.match(html, /Saldo total en dólares/);
  assert.match(html, /\$ 150\.000,50/);
  assert.match(html, /U\$S 1\.000,00/);
  assert.match(html, /respondé este mail y te pasamos los datos/, 'sin cuentas cargadas no inventa CBU');
  assert.ok(!/CBU/.test(html));
  assert.match(text, /Brenda R · Grupo Poliplast/);
  const conCuenta = deudaMail({ cliente: 'X', company: 'POLIPLAST', items, today: TODAY, cuentas: cuentasDePago([{ banco: 'Galicia', moneda: 'ARS', cbu: '0070 0000', alias: 'POLI.PESOS', titular: 'Poliplast SRL' }, { banco: 'Sin datos', cbu: '', alias: '' }]) });
  assert.match(conCuenta.html, /CBU 00700000 · alias POLI\.PESOS/);
  assert.ok(!conCuenta.html.includes('Sin datos'));
  assert.match(deudaWhatsapp({ cliente: 'X', company: 'POLIPLAST', items, today: TODAY }), /Total en dólares: \*U\$S 1\.000,00\*/);
});

test('mails: de la ficha y de la memoria, sin borrados; solo se manda a los permitidos', () => {
  assert.deepEqual(splitMails('a@x.com; B@x.com, malo'), ['a@x.com', 'b@x.com']);
  const eligible = eligibleMails({ ficha: ['pagos@cli.com; compras@cli.com'], memory: [{ value: { mail: 'Pagos@cli.com' } }, { value: { mail: 'otro@cli.com' } }, { value: { mail: 'viejo@cli.com' }, removed_at: '2026-12-01' }] });
  assert.deepEqual(eligible.map((entry) => entry.mail), ['pagos@cli.com', 'compras@cli.com', 'otro@cli.com']);
  assert.deepEqual(eligible[0].sources, ['Ficha de Contabilium', 'Memoria del cliente']);
  assert.deepEqual(cleanDestinos(['PAGOS@cli.com', 'otro@cli.com'], eligible).to, ['pagos@cli.com', 'otro@cli.com']);
  assert.match(cleanDestinos(['intruso@mal.com'], eligible).error, /no es del cliente/);
  assert.match(cleanDestinos([], eligible).error, /al menos un mail/);
  // Felipe 6/12: con 3 mails van los 3 tildados por defecto (menos los de No contactar).
  assert.deepEqual([...defaultSelection({ eligible: [...eligible.map((e) => ({ ...e, blocked: false })), { mail: 'no@cli.com', blocked: true }] })], ['pagos@cli.com', 'compras@cli.com', 'otro@cli.com']);
});

test('una vez cada 7 días por cliente; la constancia se poda', () => {
  const now = new Date('2026-12-06T15:00:00Z');
  const detail = withEnvio({}, 'POLIPLAST|10', { at: '2026-12-02T12:00:00Z', by: 'brenda@grupopoliplast.com.ar', to: ['a@x.com'] }, now);
  const no = envioToca(detail, 'POLIPLAST|10', now);
  assert.equal(no.ok, false);
  assert.match(no.motivo, /desde el 09\/12\/2026/);
  assert.equal(envioToca(detail, 'POLIPLAST|10', new Date('2026-12-10T12:00:00Z')).ok, true);
  assert.equal(envioToca(detail, 'POLIPLAST|99', now).ok, true);
  const pruned = withEnvio({ sent: { 'POLIPLAST|1': [{ at: '2026-01-01T00:00:00Z' }] } }, 'POLIPLAST|10', { at: now.toISOString() }, now);
  assert.ok(!pruned.sent['POLIPLAST|1']);
  assert.deepEqual(keysDeFicha({ contabilium: { fichas: ['POLIPLAST:10', 'COMARG:7', 'malo'] } }), ['POLIPLAST|10', 'COMARG|7']);
  assert.match(notaEnvio({ at: now.toISOString(), byName: 'Brenda', to: ['a@x.com'], items: deudaItems(client()), company: 'POLIPLAST' }), /^06\/12\/2026: mail de estado de cuenta \(Poliplast\) a a@x\.com por Brenda: 2 comprobantes/);
});

// ── Servidor (base y Gmail simulados) ──────────────────────────────────────────────────────────────────────────
function fakeServer({ detail = {}, dnc = [], paused = false, mails = 'pagos@cli.com; compras@cli.com' } = {}) {
  const state = { detail, sent: [], gestiones: [] };
  const env = { SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'k', GOOGLE_CLIENT_ID: 'g', GOOGLE_CLIENT_SECRET: 's' };
  const json = (body, status = 200) => ({ ok: status < 400, status, json: async () => body, text: async () => JSON.stringify(body) });
  const http = async (url, init = {}) => {
    const u = decodeURIComponent(String(url));
    if (u.includes('/auth/v1/admin/users')) return json({ users: [{ email: 'brenda@grupopoliplast.com.ar', user_metadata: { full_name: 'Brenda' } }] });
    if (u.includes('oauth2.googleapis.com')) return json({ access_token: 'a' });
    if (u.includes('gmail.googleapis.com')) { state.sent.push(Buffer.from(JSON.parse(init.body).raw, 'base64url').toString('utf8')); return json({ id: 'm' }); }
    if (u.includes('/rest/v1/crm_system_status') && init.method === 'POST') { const [row] = JSON.parse(init.body); if (row.key === MAIL_DEUDA_KEY) state.detail = row.detail; return json(null, 201); }
    if (u.includes('/rest/v1/cobranza_gestiones') && init.method === 'POST') { state.gestiones.push(...JSON.parse(init.body)); return json(null, 201); }
    if (u.includes(`key=eq.${MAIL_DEUDA_KEY}`)) return json([{ detail: state.detail }]);
    if (u.includes('key=eq.automations-pause')) return json([{ detail: { paused } }]);
    if (u.includes('key=eq.contabilium-vendedores')) return json([{ detail: { names: { 25011: 'Brenda' }, emails: { 25011: 'brenda@grupopoliplast.com.ar' } } }]);
    if (u.includes('key=eq.vendedores-app')) return json([{ detail: { overrides: {} } }]);
    if (u.includes('app_user_roles')) return json([{ email: 'brenda@grupopoliplast.com.ar', role: 'comercial' }]);
    if (u.includes('workspace_states')) return json([{ dnc }]);
    if (u.includes('gmail_accounts')) return json([{ email: 'info@grupopoliplast.com.ar', refresh_token: 'r' }]);
    if (u.includes('contabilium_clientes')) return json([{ company: 'POLIPLAST', id: '10', cuit: '30111111118', email: mails }]);
    if (u.includes('contact_memory')) return json([{ value: { mail: 'tesoreria@cli.com' } }]);
    if (u.includes('cuentas_bancarias')) return json([{ banco: 'Galicia', moneda: 'ARS', cbu: '0070', alias: 'POLI', activa: true, unidad: { codigo: 'POLIPLAST' } }, { banco: 'Otro', cbu: '1', activa: true, unidad: { codigo: 'MASTIN' } }]);
    if (u.includes('contabilium_comprobantes')) return json(ROWS);
    return json([]);
  };
  return { state, env, http };
}
const as = (email) => ({ authenticate: async () => ({ id: 'u', email, user_metadata: { full_name: 'Brenda R' } }), isAdmin: (who) => who === 'felipe@grupopoliplast.com.ar', now: () => new Date('2026-12-06T15:00:00Z') });

test('vista previa: los 3 mails del cliente, datos de pago de su empresa y nada se manda', async () => {
  const { state, env, http } = fakeServer();
  const result = await mailDeudaClienteAdmin({ body: { op: 'preview', keys: ['POLIPLAST|10'] } }, env, http, as('brenda@grupopoliplast.com.ar'));
  assert.equal(result.status, 200);
  const [one] = result.body.clients;
  assert.deepEqual(one.eligible.map((entry) => entry.mail), ['pagos@cli.com', 'compras@cli.com', 'tesoreria@cli.com']);
  assert.equal(one.cuentas, 1);
  assert.match(one.mail.html, /alias POLI/);
  assert.ok(!one.mail.html.includes('Otro'));
  assert.equal(state.sent.length, 0);
});

test('mandar: desde info@ a los elegidos con copia al comercial; constancia y reclamo por mail', async () => {
  const { state, env, http } = fakeServer();
  const result = await mailDeudaClienteAdmin({ body: { op: 'send', key: 'POLIPLAST|10', to: ['pagos@cli.com', 'compras@cli.com', 'tesoreria@cli.com'] } }, env, http, as('brenda@grupopoliplast.com.ar'));
  assert.equal(result.status, 200, JSON.stringify(result.body));
  assert.equal(state.sent.length, 1);
  assert.match(state.sent[0], /From: .*<info@grupopoliplast\.com\.ar>/);
  assert.match(state.sent[0], /To: pagos@cli\.com,compras@cli\.com,tesoreria@cli\.com/);
  assert.match(state.sent[0], /Cc: brenda@grupopoliplast\.com\.ar/);
  assert.equal(state.detail.sent['POLIPLAST|10'][0].by, 'brenda@grupopoliplast.com.ar');
  assert.equal(state.gestiones[0].canal, 'mail');
  assert.match(result.body.nota, /mail de estado de cuenta/);
  // Otra vez el mismo día: frena por 7 días.
  const again = await mailDeudaClienteAdmin({ body: { op: 'send', key: 'POLIPLAST|10', to: ['pagos@cli.com'] } }, env, http, as('brenda@grupopoliplast.com.ar'));
  assert.equal(again.status, 409);
  assert.equal(state.sent.length, 1);
});

test('frenos: otro comercial, mail ajeno, No contactar, pausa y sin mail', async () => {
  const s1 = fakeServer();
  assert.equal((await mailDeudaClienteAdmin({ body: { op: 'send', key: 'POLIPLAST|10', to: ['pagos@cli.com'] } }, s1.env, s1.http, as('ezequiel@grupopoliplast.com.ar'))).status, 403);
  assert.equal((await mailDeudaClienteAdmin({ body: { op: 'send', key: 'POLIPLAST|10', to: ['yo@otro.com'] } }, s1.env, s1.http, as('felipe@grupopoliplast.com.ar'))).status, 400);
  assert.equal((await mailDeudaClienteAdmin({ body: { op: 'preview', key: 'POLIPLAST|10' } }, s1.env, s1.http, as('expedicion@grupopoliplast.com.ar'))).status, 403);
  const s2 = fakeServer({ dnc: [{ kind: 'nombre', value: 'cliente uno sa', reason: 'pidió no recibir' }] });
  const blocked = await mailDeudaClienteAdmin({ body: { op: 'send', key: 'POLIPLAST|10', to: ['pagos@cli.com'] } }, s2.env, s2.http, as('felipe@grupopoliplast.com.ar'));
  assert.equal(blocked.status, 409);
  assert.match(blocked.body.error, /No contactar/);
  const s3 = fakeServer({ paused: true });
  assert.match((await mailDeudaClienteAdmin({ body: { op: 'send', key: 'POLIPLAST|10', to: ['pagos@cli.com'] } }, s3.env, s3.http, as('felipe@grupopoliplast.com.ar'))).body.error, /pausa/);
  const s4 = fakeServer({ mails: '' });
  s4.http = ((base) => async (url, init) => (String(url).includes('contact_memory') ? { ok: true, status: 200, json: async () => [] } : base(url, init)))(s4.http);
  const none = await mailDeudaClienteAdmin({ body: { op: 'send', key: 'POLIPLAST|10', to: [] } }, s4.env, s4.http, as('felipe@grupopoliplast.com.ar'));
  assert.match(none.body.error, /WhatsApp/);
  for (const s of [s1, s2, s3, s4]) assert.equal(s.state.sent.length, 0);
});
