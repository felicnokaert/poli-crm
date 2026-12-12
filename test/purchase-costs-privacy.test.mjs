// 03/12 (seguridad, Felipe): los costos de las órdenes de compra solo los ve quien tiene permiso de costos.
import "./setup-dom.mjs"; // arma el DOM (jsdom) también si se corre este archivo solo: node --test <archivo>
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const { withCosts, listOrders, updateItem, addItem, canSeeCosts, receive } = await import('../src/purchase-store.js');
const { compareInvoice, differenceSummary } = await import('../src/purchase-match.mjs');

// Cliente de Supabase de mentira: tablas en memoria, permiso de costos y si existe la tabla nueva.
function fakeSupabase({ costos = false, costTable = true, items = [], costs = [] } = {}) {
  const calls = [];
  const tables = {
    purchase_orders: [{ id: 'o1', updated_at: '2026-12-03', supplier: 'Proveedor' }],
    purchase_order_items: items,
    purchase_order_item_costs: costs,
  };
  const from = (table) => {
    const state = { table, filters: [] };
    const result = () => {
      if (table === 'purchase_order_item_costs' && !costTable) return { data: null, error: { code: 'PGRST205', message: 'Could not find the table public.purchase_order_item_costs in the schema cache' } };
      if (table === 'purchase_order_item_costs' && !costos) return { data: [], error: null };
      return { data: tables[table], error: null };
    };
    const q = {
      select() { return q; }, order() { return q; }, limit() { return q; }, in() { return q; }, eq(...args) { state.filters.push(args); return q; },
      insert(row) { calls.push(['insert', table, row]); state.row = { id: 'nuevo', ...row, unit_cost: costTable ? null : row.unit_cost }; return q; },
      update(row) { calls.push(['update', table, row]); state.row = { id: 'i1', sku: 'A', quantity: 1, ...row, unit_cost: costTable ? null : row.unit_cost ?? null }; return q; },
      delete() { calls.push(['delete', table]); return q; },
      upsert(row) { calls.push(['upsert', table, row]); return Promise.resolve({ error: null }); },
      single() { return Promise.resolve({ data: state.row, error: null }); },
      then(resolve, reject) { return Promise.resolve(result()).then(resolve, reject); },
    };
    return q;
  };
  return { calls, from, rpc: async (name) => ({ data: name === 'is_poliplast_costos' ? costos : null, error: null }) };
}

test('sin permiso de costos: ningún renglón llega con costo (antes y después de la migración)', async () => {
  const items = [{ id: 'i1', order_id: 'o1', sku: 'A', quantity: 2, unit_cost: 500 }];
  for (const costTable of [false, true]) {
    const data = await listOrders(fakeSupabase({ costos: false, costTable, items }));
    assert.equal(data.costsVisible, false);
    assert.equal(data.items[0].unit_cost, null);
  }
});

test('con permiso: el costo sale de la tabla nueva; sin la tabla, de la columna vieja', async () => {
  const items = [{ id: 'i1', order_id: 'o1', sku: 'A', quantity: 2, unit_cost: null }];
  const after = await listOrders(fakeSupabase({ costos: true, items, costs: [{ item_id: 'i1', unit_cost: 700 }] }));
  assert.equal(after.costsVisible, true);
  assert.equal(after.items[0].unit_cost, 700);
  const before = await listOrders(fakeSupabase({ costos: true, costTable: false, items: [{ ...items[0], unit_cost: 650 }] }));
  assert.equal(before.items[0].unit_cost, 650);
});

test('sin rpc o con error: se asume que NO ve costos', async () => {
  assert.equal(await canSeeCosts({}), false);
  assert.equal(await canSeeCosts({ rpc: async () => ({ data: null, error: { message: 'x' } }) }), false);
  assert.equal(await canSeeCosts({ rpc: async () => { throw new Error('red'); } }), false);
  assert.deepEqual(withCosts([{ id: 'a', unit_cost: 3 }], { visible: false }), [{ id: 'a', unit_cost: null }]);
});

test('cambiar la cantidad no borra el costo que se está mostrando; borrar el costo limpia la tabla nueva', async () => {
  const supabase = fakeSupabase({ costos: true });
  const row = await updateItem(supabase, 'i1', { quantity: 5 });
  assert.equal('unit_cost' in row, false, 'no pisa el costo del renglón en pantalla');
  assert.equal({ id: 'i1', unit_cost: 900, ...row }.unit_cost, 900);
  const cleared = await updateItem(supabase, 'i1', { unit_cost: '' });
  assert.equal(cleared.unit_cost, null);
  assert.ok(supabase.calls.some(([kind, table]) => kind === 'delete' && table === 'purchase_order_item_costs'));
  const added = await addItem(supabase, 'o1', { sku: 'B', quantity: 1, unit_cost: 120 });
  assert.equal(added.unit_cost, 120, 'lo recién cargado conserva el costo para quien lo cargó');
});

test('recibir sin permiso: el historial no guarda el valor del costo', async () => {
  const calls = [];
  const chain = (table) => {
    const q = {
      update(row) { calls.push(['update', table, row]); return q; },
      upsert(row) { calls.push(['upsert', table, row]); return Promise.resolve({ error: table === 'product_costs' ? { message: 'new row violates row-level security policy' } : null }); },
      insert(row) { calls.push(['insert', table, row]); return Promise.resolve({ error: null }); },
      eq() { return q; }, select() { return q; },
      single() { return Promise.resolve({ data: table === 'purchase_orders' ? { id: 'o2', status: 'recibida' } : { id: 'i2', sku: 'BL-20', quantity: 10, received_qty: 10, unit_cost: null }, error: null }); },
    };
    return q;
  };
  const item = { id: 'i2', sku: 'BL-20', name: 'Balde', quantity: 10, received_qty: 0, unit_cost: 1234.5 };
  const result = await receive({ from: chain, rpc: async () => ({ data: [{ id: 'i2', sku: 'BL-20', quantity: 10, received_qty: 10, unit_cost: null }], error: null }) }, { id: 'o2', is_test: false, depot: 'otro', currency: 'ARS' }, [item], [{ item, qty: 10 }], [], 'Nahuel');
  assert.equal(result.items[0].unit_cost, 1234.5, 'el renglón conserva su costo aunque la base lo devuelva vacío');
  const evento = JSON.stringify(calls.filter(([kind, table]) => kind === 'insert' && table === 'purchase_order_events'));
  assert.ok(evento.includes('costos_pendientes'));
  assert.equal(evento.includes('1234'), false);
});

test('comparar con la factura: el resumen del historial no lleva costos', () => {
  const order = { supplier: 'Química Sur', currency: 'USD' };
  const items = [{ id: 'x', sku: 'A', name: 'Poliol', quantity: 10, unit_cost: 100 }];
  const result = compareInvoice(order, items, { supplier: 'Química Sur', currency: 'USD', items: [{ sku: 'A', name: 'Poliol', quantity: 10, unit_cost: 130 }] });
  const summary = differenceSummary(result).join(' ');
  assert.match(summary, /costo distinto/);
  assert.equal(/100|130/.test(summary), false);
});

test('migración de costos: tablas con RLS de costos, desvío de la columna vieja y se puede correr dos veces', () => {
  const sql = readFileSync(new URL('../supabase/migrations/20261203_costos_ordenes_y_ml.sql', import.meta.url), 'utf8').split('\n').filter((line) => !line.trim().startsWith('--')).join('\n');
  for (const table of ['purchase_order_item_costs', 'ml_item_costs']) {
    assert.match(sql, new RegExp(`create table if not exists public\\.${table}`));
    assert.match(sql, new RegExp(`alter table public\\.${table} enable row level security`));
  }
  assert.equal((sql.match(/using \(\(select public\.is_poliplast_costos\(\)\)\)/g) || []).length >= 4, true);
  assert.doesNotMatch(sql, /is_poliplast_oficina/);
  assert.match(sql, /drop trigger if exists purchase_item_cost_divert/);
  assert.match(sql, /drop trigger if exists ml_item_cost_divert/);
  assert.match(sql, /on conflict \(item_id\) do nothing/);
  assert.doesNotMatch(sql, /\bdelete from\b|\bdrop table\b|\btruncate\b/i);
});

test('pantalla de Compras: sin permiso no aparece la columna de costo ni el total; con permiso, sí', async () => {
  const React = (await import('react')).default;
  const { render, cleanup, fireEvent } = await import('@testing-library/react');
  const { loadJsxModule } = await import('./helpers/load-jsx.mjs');
  const { default: PurchaseOrders } = await loadJsxModule('src/PurchaseOrders.jsx');
  const order = { id: 'o1', number: 'OC-1', supplier: 'Química Sur', status: 'pedida', depot: 'vd', currency: 'USD', updated_at: '2026-12-03' };
  const item = { id: 'i1', order_id: 'o1', sku: 'BL-20', name: 'Balde', quantity: 3, unit: 'unidad', received_qty: 0, unit_cost: 250 };
  const supabase = { from: () => { const q = { select: () => q, eq: () => q, order: () => q, limit: () => Promise.resolve({ data: [], error: null }) }; return q; } };
  for (const costsVisible of [false, true]) {
    const state = { orders: [order], items: [costsVisible ? item : { ...item, unit_cost: null }], costsVisible, loading: false, error: '' };
    const view = render(React.createElement(PurchaseOrders, { supabase, who: 'Prueba', data: [state, () => {}, () => {}] }));
    fireEvent.click(view.container.querySelector('.purchase-row'));
    const text = view.container.textContent;
    assert.equal(text.includes('Costo c/u'), costsVisible, `columna de costo con costsVisible=${costsVisible}`);
    assert.equal(/Total\s/.test(text), costsVisible, `total con costsVisible=${costsVisible}`);
    cleanup();
  }
});
