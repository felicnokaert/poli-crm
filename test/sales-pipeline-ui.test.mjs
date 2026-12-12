import "./setup-dom.mjs"; // arma el DOM (jsdom) también si se corre este archivo solo: node --test <archivo>
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { render, cleanup, waitFor } from '@testing-library/react';
import { loadJsxModule } from './helpers/load-jsx.mjs';

afterEach(cleanup);

// Supabase de mentira: cada tabla devuelve sus filas; «oportunidades» puede no existir (modo automático).
function fakeSupabase(tables = {}, { missingManual = true } = {}) {
  const builder = (table) => {
    const result = () => {
      if (table === 'oportunidades' && missingManual) return { data: null, error: { code: 'PGRST205', message: 'Could not find the table public.oportunidades' } };
      return { data: tables[table] || [], error: null };
    };
    const b = {};
    for (const name of ['select', 'eq', 'in', 'gte', 'lt', 'lte', 'not', 'like', 'ilike', 'order', 'range', 'limit', 'or', 'neq', 'is']) b[name] = () => b;
    b.maybeSingle = () => Promise.resolve({ data: null, error: null });
    b.single = b.maybeSingle;
    b.upsert = () => Promise.resolve({ error: null });
    b.then = (resolve, reject) => Promise.resolve(result()).then(resolve, reject);
    return b;
  };
  return { from: (table) => builder(table), rpc: (name) => Promise.resolve({ data: name === 'poliplast_equipo_nombres' ? tables.team || [] : [], error: null }) };
}

const today = '2026-12-07';
const quotes = [
  { id: 'q1', quote_number: 'PA-1', owner_id: 'u1', client_name: 'Talleres Sur', client_cuit: '30712345678', status: 'enviada', created_at: '2026-11-20T12:00:00Z', updated_at: '2026-11-20T12:00:00Z', exchange_rate: 1000 },
  { id: 'q2', quote_number: 'PA-2', owner_id: 'u1', client_name: 'Náutica Norte', client_cuit: '', status: 'rechazada', created_at: '2026-10-01T12:00:00Z', updated_at: '2026-10-02T12:00:00Z', exchange_rate: 1000 },
];
const items = [{ quote_id: 'q1', quantity: 10, unit_amount: 121, currency: 'USD', vat_rate: 0.21, active: true }];

test('Embudo: tablero por etapa con totales, modo automático sin la tabla y Pareto de pérdidas', async () => {
  const mod = await loadJsxModule('src/SalesPipeline.jsx');
  const supabase = fakeSupabase({ sales_quotes: quotes, sales_quote_items: items, team: [{ user_id: 'u1', email: 'brenda@grupopoliplast.com.ar', full_name: 'Brenda' }] });
  const { container } = render(React.createElement(mod.default, { supabase, email: 'brenda@grupopoliplast.com.ar', userId: 'u1', today }));
  await waitFor(() => assert.ok(container.querySelector('.pipeline-board')));
  assert.equal(container.querySelectorAll('.pipeline-col').length, 5);
  assert.match(container.textContent, /Modo automático/);
  assert.match(container.textContent, /Talleres Sur/);
  assert.match(container.textContent, /Sin motivo cargado/);
  assert.ok(!container.querySelector('.pipeline-editor'), 'sin la tabla no hay editor');
});

test('Embudo: sin presupuestos explica cómo se llena', async () => {
  const mod = await loadJsxModule('src/SalesPipeline.jsx');
  const { container } = render(React.createElement(mod.default, { supabase: fakeSupabase({}), email: 'x@grupopoliplast.com.ar', userId: 'u9', today }));
  await waitFor(() => assert.match(container.textContent, /Todavía no hay presupuestos guardados/));
});
