// 5/12: Ventas → Mis ventas abre y muestra SOLO lo del comercial (con una base de mentira).
import "./setup-dom.mjs"; // arma el DOM (jsdom) también si se corre este archivo solo: node --test <archivo>
import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { render, waitFor, cleanup, fireEvent } from '@testing-library/react';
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
// 11/12: «Ver por» arranca en «Comprobantes»; los clientes están en su pestaña.
async function openClients() {
  await waitFor(() => assert.ok([...document.querySelectorAll('[role="tab"]')].some((tab) => tab.textContent === 'Clientes')));
  fireEvent.click([...document.querySelectorAll('[role="tab"]')].find((tab) => tab.textContent === 'Clientes'));
}

const answer = (table, calls) => {
  const single = calls.some(([key]) => key === 'maybeSingle');
  if (table === 'crm_system_status') return single ? { data: NAMES, error: null } : { data: [], error: null };
  if (table === 'rpc:gerencia_ventas_clientes') return { data: ROWS, error: null };
  return { data: [], error: null };
};

test('Mis ventas: el comercial ve sus clientes y no los de otro; sin vendedor unido, lo dice', async () => {
  const mod = await loadJsxModule('src/MySales.jsx');
  render(React.createElement(mod.default, { supabase: fakeSupabase(answer), email: 'felipe@grupopoliplast.com.ar', fullName: 'Felipe', today: '2026-12-05' }));
  await openClients();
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
  await openClients();
  await waitFor(() => assert.ok(document.body.textContent.includes('Cliente de Felipe')));
  assert.equal(document.querySelector('select[aria-label="Comercial"]'), null);
  cleanup();
  render(React.createElement(mod.default, { supabase: fakeSupabase(answer), email: 'felipe@grupopoliplast.com.ar', fullName: 'Felipe', today: '2026-12-05', seeAll: true }));
  await waitFor(() => assert.ok(document.querySelector('select[aria-label="Comercial"]')));
  cleanup();
});

test('11/12: Comprobantes junta Contabilium y lo cargado a mano que todavía no está', async () => {
  const mod = await loadJsxModule('src/MySales.jsx');
  const comps = [{ company: 'POLIPLAST', id: '7', tipo: 'FCA', numero: '0006-00011725', fecha: '2026-12-03', cliente: 'FERRERO', neto: 493.5, total: 597.14, moneda: '12756', tc: '1450', vendedor: '19719' }];
  const withComps = (table, calls) => (table === 'contabilium_comprobantes' ? { data: comps, error: null } : answer(table, calls));
  const manualSales = [
    { id: 'a', date: '2026-12-03', unit: 'Poliplast', documentType: 'Factura', pointOfSale: '0006', documentNumber: '11725', customer: 'FERRERO', netAmount: 493.5, currency: 'USD' },
    { id: 'b', date: '2026-12-04', unit: 'Poliplast', documentType: 'Factura', pointOfSale: '0006', documentNumber: '11999', customer: 'OTRO SRL', netAmount: 100, currency: 'USD' },
  ];
  render(React.createElement(mod.default, { supabase: fakeSupabase(withComps), email: 'felipe@grupopoliplast.com.ar', fullName: 'Felipe', today: '2026-12-05', manualSales }));
  await waitFor(() => assert.ok(document.querySelector('.ms-docs')));
  await waitFor(() => assert.ok(document.body.textContent.includes('cargada a mano')));
  const rows = document.querySelectorAll('.ms-doc-row');
  assert.equal(rows.length, 2, 'la vinculada no se repite');
  assert.ok(document.body.textContent.includes('OTRO SRL'));
  assert.ok(document.body.textContent.includes('todavía sin Contabilium (1)'));
  fireEvent.click(rows[1]);
  await waitFor(() => assert.ok(document.querySelector('.sale-detail')));
  assert.ok(document.querySelector('.sale-detail').textContent.includes('FCA 0006-00011725'));
  cleanup();
});
