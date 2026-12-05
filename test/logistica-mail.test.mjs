import test from 'node:test';
import assert from 'node:assert/strict';
import { avisoHtml, mandarLogistica, mimeLogistica, pedidoMail } from '../lib/logistica-mail.mjs';
import { etiquetasHandler } from '../lib/etiquetas.mjs';
import { __setCalendarForTests, fixedCalendar } from '../lib/working-day.mjs';

// 5/12: estas pruebas son de días hábiles (los días no hábiles se prueban en test/working-day.test.mjs).
__setCalendarForTests(fixedCalendar());

const KEY = 'k'.repeat(30);
const env = { LABELS_API_KEY: KEY, SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 's', GOOGLE_CLIENT_ID: 'id', GOOGLE_CLIENT_SECRET: 'sec' };
const decode = (raw) => Buffer.from(raw.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
const reply = (status, body) => ({ ok: status < 400, status, json: async () => body, text: async () => JSON.stringify(body), headers: { get: () => '' } });
const res = () => { const r = { headers: {}, setHeader(k, v) { r.headers[k] = v; }, status(c) { r.code = c; return r; }, json(b) { r.body = b; return r; }, end() { return r; } }; return r; };

test('pedidoMail: por defecto a Diego, frena destinatarios no permitidos y adjuntos raros', () => {
  assert.equal(pedidoMail({ subject: 'Corte 8', html: '<p>x</p>' }, env).to, 'diegoraul@grupopoliplast.com.ar');
  assert.match(pedidoMail({ subject: 'a', html: 'b', to: 'otro@gmail.com' }, env).error, /no permitido/);
  assert.match(pedidoMail({ subject: '', html: 'b' }, env).error, /asunto/);
  assert.match(pedidoMail({ subject: 'a', html: 'b', adjunto: { b64: '<script>' } }, env).error, /adjunto/);
  assert.equal(pedidoMail({ subject: 'a', html: 'b', to: 'felipe@grupopoliplast.com.ar' }, { ...env, LOGISTICA_MAIL_PARA: 'diegoraul@grupopoliplast.com.ar, felipe@grupopoliplast.com.ar' }).to, 'felipe@grupopoliplast.com.ar');
});

test('avisoHtml: mismo aviso de cambios que armaba Apps Script, escapado', () => {
  const { subject, html } = avisoHtml({ items: [{ creado: '2026-12-04T13:05:00Z', modulo: 'Conteo', accion: 'Cargó', detalle: '<b>x</b>' }], total: 3 });
  assert.equal(subject, 'Poliplast · 1 cambio en la app (04/12 10:05)');
  assert.ok(html.includes('&lt;b&gt;x&lt;/b&gt;') && html.includes('Y 2 cambios más'));
  assert.match(pedidoMail({ op: 'aviso', items: [] }, env).error, /no trae/);
});

test('mimeLogistica: HTML + texto, remitente App Poliplast y Excel adjunto', () => {
  const raw = decode(mimeLogistica({ from: 'info@grupopoliplast.com.ar', to: 'diegoraul@grupopoliplast.com.ar', subject: 'Corte · 8 h', html: '<h2>Hola</h2><p>uno</p>', adjunto: { nombre: 'corte.xlsx', b64: 'UEsDBA==' } }));
  assert.match(raw, /^From: App Poliplast <info@grupopoliplast\.com\.ar>/);
  assert.match(raw, /Subject: =\?UTF-8\?B\?/);
  assert.match(raw, /multipart\/mixed/);
  assert.match(raw, /filename="corte\.xlsx"/);
  assert.match(raw, /text\/html/);
});

test('mandarLogistica: sin info@ conectada responde sinCasilla (la app de conteo sigue por Apps Script)', async () => {
  const store = { select: async () => [] };
  const out = await mandarLogistica({ subject: 'a', html: 'b' }, { store, environment: env, http: async () => reply(500, {}) });
  assert.equal(out.status, 503); assert.equal(out.body.sinCasilla, true);
});

test('mandarLogistica: con info@ conectada manda por Gmail desde info@', async () => {
  const store = { select: async (path) => (path.includes('info%40') ? [{ email: 'info@grupopoliplast.com.ar', refresh_token: 'r', paused: false }] : []) };
  const sent = [];
  const http = async (url, init) => {
    if (url.includes('oauth2')) return reply(200, { access_token: 'tok' });
    sent.push(JSON.parse(init.body)); return reply(200, { id: 'm1', threadId: 't1' });
  };
  const out = await mandarLogistica({ subject: 'Reporte 18 h', html: '<p>ok</p>' }, { store, environment: env, http });
  assert.equal(out.status, 200); assert.equal(out.body.from, 'info@grupopoliplast.com.ar');
  assert.match(decode(sent[0].raw), /To: diegoraul@grupopoliplast\.com\.ar/);
});

test('handler: /mail solo POST y con clave', async () => {
  let r = res(); await etiquetasHandler({ method: 'GET', headers: { 'x-api-key': KEY }, query: { etiquetas: 'mail' } }, r, env);
  assert.equal(r.code, 405);
  r = res(); await etiquetasHandler({ method: 'POST', headers: {}, query: { etiquetas: 'mail' }, body: {} }, r, env);
  assert.equal(r.code, 401);
  r = res(); await etiquetasHandler({ method: 'POST', headers: { 'x-api-key': KEY }, query: { etiquetas: 'mail' }, body: { subject: 'a' } }, r, env, async () => reply(200, []));
  assert.equal(r.code, 400);
  r = res(); await etiquetasHandler({ method: 'POST', headers: { 'x-api-key': KEY }, query: { etiquetas: 'health' } }, r, env);
  assert.equal(r.code, 405);
});
