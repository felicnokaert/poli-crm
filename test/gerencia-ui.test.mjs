// 02/12 · Gerencia (pantalla): pestañas y partes; cada parte se dibuja recién al abrirla.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { render, waitFor, cleanup, fireEvent, screen } from '@testing-library/react';
import { loadJsxModule } from './helpers/load-jsx.mjs';
import { gerenciaTabsFor } from '../src/gerencia-tabs.mjs';

const { Gerencia, GerenciaVendedores, GerenciaFacturado } = await loadJsxModule('src/Gerencia.jsx');

test('Gerencia: solo dibuja la parte abierta y cambia de pestaña y de parte', async () => {
  try { sessionStorage.clear(); } catch { /* sin almacenamiento */ }
  const drawn = [];
  const renderers = Object.fromEntries(['resumen', 'vendedores', 'ranking', 'facturacion', 'cobros', 'se-termina', 'tambores', 'compras', 'mercadolibre', 'shopify', 'productos', 'reclamos']
    .map((id) => [id, () => { drawn.push(id); return React.createElement('p', { 'data-part': id }, `parte ${id}`); }]));
  try {
    render(React.createElement(Gerencia, { tabs: gerenciaTabsFor({ role: 'gerencia' }), renderers }));
    assert.ok(document.querySelector('[data-part="resumen"]'));
    assert.deepEqual([...new Set(drawn)], ['resumen']);
    fireEvent.click(screen.getByRole('tab', { name: 'Ventas' }));
    assert.ok(document.querySelector('[data-part="vendedores"]'));
    fireEvent.click(screen.getByRole('tab', { name: 'Ranking de productos' }));
    assert.ok(document.querySelector('[data-part="ranking"]'));
    assert.ok(!drawn.includes('facturacion') && !drawn.includes('reclamos'), 'lo que no se abrió no se dibuja');
    assert.equal(sessionStorage.getItem('poliplast-gerencia-tab'), 'ventas/ranking');
  } finally { cleanup(); }
});

test('Gerencia: el depósito ve solo Reclamos y sin pestañas muestra el aviso', () => {
  try {
    sessionStorage.clear();
    render(React.createElement(Gerencia, { tabs: gerenciaTabsFor({ role: 'deposito' }), renderers: { reclamos: () => React.createElement('p', { 'data-part': 'reclamos' }, 'r') } }));
    assert.deepEqual([...document.querySelectorAll('.gerencia-tabs [role="tab"]')].map((node) => node.textContent), ['Reclamos']);
    assert.ok(document.querySelector('[data-part="reclamos"]'));
    cleanup();
    render(React.createElement(Gerencia, { tabs: [], renderers: {} }));
    assert.match(document.body.textContent, /Pedíselas a Felipe/);
  } finally { cleanup(); }
});

function fakeSupabase(tables, rpcRows = []) {
  return {
    rpc: async () => ({ data: rpcRows, error: null }),
    from(table) {
      const chain = {
        select() { return chain; }, order() { return chain; }, gte() { return chain; }, lte() { return chain; }, eq() { return chain; }, range() { return chain; }, not() { return chain; }, neq() { return chain; }, or() { return chain; }, is() { return chain; },
        maybeSingle() { return Promise.resolve({ data: table === 'crm_system_status' ? { detail: { names: { 7: 'Brenda' } } } : null, error: null }); },
        then(resolve) { return resolve({ data: tables[table] || [], error: null }); },
      };
      return chain;
    },
  };
}

test('Ventas por vendedor: suma por vendedor con el nombre cargado', async () => {
  try {
    const today = '2026-12-02';
    const supabase = fakeSupabase({
      contabilium_comprobantes: [
        { company: 'POLIPLAST', id: 1, tipo: 'FCA', fecha: today, cliente_id: 10, total: 121, vendedor: '7' },
        { company: 'POLIPLAST', id: 2, tipo: 'FCA', fecha: today, cliente_id: 11, total: 242, vendedor: '7' },
      ],
      contabilium_items: [
        { company: 'POLIPLAST', comprobante_id: 1, signo: 1, cantidad: 1, neto: 100, neto_usd: 1, moneda: 'ARS' },
        { company: 'POLIPLAST', comprobante_id: 2, signo: 1, cantidad: 2, neto: 200, neto_usd: 2, moneda: 'ARS' },
      ],
    });
    render(React.createElement(GerenciaVendedores, { supabase, today }));
    await waitFor(() => assert.ok(document.querySelector('.gerencia-table')));
    assert.match(document.querySelector('.gerencia-table tbody').textContent, /Brenda/);
    assert.match(document.querySelector('.gerencia-vendedores').textContent, /2 comprobantes/);
  } finally { cleanup(); }
});

test('Facturado del mes: este mes contra el anterior, por moneda', async () => {
  try {
    const supabase = fakeSupabase({}, [
      { periodo: '2026-11-01', moneda: 'ARS', facturado: 200, creditos: 0, cantidad: 3 },
      { periodo: '2026-12-01', moneda: 'ARS', facturado: 100, creditos: -10, cantidad: 2 },
    ]);
    render(React.createElement(GerenciaFacturado, { supabase, today: '2026-12-02' }));
    await waitFor(() => assert.ok(document.querySelector('.gerencia-kpis')));
    const text = document.querySelector('.gerencia-kpis').textContent;
    assert.match(text, /\$ 90/);
    assert.match(text, /\$ 200/);
    assert.match(text, /-55 %/);
  } finally { cleanup(); }
});
