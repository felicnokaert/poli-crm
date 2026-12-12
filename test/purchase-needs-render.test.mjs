// Compras → «Qué comprar» (7/12): la pantalla con datos de prueba, el porqué de una fila y la orden borrador.
import "./setup-dom.mjs"; // arma el DOM (jsdom) también si se corre este archivo solo: node --test <archivo>
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { render, cleanup, waitFor, fireEvent } from '@testing-library/react';
import { loadJsxModule } from './helpers/load-jsx.mjs';

afterEach(() => cleanup());

const today = new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10);
const before = (n) => new Date(Date.parse(`${today}T12:00:00Z`) - n * 86400000).toISOString().slice(0, 10);
const lines = [];
for (let d = 1; d <= 200; d += 1) lines.push({ codigo: 'RES-1', fecha: before(d), cantidad: 2, signo: 1, tipo: 'FCB' });

function fakeSupabase(tables, writes) {
  const builder = (table) => {
    const result = { data: tables[table] || [], error: null };
    const chain = new Proxy({}, {
      get(_, prop) {
        if (prop === 'then') return (resolve, reject) => Promise.resolve(result).then(resolve, reject);
        if (prop === 'single' || prop === 'maybeSingle') return () => Promise.resolve({ data: (result.data || [])[0] || null, error: null });
        if (prop === 'insert') return (row) => { writes.push([table, row]); return chain; };
        return () => chain;
      },
    });
    return chain;
  };
  return { from: builder };
}

test('Qué comprar: muestra lo urgente, explica el número y arma la orden borrador', async () => {
  const { default: PurchaseNeeds } = await loadJsxModule('src/PurchaseNeeds.jsx');
  const writes = [];
  const supabase = fakeSupabase({
    contabilium_items: lines,
    contabilium_ventas_por_codigo: [{ codigo: 'RES-1', nombre: 'Resina poliéster', rubro: 'Resinas' }],
    crm_system_status: [{ detail: { companies: { POLIPLAST: { at: today, items: { 'RES-1': { d: { vd: 10, mdq: 0 } } } } } } }],
    stock_sku_config: [{ sku: 'RES-1', unidades_por_caja: 20 }],
    produccion_ordenes: [],
    purchase_orders: [{ id: 'o1', number: 'OC-9' }],
    purchase_order_items: [{ id: 'i1' }],
  }, writes);
  let reloaded = 0;
  const ordersData = [{ orders: [], items: [], loading: false }, () => {}, async () => { reloaded += 1; }];
  const { container } = render(React.createElement(PurchaseNeeds, { supabase, ordersData, book: [] }));
  await waitFor(() => assert.ok(container.querySelector('.needs-group')), { timeout: 15000 });
  assert.match(container.textContent, /Se acaba antes de que llegue/);
  assert.match(container.querySelector('.needs-group h3').textContent, /Sin proveedor asignado/);
  fireEvent.click(container.querySelector('.needs-row'));
  assert.match(container.querySelector('.needs-why').textContent, /plazo 15 días/);
  const make = [...container.querySelectorAll('button')].find((node) => node.textContent.includes('Armar orden de compra borrador'));
  fireEvent.click(make);
  await waitFor(() => assert.match(container.textContent, /creada como BORRADOR/));
  const order = writes.find(([table]) => table === 'purchase_orders')[1];
  assert.equal(order.status, 'borrador');
  const item = writes.find(([table]) => table === 'purchase_order_items')[1];
  assert.equal(item.sku, 'RES-1');
  assert.equal(item.quantity % 20, 0);
  assert.equal(reloaded, 1);
});
