// Compras → «Subir comprobante de compra»: se dibuja, lee un ticket de nafta (IA simulada) y propone guardarlo como
// gasto de combustible, sin guardar nada hasta «Confirmar».
import "./setup-dom.mjs"; // arma el DOM (jsdom) también si se corre este archivo solo: node --test <archivo>
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { render, cleanup, waitFor, fireEvent } from '@testing-library/react';
import { loadJsxModule } from './helpers/load-jsx.mjs';

afterEach(cleanup);

function fakeSupabase(tables, writes) {
  const builder = (table) => {
    const rows = tables[table];
    const result = { data: rows || [], error: null };
    const chain = new Proxy({}, {
      get(_, prop) {
        if (prop === 'then') return (resolve, reject) => Promise.resolve(result).then(resolve, reject);
        if (prop === 'single' || prop === 'maybeSingle') return () => Promise.resolve({ data: (result.data || [])[0] || null, error: null });
        if (prop === 'insert' || prop === 'upsert' || prop === 'update' || prop === 'delete') return (row) => { writes.push([prop, table, row]); return chain; };
        return () => chain;
      },
    });
    return chain;
  };
  return { from: builder, rpc: async () => ({ data: null, error: null }), schema: () => ({ from: () => builder('__none') }), storage: { from: () => ({ upload: async () => { writes.push(['upload']); return { error: null }; } }) }, auth: { getSession: async () => ({ data: { session: { user: { email: 'diego@grupopoliplast.com.ar' } } } }) } };
}

test('un ticket de nafta se propone como gasto de combustible y no guarda nada solo', async () => {
  globalThis.fetch = async (url) => {
    if (String(url).includes('/api/dolar')) return { ok: true, status: 200, json: async () => ({ rate: 1000 }) };
    return { ok: true, status: 200, json: async () => ({ ok: true, reading: { kind: 'ticket', supplier: 'YPF', cuit: '30546689979', number: 'B 0012-00004567', date: '2026-12-05', currency: 'ARS', total: 45000, items: [{ name: 'Nafta Infinia 40 L', quantity: 40 }], taxes: {}, ivaRates: [], clase: '', rubro: '', letter: 'B' } }) };
  };
  const { default: PurchaseVoucher } = await loadJsxModule('src/PurchaseVoucher.jsx');
  const writes = [];
  const supabase = fakeSupabase({ gasto_categorias: [], supplier_profiles: [] }, writes);
  const data = [{ orders: [], items: [], costsVisible: false }, () => {}, () => {}];
  const { container } = render(React.createElement(PurchaseVoucher, { supabase, who: 'Diego', data, onClose: () => {} }));
  assert.ok(container.textContent.includes('Subir comprobante de compra'));
  const input = container.querySelector('input[type="file"]');
  assert.ok(input.multiple, 'se pueden elegir varios');
  assert.equal(input.hasAttribute('capture'), false, 'sin capture: el celular ofrece Cámara o Archivos');
  const DomFile = container.ownerDocument.defaultView.File;
  const file = new DomFile(['%PDF-1.4 ticket'], 'ticket.pdf', { type: 'application/pdf' });
  fireEvent.change(input, { target: { files: [file] } });
  await waitFor(() => assert.ok(container.querySelector('.purchase-voucher-card [aria-checked="true"]') && container.querySelector('.purchase-voucher-card select')));
  const selected = [...container.querySelectorAll('[role="radio"]')].find((button) => button.getAttribute('aria-checked') === 'true');
  assert.equal(selected.textContent, 'Gasto');
  assert.equal(container.querySelector('.purchase-voucher-card select').value, 'combustible');
  assert.ok(container.textContent.includes('Proveedor nuevo'));
  assert.ok(container.textContent.includes('Confirmar: guardar el gasto'));
  assert.equal(writes.filter(([kind]) => kind !== 'select').length, 0, 'nada se guarda sin Confirmar');
});
