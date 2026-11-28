import test from 'node:test';
import assert from 'node:assert/strict';
import { canReadRecibos, recibosAdmin, recibosQuery } from '../lib/recibos-api.mjs';

test('recibos: solo vistas conocidas y parámetros limpios', () => {
  assert.equal(recibosQuery('nada'), null);
  assert.equal(recibosQuery('cheques', { estado: 'en_cartera', otra: 'x' }), 'https://poli-recibos.vercel.app/api/v1/cheques?estado=en_cartera');
  assert.equal(recibosQuery('resumen', { desde: '2026-11-01', hasta: 'mal' }), 'https://poli-recibos.vercel.app/api/v1/resumen?desde=2026-11-01');
  assert.equal(recibosQuery('pagos', { page: '2; drop', pageSize: '25' }), 'https://poli-recibos.vercel.app/api/v1/pagos?pageSize=25');
});

test('recibos: quién puede leer', () => {
  assert.equal(canReadRecibos({ admin: true }), true);
  assert.equal(canReadRecibos({ admin: false, known: true, role: null, denied: new Set() }), false);
  assert.equal(canReadRecibos({ admin: false, known: true, role: 'expedicion', denied: new Set() }), false);
});

test('recibos: sin clave avisa; con clave manda X-Api-Key y no la devuelve', async () => {
  const authenticate = async () => ({ id: 'u', email: 'felipe@grupopoliplast.com.ar' });
  const scope = async () => ({ admin: true });
  const noKey = await recibosAdmin({ body: { view: 'cajas' } }, {}, fetch, { authenticate, scope });
  assert.equal(noKey.status, 503);
  let sent = null;
  const http = async (url, options) => { sent = { url, key: options.headers['X-Api-Key'] }; return new Response(JSON.stringify({ cajas: [] }), { status: 200 }); };
  const ok = await recibosAdmin({ body: { view: 'cajas' } }, { RECIBOS_API_KEY: 'pr_x' }, http, { authenticate, scope });
  assert.equal(ok.status, 200);
  assert.equal(sent.key, 'pr_x');
  assert.ok(!JSON.stringify(ok.body).includes('pr_x'));
  const denied = await recibosAdmin({ body: { view: 'cajas' } }, { RECIBOS_API_KEY: 'pr_x' }, http, { authenticate, scope: async () => ({ admin: false, known: true, role: null, denied: new Set() }) });
  assert.equal(denied.status, 403);
});
