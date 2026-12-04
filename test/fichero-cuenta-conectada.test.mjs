import test from 'node:test';
import assert from 'node:assert/strict';
import { syncFichero } from '../lib/fichero.mjs';
import { GMAIL_SCOPES } from '../lib/gmail.mjs';

test('Gmail pide permiso de solo lectura de hojas (para el Fichero)', () => {
  assert.ok(GMAIL_SCOPES.includes('https://www.googleapis.com/auth/spreadsheets.readonly'));
  assert.ok(!GMAIL_SCOPES.some((s) => /auth\/spreadsheets$|drive/.test(s)));
});

test('sin cuenta de servicio, el Fichero se lee con el Gmail conectado de info@ y nunca pide «Usuarios»', async () => {
  const pedidos = [];
  const http = async (url, opts = {}) => {
    pedidos.push(String(url));
    if (String(url).includes('oauth2.googleapis.com/token')) {
      assert.match(String(opts.body), /refresh_token=rt-info/);
      return new Response(JSON.stringify({ access_token: 'tok' }), { status: 200 });
    }
    if (String(url).includes('fields=')) return new Response(JSON.stringify({ sheets: [{ properties: { sheetId: 907255390, title: 'Fichajes' } }, { properties: { sheetId: 1, title: 'Usuarios' } }] }), { status: 200 });
    assert.equal(opts.headers.Authorization, 'Bearer tok');
    return new Response(JSON.stringify({ values: [] }), { status: 200 });
  };
  const estados = [];
  const store = {
    select: async (q) => (q.startsWith('gmail_accounts') ? (q.includes('info%40grupopoliplast.com.ar') ? [{ email: 'info@grupopoliplast.com.ar', refresh_token: 'rt-info' }] : []) : []),
    upsert: async (table, rows) => { if (table === 'crm_system_status') estados.push(rows[0]); },
  };
  const r = await syncFichero({ GOOGLE_CLIENT_ID: 'c', GOOGLE_CLIENT_SECRET: 's' }, http, store);
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.cuenta, 'info@grupopoliplast.com.ar');
  assert.ok(!pedidos.some((u) => /usuarios/i.test(decodeURIComponent(u))));
  // sin Gmail conectado: avisa qué falta
  const store2 = { ...store, select: async () => [] };
  const sin = await syncFichero({ GOOGLE_CLIENT_ID: 'c', GOOGLE_CLIENT_SECRET: 's' }, http, store2);
  assert.equal(sin.falta, 'credenciales');
  assert.match(sin.error, /info@/);
});
