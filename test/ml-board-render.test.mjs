import "./setup-dom.mjs"; // arma el DOM (jsdom) también si se corre este archivo solo: node --test <archivo>
import { test } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { loadJsxModule } from './helpers/load-jsx.mjs';

const { MercadoLibreBoard } = await loadJsxModule('src/MercadoLibreBoard.jsx');

function fakeSupabase() {
  const tables = {
    ml_items: [{ id: 'MLA1', seller_id: '1', title: 'Espuma poliuretano', permalink: 'https://ml/1', status: 'active', price: 100, currency: 'ARS', sold_quantity: 5, available_quantity: 0, item_updated_at: 'x', clips_count: 0, visits_7d: 12, visits_30d: 80, description_length: 100 }],
    ml_questions: [{ item_id: 'MLA1' }],
    ml_account_metrics: [{ seller_id: '1', taken_on: '2026-10-21', data: { sales: { orders: 3, units: 4, amount: 4500, cancelled: 0, currency: 'ARS' }, visits: 300, conversion: 0.01, questionsPending: 2, days: [{ day: '2026-10-20', orders: 3, amount: 4500, units: 4, visits: 300 }], topItems: [{ id: 'MLA1', title: 'Espuma poliuretano', units: 4, amount: 4500 }], errors: [] } }],
  };
  const query = (table) => {
    const chain = { select: () => chain, order: () => chain, eq: () => chain, limit: () => Promise.resolve({ data: tables[table], error: null }), range: () => Promise.resolve({ data: tables[table], error: null }) };
    return chain;
  };
  return { from: query, rpc: async () => ({ data: [{ seller_id: '1', nickname: 'POLIPLAST SRL' }], error: null }) };
}

test('Mercado Libre: resumen con métricas, sin «Qué atender hoy» (es personal, va en Inicio); SKU en su propia sección', async () => {
  try {
    render(React.createElement(MercadoLibreBoard, { supabase: fakeSupabase() }));
    await waitFor(() => screen.getByText('Preguntas sin responder'));
    assert.equal(screen.queryByText('Qué atender hoy'), null);
    assert.equal(screen.queryByText(/nada se cambia solo/), null);
    // Sin «Dinero»: la ganancia pasó a Gerencia; Publicidad solo para Felipe (canSeeAds).
    assert.equal(screen.queryByRole('tab', { name: 'Dinero' }), null);
    assert.equal(screen.queryByRole('tab', { name: 'Publicidad' }), null);
    fireEvent.click(screen.getByRole('tab', { name: 'SKU' }));
    await waitFor(() => screen.getByText(/SKU para corregir/));
    assert.ok(screen.getAllByText('Sin SKU').length >= 1);
    fireEvent.click(screen.getByRole('tab', { name: 'Publicaciones' }));
    await waitFor(() => screen.getByLabelText('Buscar publicación'));
    assert.ok(screen.getAllByText('Espuma poliuretano').length >= 1);
  } finally { cleanup(); }
});
