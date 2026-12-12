// 11/12: Ventas → Ventas 0003 muestra las ventas sin comercial, sugiere y asigna (base de mentira).
import "./setup-dom.mjs"; // arma el DOM (jsdom) también si se corre este archivo solo: node --test <archivo>
import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { render, waitFor, cleanup, fireEvent } from '@testing-library/react';
import { loadJsxModule } from './helpers/load-jsx.mjs';

function fakeSupabase(answer, log) {
  const query = (table) => {
    const calls = [];
    const proxy = new Proxy(function () {}, {
      get: (_, key) => {
        if (key === 'then') return (resolve, reject) => Promise.resolve(answer(table, calls)).then(resolve, reject);
        return (...args) => { calls.push([key, args]); return proxy; };
      },
    });
    return proxy;
  };
  return { from: (table) => query(table), rpc: (name, args) => { log.push([name, args]); return query(`rpc:${name}`); } };
}

const NAMES = { detail: { names: { 18003: 'Nicolás', 20594: 'Juan', 25011: 'Brenda' }, emails: { 20594: 'juan@grupopoliplast.com.ar', 25011: 'brenda@grupopoliplast.com.ar' } } };
const LIST = [
  { company: 'POLIOCHO', id: '77', numero: '0003-00001843', fecha: '2026-12-02', tipo: 'FCA', cliente: 'Aislaciones Sur', cliente_key: 'cuit:30111111111', usd: 29484, original: '18003', vendedor: '18003', asignado: false, sugerido: '20594', sugerido_por: 'historial' },
];

test('Ventas 0003: lista, sugerencia y asignar con un toque', async () => {
  const log = [];
  const answer = (table, calls) => {
    if (table === 'crm_system_status') return calls.some(([key]) => key === 'maybeSingle') ? { data: NAMES, error: null } : { data: [], error: null };
    if (table === 'rpc:ventas_0003_vendedor') return { data: LIST, error: null };
    if (table === 'rpc:asignar_vendedor_ventas') return { data: 1, error: null };
    return { data: [], error: null };
  };
  const mod = await loadJsxModule('src/Ventas0003.jsx');
  render(React.createElement(mod.default, { supabase: fakeSupabase(answer, log), today: '2026-12-11' }));
  await waitFor(() => assert.ok(document.body.textContent.includes('Aislaciones Sur')));
  const button = [...document.querySelectorAll('button')].find((node) => node.textContent === 'Usar Juan');
  assert.ok(button, 'ofrece la sugerida');
  fireEvent.click(button);
  await waitFor(() => assert.ok(log.some(([name]) => name === 'asignar_vendedor_ventas')));
  const call = log.find(([name]) => name === 'asignar_vendedor_ventas');
  assert.deepEqual(call[1], { p_items: [{ company: 'POLIOCHO', id: '77' }], p_vendedor: '20594' });
  cleanup();
});

test('Ventas 0003: sin la migración avisa y no rompe', async () => {
  const answer = (table) => (table === 'rpc:ventas_0003_vendedor' ? { data: null, error: { code: 'PGRST202', message: 'Could not find the function' } } : { data: null, error: null });
  const mod = await loadJsxModule('src/Ventas0003.jsx');
  render(React.createElement(mod.default, { supabase: fakeSupabase(answer, []), today: '2026-12-11' }));
  await waitFor(() => assert.ok(document.body.textContent.includes('Falta aplicar el cambio en la base')));
  cleanup();
});
