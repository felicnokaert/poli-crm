// Gerencia → Explorar (pantalla): dibuja el gráfico con lo que devuelve la base, cambia a tabla y «Preguntá en palabras»
// cae en el respaldo sin IA si Poli no responde.
import "./setup-dom.mjs"; // arma el DOM (jsdom) también si se corre este archivo solo: node --test <archivo>
import { test } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { render, waitFor, cleanup, fireEvent } from '@testing-library/react';
import { loadJsxModule } from './helpers/load-jsx.mjs';

const { GerenciaExplorar } = await loadJsxModule('src/GerenciaExplorar.jsx');

function fakeSupabase(calls) {
  const rows = (args) => {
    const level1 = args.dim1 === 'razon'
      ? [{ nivel: 1, k1: 'POLIPLAST', k2: '', usd: 700, comprobantes: 7, clientes: 3 }, { nivel: 1, k1: 'POLIOCHO', k2: '', usd: 300, comprobantes: 3, clientes: 2 }]
      : [{ nivel: 1, k1: '2026-11', k2: '', usd: 400, comprobantes: 4, clientes: 2 }, { nivel: 1, k1: '2026-12', k2: '', usd: 600, comprobantes: 6, clientes: 3 }];
    return [{ nivel: 0, k1: '', k2: '', usd: 1000, comprobantes: 10, clientes: 4 }, ...level1];
  };
  const builder = (result) => {
    const chain = new Proxy({}, {
      get(_target, prop) {
        if (prop === 'then') return (resolve, reject) => Promise.resolve(result).then(resolve, reject);
        if (prop === 'range') return (from) => Promise.resolve(from ? { data: [], error: null } : result);
        if (prop === 'maybeSingle') return () => Promise.resolve({ data: null, error: null });
        return () => chain;
      },
    });
    return chain;
  };
  return {
    rpc(name, args) { calls.push({ name, args }); return builder(name === 'gerencia_explorar' ? { data: rows(args), error: null } : { data: [], error: null }); },
    from() { return builder({ data: [{ brand: 'Resinplast', family: 'Resinas' }], error: null }); },
    schema() { return this; },
    auth: { getSession: async () => ({ data: { session: { access_token: 't' } } }) },
  };
}

test('Explorar: arma la vista con la base, cambia de gráfico y entiende una pregunta sin IA', async () => {
  try { sessionStorage.clear(); localStorage.clear(); } catch { /* sin almacenamiento */ }
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: false, status: 500, json: async () => ({ error: 'sin servidor' }) });
  const calls = [];
  try {
    render(React.createElement(GerenciaExplorar, { supabase: fakeSupabase(calls), today: '2026-12-07' }));
    await waitFor(() => assert.ok(document.querySelector('.xp-line, .xp-cols')));
    assert.ok(calls.some((c) => c.name === 'gerencia_explorar' && c.args.dim1 === 'mes'));
    assert.match(document.querySelector('.gerencia-kpi strong').textContent, /1\.000/);
    const tableButton = [...document.querySelectorAll('.xp-chart-switch button')].find((b) => b.textContent === 'Tabla');
    fireEvent.click(tableButton);
    await waitFor(() => assert.ok(document.querySelector('.xp-table[open]')));
    fireEvent.change(document.querySelector('#xp-ask-input'), { target: { value: 'ventas por razón social este mes' } });
    fireEvent.submit(document.querySelector('.xp-ask'));
    await waitFor(() => assert.ok(calls.some((c) => c.name === 'gerencia_explorar' && c.args.dim1 === 'razon')));
    await waitFor(() => assert.ok(document.querySelector('.xp-notes')));
    assert.match(document.querySelector('.xp-notes').textContent, /sin IA|Sin conexión/);
    await waitFor(() => assert.ok(document.querySelector('.xp-table tbody tr')));
    assert.match(document.querySelector('.xp-table tbody').textContent, /Poliplast/);
  } finally { cleanup(); globalThis.fetch = originalFetch; }
});
