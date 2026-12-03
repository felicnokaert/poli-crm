import assert from 'node:assert/strict';
import test from 'node:test';
import { authenticatedCorporateUser, mfaPendingFor, tokenClaims } from '../lib/corporate-auth.mjs';
import { isAdminEmail } from '../lib/admin-users.mjs';
import { errorLogLimited } from '../lib/error-log.mjs';
import { assertPublicHost } from '../lib/prospect-enrich.mjs';
import { cleanCode, mfaNeeded, pendingTotp, verifiedTotp } from '../src/mfa.mjs';

const token = (claims) => `x.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.y`;
const env = { SUPABASE_URL: 'https://x', SUPABASE_SERVICE_ROLE_KEY: 'key' };
const httpFor = (user, role = '') => async (url) => (String(url).includes('/auth/v1/user')
  ? { ok: true, json: async () => user }
  : { ok: true, json: async () => (role ? [{ role }] : []) });

test('tokenClaims lee el nivel de la sesión y no falla con basura', () => {
  assert.equal(tokenClaims(token({ aal: 'aal2' })).aal, 'aal2');
  assert.deepEqual(tokenClaims('no-es-un-token'), {});
});

test('mfaPendingFor: solo cuando hay un factor verificado y la sesión es aal1', () => {
  const withFactor = { factors: [{ status: 'verified', factor_type: 'totp' }] };
  assert.equal(mfaPendingFor(withFactor, token({ aal: 'aal1' })), true);
  assert.equal(mfaPendingFor(withFactor, token({ aal: 'aal2' })), false);
  assert.equal(mfaPendingFor({ factors: [{ status: 'unverified' }] }, token({ aal: 'aal1' })), false);
  assert.equal(mfaPendingFor({}, token({ aal: 'aal1' })), false);
});

test('un administrador con dos pasos activado y sin completarlos no es administrador', async () => {
  const felipe = { id: 'u1', email: 'felipe@grupopoliplast.com.ar', email_confirmed_at: '2026-01-01', factors: [{ status: 'verified', factor_type: 'totp' }] };
  const half = await authenticatedCorporateUser({ headers: { authorization: `Bearer ${token({ aal: 'aal1' })}` } }, env, httpFor(felipe));
  assert.equal(half.mfaPending, true);
  assert.equal(isAdminEmail('felipe@grupopoliplast.com.ar'), false);
  const full = await authenticatedCorporateUser({ headers: { authorization: `Bearer ${token({ aal: 'aal2' })}` } }, env, httpFor(felipe));
  assert.equal(full.mfaPending, false);
  assert.equal(isAdminEmail('felipe@grupopoliplast.com.ar'), true);
});

test('perfil admin con dos pasos pendientes queda sin perfil de administrador', async () => {
  const person = { id: 'u2', email: 'jefa@grupopoliplast.com.ar', email_confirmed_at: '2026-01-01', factors: [{ status: 'verified', factor_type: 'totp' }] };
  const half = await authenticatedCorporateUser({ headers: { authorization: `Bearer ${token({ aal: 'aal1' })}` } }, env, httpFor(person, 'admin'));
  assert.equal(half.crmRole, '');
  assert.equal(isAdminEmail('jefa@grupopoliplast.com.ar'), false);
  const full = await authenticatedCorporateUser({ headers: { authorization: `Bearer ${token({ aal: 'aal2' })}` } }, env, httpFor(person, 'admin'));
  assert.equal(full.crmRole, 'admin');
  assert.equal(isAdminEmail('jefa@grupopoliplast.com.ar'), true);
});

test('sin dos pasos activados todo sigue como antes', async () => {
  const user = await authenticatedCorporateUser({ headers: { authorization: `Bearer ${token({ aal: 'aal1' })}` } }, env, httpFor({ id: 'u3', email: 'felipecnokaert@gmail.com', email_confirmed_at: '2026-01-01' }));
  assert.equal(user.mfaPending, false);
  assert.equal(isAdminEmail('felipecnokaert@gmail.com'), true);
});

test('el registro de errores tiene tope por persona', () => {
  const now = 1_000_000;
  for (let i = 0; i < 20; i += 1) assert.equal(errorLogLimited('spam', now + i), false);
  assert.equal(errorLogLimited('spam', now + 30), true);
  assert.equal(errorLogLimited('otra', now + 30), false);
  assert.equal(errorLogLimited('spam', now + 61_000), false);
});

test('las redirecciones a otros puertos o con usuario en la dirección no se siguen', async () => {
  const lookup = async () => [{ address: '93.184.216.34' }];
  await assert.rejects(assertPublicHost(new URL('http://ejemplo.com:8080/'), lookup));
  await assert.rejects(assertPublicHost(new URL('http://a:b@ejemplo.com/'), lookup));
  await assert.rejects(assertPublicHost(new URL('http://198.18.0.1/'), lookup));
  await assertPublicHost(new URL('https://ejemplo.com/'), lookup);
});

test('mfa del navegador: cuándo pedir el código y limpieza del número', () => {
  assert.equal(mfaNeeded({ currentLevel: 'aal1', nextLevel: 'aal2' }), true);
  assert.equal(mfaNeeded({ currentLevel: 'aal2', nextLevel: 'aal2' }), false);
  assert.equal(mfaNeeded({ currentLevel: 'aal1', nextLevel: 'aal1' }), false);
  assert.equal(mfaNeeded(null), false);
  assert.equal(cleanCode('123 456-7'), '123456');
  const factors = { all: [{ id: 'a', status: 'verified', factor_type: 'totp' }, { id: 'b', status: 'unverified', factor_type: 'totp' }], totp: [{ id: 'a', status: 'verified', factor_type: 'totp' }] };
  assert.deepEqual(verifiedTotp(factors).map((f) => f.id), ['a']);
  assert.deepEqual(pendingTotp(factors).map((f) => f.id), ['b']);
});
