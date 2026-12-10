import test from 'node:test';
import assert from 'node:assert/strict';
import { confirmUser } from '../lib/admin-users.mjs';

test('confirmar mail: solo mails de la empresa y sin tocar otra cosa', async () => {
  const id = '11111111-2222-3333-4444-555555555555';
  const llamadas = [];
  const http = (user) => async (url, opts = {}) => { llamadas.push([opts.method || 'GET', opts.body || '']); return new Response(JSON.stringify(user), { status: 200 }); };
  const env = { SUPABASE_URL: 'https://x', SUPABASE_SERVICE_ROLE_KEY: 'k' };
  assert.equal((await confirmUser(id, env, http({ email: 'otro@gmail.com' }))).status, 400);
  llamadas.length = 0;
  const ok = await confirmUser(id, env, http({ email: 'marcos@grupopoliplast.com.ar', email_confirmed_at: null }));
  assert.equal(ok.body.ok, true);
  assert.deepEqual(llamadas[1], ['PUT', JSON.stringify({ email_confirm: true })]);
  assert.equal((await confirmUser('nada', env, http({}))).status, 400);
});
