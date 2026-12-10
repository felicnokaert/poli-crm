import test from 'node:test';
import assert from 'node:assert/strict';
import { MAIL_ALERTS, alertsView, cleanStored, resolveRecipients, splitMails, validateConfig } from '../src/mail-alerts.mjs';
import { mailAlertsOp, recipientsFor } from '../lib/mail-alerts.mjs';
import { automationPauseAdmin } from '../lib/automation-pause.mjs';
import { mandarReporte, reporteSiToca } from '../lib/fichero.mjs';
import { notifyPedido } from '../lib/shopify-orders.mjs';
import { mandarLogistica } from '../lib/logistica-mail.mjs';
import { __setCalendarForTests, fixedCalendar } from '../lib/working-day.mjs';

// 5/12: estas pruebas son de días hábiles (los días no hábiles se prueban en test/working-day.test.mjs).
__setCalendarForTests(fixedCalendar());

const memoryStore = (status = {}, extra = () => []) => ({
  status,
  select: async (q) => {
    if (q.startsWith('crm_system_status')) { const key = decodeURIComponent(q.match(/key=eq\.([^&]+)/)[1]); return status[key] ? [status[key]] : []; }
    if (q.startsWith('gmail_accounts')) return q.includes('info%40') ? [{ email: 'info@grupopoliplast.com.ar', refresh_token: 'rt' }] : [];
    return extra(q);
  },
  upsert: async (_t, rows) => { for (const row of rows) status[row.key] = row; },
  update: async () => null,
});

const gmail = () => {
  const sent = [];
  const http = async (url, opts = {}) => {
    if (String(url).includes('oauth2')) return new Response(JSON.stringify({ access_token: 'a' }), { status: 200 });
    sent.push(Buffer.from(JSON.parse(opts.body).raw, 'base64url').toString('utf8'));
    return new Response(JSON.stringify({ id: '1' }), { status: 200 });
  };
  return { http, sent };
};
const ENV = { GOOGLE_CLIENT_ID: 'c', GOOGLE_CLIENT_SECRET: 's' };

test('cada aviso tiene id, nombre y destinatarios de siempre', () => {
  const ids = MAIL_ALERTS.map((alert) => alert.id);
  assert.deepEqual(ids, ['fichero', 'logistica', 'devoluciones', 'shopify-pedidos', 'cierre-mostrador', 'tenencias-semanal', 'mesa-ceo', 'deudas-copia']);
  assert.equal(new Set(ids).size, ids.length);
  for (const alert of MAIL_ALERTS) assert.ok(alert.name && alert.description && Array.isArray(alert.para));
});

test('sin config manda lo de siempre (o lo que traía el envío); con config manda la config', () => {
  assert.deepEqual(resolveRecipients('shopify-pedidos', {}), { activo: true, para: ['brenda@grupopoliplast.com.ar', 'info@grupopoliplast.com.ar'], configurado: false });
  assert.deepEqual(resolveRecipients('devoluciones', {}, { fallback: 'a@grupopoliplast.com.ar, b@grupopoliplast.com.ar' }).para, ['a@grupopoliplast.com.ar', 'b@grupopoliplast.com.ar']);
  assert.equal(resolveRecipients('fichero', {}, { fallback: 'x@grupopoliplast.com.ar', fallbackActivo: false }).activo, false);
  assert.equal(resolveRecipients('fichero', {}, { fallback: '', fallbackActivo: true }).activo, false, 'mailPara vacío = no sale, como antes');
  assert.equal(resolveRecipients('deudas-copia', {}).activo, false);
  const stored = { fichero: { activo: true, para: ['juan@grupopoliplast.com.ar', 'david@grupopoliplast.com.ar'] } };
  assert.deepEqual(resolveRecipients('fichero', stored, { fallback: 'diegoraul@grupopoliplast.com.ar', fallbackActivo: true }), { activo: true, para: ['juan@grupopoliplast.com.ar', 'david@grupopoliplast.com.ar'], configurado: true });
  assert.equal(resolveRecipients('fichero', { fichero: { activo: false, para: ['juan@grupopoliplast.com.ar'] } }, { fallbackActivo: true }).activo, false);
});

test('validación: solo mails de la empresa, sin repetidos, prendido necesita a alguien', () => {
  assert.deepEqual(validateConfig({ fichero: { activo: true, para: ['Felipe@grupopoliplast.com.ar', 'felipe@grupopoliplast.com.ar', 'diegoraul@grupopoliplast.com.ar'] } }).config.fichero, { activo: true, para: ['felipe@grupopoliplast.com.ar', 'diegoraul@grupopoliplast.com.ar'] });
  assert.match(validateConfig({ fichero: { activo: true, para: ['alguien@gmail.com'] } }).error, /grupopoliplast/);
  assert.match(validateConfig({ fichero: { activo: true, para: ['no es un mail'] } }).error, /no válido/);
  assert.match(validateConfig({ fichero: { activo: true, para: [] } }).error, /sin nadie/);
  assert.match(validateConfig({ inventado: { activo: false, para: [] } }).error, /desconocido/);
  assert.deepEqual(validateConfig({ 'deudas-copia': { activo: false, para: [] } }).config['deudas-copia'], { activo: false, para: [] });
  const many = Array.from({ length: 11 }, (_, i) => `p${i}@grupopoliplast.com.ar`);
  assert.match(validateConfig({ fichero: { activo: true, para: many } }).error, /como mucho/);
  assert.deepEqual(splitMails('a@x.com; B@x.com a@x.com, mal'), ['a@x.com', 'b@x.com']);
  assert.deepEqual(cleanStored({ fichero: { activo: true, para: 'no es lista' }, otro: { para: [] } }), {});
});

test('guardar: solo administradores; se guarda en mail-alerts con quién y cuándo; «volver a lo de siempre» borra', async () => {
  const store = memoryStore();
  const deps = { authenticate: async (req) => req.user, isAdmin: (email) => email === 'felipe@grupopoliplast.com.ar' };
  const env = { SUPABASE_URL: 'x', SUPABASE_SERVICE_ROLE_KEY: 'y' };
  const noAdmin = await automationPauseAdmin({ user: { id: '2', email: 'brenda@grupopoliplast.com.ar' }, body: { op: 'mail-alerts-save', config: { fichero: { activo: true, para: ['brenda@grupopoliplast.com.ar'] } } } }, env, fetch, deps);
  assert.equal(noAdmin.status, 403);
  const caller = { email: 'felipe@grupopoliplast.com.ar' };
  const saved = await mailAlertsOp({ body: { op: 'mail-alerts-save', config: { fichero: { activo: true, para: ['diegoraul@grupopoliplast.com.ar', 'felipe@grupopoliplast.com.ar'] } } } }, caller, store, {}, new Date('2026-12-05T12:00:00Z'));
  assert.equal(saved.status, 200);
  assert.deepEqual(store.status['mail-alerts'].detail.fichero, { activo: true, para: ['diegoraul@grupopoliplast.com.ar', 'felipe@grupopoliplast.com.ar'], por: 'felipe@grupopoliplast.com.ar', at: '2026-12-05T12:00:00.000Z' });
  const fichero = saved.body.alerts.find((alert) => alert.id === 'fichero');
  assert.equal(fichero.configurado, true);
  assert.equal((await recipientsFor('fichero', store)).to, 'diegoraul@grupopoliplast.com.ar,felipe@grupopoliplast.com.ar');
  const bad = await mailAlertsOp({ body: { op: 'mail-alerts-save', config: { fichero: { activo: true, para: ['x@gmail.com'] } } } }, caller, store);
  assert.equal(bad.status, 400);
  const reset = await mailAlertsOp({ body: { op: 'mail-alerts-save', config: {}, reset: ['fichero'] } }, caller, store);
  assert.equal(reset.body.alerts.find((alert) => alert.id === 'fichero').configurado, false);
  assert.equal(store.status['mail-alerts'].detail.fichero, undefined);
  const view = alertsView({}, { logistica: { fallback: 'juan@grupopoliplast.com.ar' } });
  assert.deepEqual(view.find((alert) => alert.id === 'logistica').porDefecto, ['juan@grupopoliplast.com.ar']);
});

test('Fichero: con mail-alerts manda a esos (aunque mailPara diga otro); sin config sigue con mailPara', async () => {
  const { http, sent } = gmail();
  const status = { 'fichero-reglas': { detail: { mailActivo: true, mailPara: 'diegoraul@grupopoliplast.com.ar', mailHora: '16:30' } }, 'mail-alerts': { detail: { fichero: { activo: true, para: ['juan@grupopoliplast.com.ar', 'david@grupopoliplast.com.ar'] } } } };
  const store = memoryStore(status);
  const r = await reporteSiToca(ENV, http, store, Date.parse('2026-12-04T19:31:00Z'));
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.para, 'juan@grupopoliplast.com.ar,david@grupopoliplast.com.ar');
  assert.match(sent[0], /To: juan@grupopoliplast\.com\.ar,david@grupopoliplast\.com\.ar/);
  // Apagado en «Avisos por mail» = no sale aunque las reglas digan mailActivo.
  status['mail-alerts'].detail.fichero.activo = false;
  delete status['fichero-mail'];
  assert.equal((await reporteSiToca(ENV, http, store, Date.parse('2026-12-05T19:31:00Z'))).skipped, 'apagado');
  // Sin config: mailPara.
  delete status['mail-alerts'];
  const again = await mandarReporte(ENV, http, store, { now: Date.parse('2026-12-05T19:31:00Z') });
  assert.equal(again.para, 'diegoraul@grupopoliplast.com.ar');
});

test('Shopify: apagado no manda; con config va a los elegidos', async () => {
  const { http, sent } = gmail();
  const pedido = { id: 'gid://shopify/Order/1', name: '#1', total: 100, items: [], cliente: {}, created_at: new Date().toISOString() };
  const store = memoryStore({ 'mail-alerts': { detail: { 'shopify-pedidos': { activo: false, para: ['brenda@grupopoliplast.com.ar'] } } } });
  assert.deepEqual(await notifyPedido(pedido, store, ENV, http), { sent: false, reason: 'aviso apagado' });
  store.status['mail-alerts'].detail['shopify-pedidos'] = { activo: true, para: ['yuliani@grupopoliplast.com.ar'] };
  const r = await notifyPedido(pedido, store, ENV, http);
  assert.equal(r.sent, true);
  assert.match(sent[0], /To: yuliani@grupopoliplast\.com\.ar\r\n/);
});

test('Logística: con config solo se permite mandar a los elegidos y sin «to» va a todos', async () => {
  const { http, sent } = gmail();
  const store = memoryStore({ 'mail-alerts': { detail: { logistica: { activo: true, para: ['diegoraul@grupopoliplast.com.ar', 'juan@grupopoliplast.com.ar'] } } } });
  const ok = await mandarLogistica({ subject: 'Corte', html: '<p>hola</p>' }, { store, environment: ENV, http });
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.match(sent[0], /To: diegoraul@grupopoliplast\.com\.ar, juan@grupopoliplast\.com\.ar/);
  const no = await mandarLogistica({ subject: 'Corte', html: '<p>hola</p>', to: 'felipe@grupopoliplast.com.ar' }, { store, environment: ENV, http });
  assert.equal(no.status, 400);
  store.status['mail-alerts'].detail.logistica.activo = false;
  const off = await mandarLogistica({ subject: 'Corte', html: '<p>hola</p>' }, { store, environment: ENV, http });
  assert.equal(off.body.skipped, 'aviso apagado en Avisos por mail');
  assert.equal(sent.length, 1);
});

test('la tarjeta de un aviso muestra interruptor, chips con nombre y para sumar del equipo', async () => {
  const { createElement } = await import('react');
  const { renderToStaticMarkup } = await import('react-dom/server');
  const { loadJsxModule } = await import('./helpers/load-jsx.mjs');
  const { AlertRow, MailAlerts } = await loadJsxModule('src/MailAlerts.jsx');
  const alert = alertsView({ fichero: { activo: true, para: ['diegoraul@grupopoliplast.com.ar'], por: 'felipe@grupopoliplast.com.ar', at: '2026-12-05T12:00:00Z' } }).find((item) => item.id === 'fichero');
  const team = [{ email: 'diegoraul@grupopoliplast.com.ar', name: 'Diego' }, { email: 'juan@grupopoliplast.com.ar', name: 'Juan' }];
  const html = renderToStaticMarkup(createElement(AlertRow, { alert, team, busy: false, onSave() {}, onReset() {} }));
  for (const text of ['Reporte semanal del Fichero', 'Prendido', 'Diego · diegoraul@', 'Juan (juan@grupopoliplast.com.ar)', 'Volver a lo de siempre', 'Cambiado por felipe']) assert.ok(html.includes(text), text);
  assert.ok(!html.includes('Diego (diegoraul@'), 'quien ya está no se ofrece de nuevo');
  assert.match(renderToStaticMarkup(createElement(MailAlerts, { supabase: null })), /Avisos por mail/);
});
