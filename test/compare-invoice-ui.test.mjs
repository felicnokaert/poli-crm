import "./setup-dom.mjs"; // arma el DOM (jsdom) también si se corre este archivo solo: node --test <archivo>
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { render, screen, cleanup, waitFor } from '@testing-library/react';
import { loadJsxModule } from './helpers/load-jsx.mjs';

afterEach(cleanup);

function fakeSupabase() {
  const builder = { select: () => builder, eq: () => builder, limit: () => Promise.resolve({ data: [], error: null }) };
  return { from: () => builder };
}

test('Comparar con la factura: abre con el botón para elegir la factura y no cambia nada solo', async () => {
  const mod = await loadJsxModule('src/CompareInvoice.jsx');
  const order = { id: 'o1', supplier: 'Química Sur', currency: 'USD' };
  render(React.createElement(mod.default, { supabase: fakeSupabase(), order, items: [{ id: 'a', sku: 'X', name: 'Algo', quantity: 1 }], onItems: () => {}, onOrder: () => {}, onClose: () => {} }));
  await waitFor(() => assert.ok(screen.getByText('Elegir factura')));
  assert.ok(screen.getByText(/Nada cambia hasta que toques un botón/));
});
