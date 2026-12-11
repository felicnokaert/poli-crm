// 5/12: Ventas → Mis ventas abre y muestra SOLO lo del comercial (con una base de mentira).
import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { render, waitFor, cleanup } from '@testing-library/react';
import { loadJsxModule } from './helpers/load-jsx.mjs';

// Consulta encadenable de mentira: cualquier método devuelve la misma consulta; al esperarla resuelve según la tabla.
function fakeSupabase(answer) {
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
  return { from: (table) => query(table), rpc: (name) => query(`rpc:${name}`), schema: () => ({ from: (table) => query(table) }) };
}

const NAMES = { detail: { names: { 19719: 'Felipe', 20594: 'Juan' }, emails: { 19719: 'felipe@grupopoliplast.com.ar', 20594: 'juan@grupopoliplast.com.ar' } } };
const ROWS = [
  { company: 'POLIPLAST', vendedor: '19719', cliente_key: 'cuit:30712345679', cliente: 'Cliente de Felipe', unidad: 'Resinplast', familia: 'Resinas', comprobantes: 1, usd: 1234 },
  { company: 'POLIPLAST', vendedor: '20594', cliente_key: 'cuit:30700000001', cliente: 'Cliente de Juan', unidad: '', familia: '', comprobantes: 1, usd: 999 },
];
const answer = (table, calls) => {
  const single = calls.some(([key]) => key === 'maybeSingle');
  if (table === 'crm_system_status') return single ? { data: NAMES, error: null } : { data: [], error: null };
  if (table === 'rpc:gerencia_ventas_clientes') return { data: ROWS, error: null };
  return { data: [], error: null };
};

test('Mis ventas: el comercial ve sus clientes y no los de otro; sin vendedor unido, lo dice', async () => {
  const mod = await loadJsxModule('src/MySales.jsx');
  render(React.createElement(mod.default, { supabase: fakeSupabase(answer), email: 'felipe@grupopoliplast.com.ar', fullName: 'Felipe', today: '2026-12-05' }));
  await waitFor(() => assert.ok(document.body.textContent.includes('Cliente de Felipe')));
  assert.ok(!document.body.textContent.includes('Cliente de Juan'));
  assert.ok(!document.body.textContent.includes('Mi comisión'), '10/12: comisiones escondidas (src/comisiones-flag.mjs)');
  cleanup();
  render(React.createElement(mod.default, { supabase: fakeSupabase(answer), email: 'nadie@grupopoliplast.com.ar', fullName: 'Zzz', today: '2026-12-05' }));
  await waitFor(() => assert.ok(document.body.textContent.includes('todavía no está unida a un vendedor')));
  cleanup();
});

test('11/12: un comercial no tiene el desplegable de comerciales; con seeAll sí', async () => {
  const mod = await loadJsxModule('src/MySales.jsx');
  render(React.createElement(mod.default, { supabase: fakeSupabase(answer), email: 'felipe@grupopoliplast.com.ar', fullName: 'Felipe', today: '2026-12-05' }));
  await waitFor(() => assert.ok(document.body.textContent.includes('Cliente de Felipe')));
  assert.equal(document.querySelector('select[aria-label="Comercial"]'), null);
  cleanup();
  render(React.createElement(mod.default, { supabase: fakeSupabase(answer), email: 'felipe@grupopoliplast.com.ar', fullName: 'Felipe', today: '2026-12-05', seeAll: true }));
  await waitFor(() => assert.ok(document.querySelector('select[aria-label="Comercial"]')));
  cleanup();
});
