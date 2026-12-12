import "./setup-dom.mjs"; // arma el DOM (jsdom) también si se corre este archivo solo: node --test <archivo>
import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { render, cleanup, fireEvent } from '@testing-library/react';
import { loadJsxModule } from './helpers/load-jsx.mjs';

test('crear cuenta pide la contraseña dos veces y avisa si no coinciden (no llama a Supabase)', async () => {
  const { LoginScreen } = await loadJsxModule('src/Login.jsx');
  const view = render(React.createElement(LoginScreen));
  try {
    const crear = [...view.container.querySelectorAll('button')].find((b) => /Crear( una)? cuenta|Registr/i.test(b.textContent));
    assert.ok(crear, 'hay un botón para crear cuenta');
    fireEvent.click(crear);
    const confirm = view.container.querySelector('#login-password-confirm');
    assert.ok(confirm, 'aparece «Repetí la contraseña»');
    const set = (sel, value) => fireEvent.change(view.container.querySelector(sel), { target: { value } });
    fireEvent.change(view.container.querySelector('input[type=email]'), { target: { value: 'nuevo@grupopoliplast.com.ar' } });
    set('#login-password', 'clave12345');
    set('#login-password-confirm', 'clave12346');
    assert.match(view.container.textContent, /No coinciden/);
    fireEvent.submit(view.container.querySelector('form'));
    assert.match(view.container.textContent, /Las contraseñas no coinciden/);
  } finally { cleanup(); }
});
