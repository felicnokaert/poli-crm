// 11/12: Mostrador con dos entradas (Resinplast / Imperpur), catálogo en desplegables y Turnos sin permiso en la base.
import "./setup-dom.mjs"; // arma el DOM (jsdom) también si se corre este archivo solo: node --test <archivo>
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { render, cleanup, waitFor, fireEvent } from '@testing-library/react';
import { loadJsxModule } from './helpers/load-jsx.mjs';

afterEach(() => { cleanup(); try { localStorage.clear(); } catch { /* sin almacenamiento */ } });
const button = (container, text) => [...container.querySelectorAll('button')].find((node) => node.textContent.includes(text));

function fakeSupabase({ rpc = {} } = {}) {
  const chain = new Proxy({}, {
    get(_, prop) {
      if (prop === 'then') return (resolve, reject) => Promise.resolve({ data: [], error: null }).then(resolve, reject);
      if (prop === 'single' || prop === 'maybeSingle') return () => Promise.resolve({ data: null, error: null });
      return () => chain;
    },
  });
  return { from: () => chain, rpc: async (name) => (name in rpc ? { data: rpc[name], error: null } : { data: null, error: { message: `function ${name} does not exist` } }) };
}

test('Mostrador: Resinplast con buscador y desplegables; Imperpur abre el presupuesto de obra de vendedor', async () => {
  globalThis.fetch = async () => ({ ok: false, json: async () => ({}) });
  const { default: Mostrador } = await loadJsxModule('src/Mostrador.jsx');
  const { container } = render(React.createElement(Mostrador, { supabase: fakeSupabase(), email: 'ezequiel@grupopoliplast.com.ar', sellerName: 'Ezequiel' }));
  await waitFor(() => assert.ok(container.querySelector('.mostrador-entradas')));
  await waitFor(() => assert.ok(container.querySelector('.mostrador-catalog-filters select')));
  assert.equal(container.querySelectorAll('.mostrador-chip').length, 0, 'sin la fila de 25 botones');
  fireEvent.click(button(container, 'Imperpur'));
  await waitFor(() => assert.ok(container.querySelector('.obra-quote')));
  assert.match(container.textContent, /Cotizar obra o carrozado/);
  assert.doesNotMatch(container.textContent, /Material \(interno\)/, 'sin la vista interna de consumos');
  assert.doesNotMatch(container.textContent, /Unidad de negocio/);
  assert.equal(localStorage.getItem('poliplast-mostrador-entrada'), 'imperpur');
});

test('Mostrador → Turnos sin permiso en la base: avisa y no inventa nada', async () => {
  const { default: Mostrador } = await loadJsxModule('src/Mostrador.jsx');
  const { container } = render(React.createElement(Mostrador, { supabase: fakeSupabase({ rpc: { is_poliplast_produccion: false } }), email: 'ezequiel@grupopoliplast.com.ar' }));
  await waitFor(() => assert.ok(button(container, 'Turnos')));
  fireEvent.click(button(container, 'Turnos'));
  await waitFor(() => assert.match(container.textContent, /falta habilitarlo en la base/));
});

test('Mostrador → Turnos con permiso: calendario y «Nuevo turno»', async () => {
  const { default: Mostrador } = await loadJsxModule('src/Mostrador.jsx');
  const { container } = render(React.createElement(Mostrador, { supabase: fakeSupabase({ rpc: { puede_ver_turnos: true } }), email: 'ezequiel@grupopoliplast.com.ar' }));
  await waitFor(() => assert.ok(button(container, 'Turnos')));
  fireEvent.click(button(container, 'Turnos'));
  await waitFor(() => assert.ok(container.querySelector('.turnos-month')));
  fireEvent.click(button(container, 'Nuevo turno'));
  await waitFor(() => assert.ok(container.querySelector('.turno-form')));
});
