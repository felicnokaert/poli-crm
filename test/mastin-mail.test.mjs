import test from 'node:test';
import assert from 'node:assert/strict';
import { configMails, limpiarMails, mailMastin, mastinMailOp, pedidoEnvio } from '../lib/mastin-mail.mjs';

const PDF = Buffer.from('%PDF-1.4 prueba').toString('base64');
const env = { GOOGLE_CLIENT_ID: 'x', GOOGLE_CLIENT_SECRET: 'y', GMAIL_ENABLED: '1' };

function fakeStore({ config = {}, remitos = [], lps = [] } = {}) {
  const writes = [];
  return {
    writes,
    async select(q) {
      if (q.includes('key=eq.mastin-mails')) return [{ detail: config }];
      if (q.includes('key=eq.mastin-docs')) return [{ detail: { lps } }];
      if (q.startsWith('mastin_remitos')) return remitos;
      if (q.startsWith('gmail_accounts')) return [{ email: 'info@grupopoliplast.com.ar', refresh_token: 'r', paused: false }];
      return [];
    },
    async upsert(table, rows) { writes.push({ table, rows }); },
  };
}
const fakeHttp = (sent) => async (url, opts) => {
  if (url.includes('oauth2')) return { ok: true, json: async () => ({ access_token: 't' }) };
  sent.push(JSON.parse(opts.body).raw);
  return { ok: true, json: async () => ({ id: 'm1' }) };
};
const decode = (raw) => Buffer.from(raw.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');

test('mails: limpios, sin repetidos, los malos se avisan', () => {
  assert.deepEqual(limpiarMails('A@mas-tin.com.ar, a@mas-tin.com.ar; mal'), { lista: ['a@mas-tin.com.ar'], malos: ['mal'] });
  assert.deepEqual(configMails(null), { envios: [], por: null, at: null, remito: [], lp: [] });
});

test('pedido de envío: solo PDF, número del talonario y tipo', () => {
  assert.match(pedidoEnvio({ tipo: 'x' }).error, /remito o LP/);
  assert.match(pedidoEnvio({ tipo: 'lp', numero: '12' }).error, /0002-00001211/);
  assert.match(pedidoEnvio({ tipo: 'lp', numero: '0002-00001211', pdf: 'aGVsbG8=' }).error, /no es un PDF/);
  assert.equal(pedidoEnvio({ tipo: 'lp', numero: '0002-00001211', pdf: PDF }).tipo, 'lp');
});

test('asunto: la prueba lo dice', () => {
  assert.equal(mailMastin({ tipo: 'lp', numero: '0002-00001211', prueba: true }).subject, '[PRUEBA] Grupo Poliplast · Cuenta de venta y líquido producto (LP) 0002-00001211');
});

test('solo un administrador cambia los mails', async () => {
  const store = fakeStore();
  const no = await mastinMailOp('mails-guardar', { lp: 'a@b.com' }, { caller: { email: 'juan@x.com' }, store, isAdmin: () => false });
  assert.equal(no.status, 403);
  const si = await mastinMailOp('mails-guardar', { lp: 'a@b.com, mal' }, { caller: { email: 'felipe@x.com' }, store, isAdmin: () => true });
  assert.equal(si.status, 400);
  const ok = await mastinMailOp('mails-guardar', { lp: 'a@b.com' }, { caller: { email: 'felipe@x.com' }, store, isAdmin: () => true });
  assert.deepEqual(ok.body.mails.lp, ['a@b.com']);
});

test('la prueba va solo a quien toca, aunque haya mails de MAS TIN', async () => {
  const sent = [];
  const store = fakeStore({ config: { lp: ['abigail@mas-tin.com.ar'] } });
  const r = await mastinMailOp('mandar', { tipo: 'lp', numero: '0002-00001299', pdf: PDF, prueba: true }, { caller: { email: 'felipe@grupopoliplast.com.ar' }, store, isAdmin: () => true, environment: env, http: fakeHttp(sent) });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.a, ['felipe@grupopoliplast.com.ar']);
  const mime = decode(sent[0]);
  assert.match(mime, /To: felipe@grupopoliplast\.com\.ar/);
  assert.doesNotMatch(mime, /abigail/);
  assert.match(mime, /application\/pdf/);
  assert.equal(store.writes.length, 0);
});

test('envío real: sin mails o sin guardar no sale; guardado sale y queda anotado', async () => {
  const caller = { email: 'nico@grupopoliplast.com.ar' };
  const sinMails = await mastinMailOp('mandar', { tipo: 'lp', numero: '0002-00001211', pdf: PDF }, { caller, store: fakeStore(), isAdmin: () => false, environment: env, http: fakeHttp([]) });
  assert.equal(sinMails.status, 400);
  const sinGuardar = await mastinMailOp('mandar', { tipo: 'lp', numero: '0002-00001211', pdf: PDF }, { caller, store: fakeStore({ config: { lp: ['a@b.com'] } }), isAdmin: () => false, environment: env, http: fakeHttp([]) });
  assert.equal(sinGuardar.status, 409);
  const sent = [];
  const store = fakeStore({ config: { lp: ['a@b.com'] }, lps: [{ numero: '0002-00001211' }] });
  const ok = await mastinMailOp('mandar', { tipo: 'lp', numero: '0002-00001211', pdf: PDF }, { caller, store, isAdmin: () => false, environment: env, http: fakeHttp(sent) });
  assert.equal(ok.status, 200);
  assert.equal(sent.length, 1);
  assert.equal(store.writes[0].rows[0].detail.envios[0].numero, '0002-00001211');
});

test('LP guardada con DIF avisa a administración (T.C. = alta)', async () => {
  const { mastinLpDifAlerts } = await import('../src/crm-alerts.mjs');
  const now = Date.parse('2026-12-10T15:00:00Z');
  const rows = [{ key: 'mastin-docs', detail: { lps: [
    { numero: '0002-00001211', fecha: '2026-12-09', dif: ['EQUIPO AGIL: T.C. 1615 y el dólar divisa BNA del 04/12 es 1618'] },
    { numero: '0002-00001212', fecha: '2026-12-09', dif: ['INGER: 770IM no tiene precio de rendición en la lista'] },
    { numero: '0002-00001213', fecha: '2026-12-09' },
    { numero: '0002-00001100', fecha: '2026-10-01', dif: ['viejo'] },
  ] } }];
  const a = mastinLpDifAlerts(rows, now);
  assert.deepEqual(a.map((x) => [x.entity_id, x.severity]), [['0002-00001211', 'alta'], ['0002-00001212', 'media']]);
});

test('la prueba puede ir a otro mail de la empresa, nunca afuera', async () => {
  const { destinoPrueba } = await import('../lib/mastin-mail.mjs');
  assert.deepEqual(destinoPrueba('', 'felipe@grupopoliplast.com.ar'), { a: ['felipe@grupopoliplast.com.ar'] });
  assert.deepEqual(destinoPrueba(' Nahuel@GrupoPoliplast.com.ar ', 'felipe@grupopoliplast.com.ar'), { a: ['nahuel@grupopoliplast.com.ar'] });
  assert.match(destinoPrueba('alguien@gmail.com', 'felipe@grupopoliplast.com.ar').error, /solo se manda/);
  assert.match(destinoPrueba('a@b@c', 'x').error, /no válido/);
});
