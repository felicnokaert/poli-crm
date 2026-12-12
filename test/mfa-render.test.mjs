import "./setup-dom.mjs"; // arma el DOM (jsdom) también si se corre este archivo solo: node --test <archivo>
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { render, cleanup, waitFor, fireEvent } from '@testing-library/react';
import { loadJsxModule } from './helpers/load-jsx.mjs';

afterEach(cleanup);

function fakeAuth({ factors = { all: [], totp: [] }, verifyError = null } = {}) {
  const calls = [];
  const mfa = {
    listFactors: async () => ({ data: factors, error: null }),
    enroll: async () => { calls.push('enroll'); return { data: { id: 'f1', totp: { qr_code: 'data:image/svg+xml;utf-8,<svg/>', secret: 'ABCDEF' } }, error: null }; },
    challengeAndVerify: async (args) => { calls.push(['verify', args]); return { data: {}, error: verifyError }; },
    unenroll: async () => ({ data: {}, error: null }),
    getAuthenticatorAssuranceLevel: async () => ({ data: { currentLevel: 'aal1', nextLevel: 'aal2' }, error: null }),
  };
  return { supabase: { auth: { mfa, signOut: async () => ({}) } }, calls };
}

test('Perfil: activar la verificación en dos pasos muestra el QR y verifica el código', async () => {
  const { MfaPanel } = await loadJsxModule('src/MfaPanel.jsx');
  const { supabase, calls } = fakeAuth();
  const { container } = render(React.createElement(MfaPanel, { supabase }));
  await waitFor(() => assert.ok([...container.querySelectorAll('button')].some((b) => /Activar verificación/.test(b.textContent))));
  fireEvent.click([...container.querySelectorAll('button')].find((b) => /Activar verificación/.test(b.textContent)));
  await waitFor(() => assert.ok(container.querySelector('img[alt^="Código QR"]')));
  fireEvent.change(container.querySelector('input[inputmode="numeric"]'), { target: { value: '12 34 56' } });
  fireEvent.submit(container.querySelector('form'));
  await waitFor(() => assert.ok(calls.some((c) => Array.isArray(c) && c[1].code === '123456' && c[1].factorId === 'f1')));
});

test('Segundo paso: con código incorrecto avisa y no entra', async () => {
  const { MfaChallenge } = await loadJsxModule('src/MfaPanel.jsx');
  const { supabase } = fakeAuth({ factors: { all: [{ id: 'f1', status: 'verified', factor_type: 'totp' }], totp: [{ id: 'f1', status: 'verified', factor_type: 'totp' }] }, verifyError: { message: 'Invalid TOTP code entered' } });
  let done = false;
  const { container } = render(React.createElement(MfaChallenge, { supabase, email: 'felipe@grupopoliplast.com.ar', onDone: () => { done = true; } }));
  fireEvent.change(container.querySelector('input'), { target: { value: '000000' } });
  fireEvent.submit(container.querySelector('form'));
  await waitFor(() => assert.ok(container.querySelector('.system-message')));
  assert.match(container.querySelector('.system-message').textContent, /no es correcto/);
  assert.equal(done, false);
});
