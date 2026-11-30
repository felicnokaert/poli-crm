import test from 'node:test';
import assert from 'node:assert/strict';
import { authenticatedCorporateUser } from '../lib/corporate-auth.mjs';
import { isAdminEmail, isFixedAdmin } from '../lib/admin-users.mjs';
import { isChannelAdmin, noteMyRole } from '../src/user-channels.mjs';

const env = { SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'svc' };
const fake = (email, role) => async (url) => {
  if (url.endsWith('/auth/v1/user')) return { ok: true, json: async () => ({ id: 'u', email, email_confirmed_at: '2026-01-01' }) };
  if (url.includes('app_user_roles')) return { ok: true, json: async () => (role ? [{ role }] : []) };
  return { ok: false, json: async () => ({}) };
};
const req = { headers: { authorization: 'Bearer t' } };

test('servidor: el perfil Administrador da poder de administrador y sacárselo lo quita', async () => {
  assert.equal(isAdminEmail('juan@grupopoliplast.com.ar'), false);
  const user = await authenticatedCorporateUser(req, env, fake('juan@grupopoliplast.com.ar', 'admin'));
  assert.equal(user.crmRole, 'admin');
  assert.equal(isAdminEmail('juan@grupopoliplast.com.ar'), true);
  assert.equal(isFixedAdmin('juan@grupopoliplast.com.ar'), false);
  await authenticatedCorporateUser(req, env, fake('juan@grupopoliplast.com.ar', 'comercial'));
  assert.equal(isAdminEmail('juan@grupopoliplast.com.ar'), false);
});

test('servidor: expedición nunca es administrador aunque tenga el perfil', async () => {
  await authenticatedCorporateUser(req, env, fake('expedicion@grupopoliplast.com.ar', 'admin'));
  assert.equal(isAdminEmail('expedicion@grupopoliplast.com.ar'), false);
});

test('pantalla: noteMyRole suma y saca administradores por perfil; la lista fija sigue', () => {
  noteMyRole('david@grupopoliplast.com.ar', 'admin');
  assert.equal(isChannelAdmin('david@grupopoliplast.com.ar'), true);
  noteMyRole('david@grupopoliplast.com.ar', 'comercial');
  assert.equal(isChannelAdmin('david@grupopoliplast.com.ar'), false);
  noteMyRole('felipe@grupopoliplast.com.ar', '');
  assert.equal(isChannelAdmin('felipe@grupopoliplast.com.ar'), true);
  noteMyRole('otro@gmail.com', 'admin');
  assert.equal(isChannelAdmin('otro@gmail.com'), false);
});
