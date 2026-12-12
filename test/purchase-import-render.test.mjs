// Compras → Importación (7/12): la pantalla con datos de prueba (completa sola la foto, la publicación y la fecha de
// ingreso por la orden recibida) y sumar un link de un competidor.
import "./setup-dom.mjs"; // arma el DOM (jsdom) también si se corre este archivo solo: node --test <archivo>
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { render, cleanup, waitFor, fireEvent } from '@testing-library/react';
import { loadJsxModule } from './helpers/load-jsx.mjs';

afterEach(() => cleanup());

function fakeSupabase(tables) {
  const builder = (table) => {
    const result = { data: tables[table] || [], error: null };
    const chain = new Proxy({}, {
      get(_, prop) {
        if (prop === 'then') return (resolve, reject) => Promise.resolve(result).then(resolve, reject);
        if (prop === 'single' || prop === 'maybeSingle') return () => Promise.resolve({ data: (result.data || [])[0] || null, error: null });
        return () => chain;
      },
    });
    return chain;
  };
  return { from: builder };
}

test('Importación: completa sola foto, publicación y fecha de ingreso; suma un link de otro vendedor', async () => {
  const { default: PurchaseImport } = await loadJsxModule('src/PurchaseImport.jsx');
  let items = [{ id: 'a', sku: 'PM253-2-1', name: '', status: 'solicitud', orderId: 'o1', createdAt: '2026-09-01T00:00:00Z' }];
  const calls = [];
  const fetcher = async (body) => {
    calls.push(body);
    if (body.op === 'save') items = [{ id: 'b', ...body.item, mlId: 'MLA1428753921', mlTitle: 'Rodillo puntas 5 cm', mlUrl: body.item.mlUrl, status: 'solicitud', createdAt: '2026-12-07T00:00:00Z' }, ...items];
    return new Response(JSON.stringify({ ok: true, items }), { status: 200 });
  };
  const supabase = fakeSupabase({
    catalog_variants: [{ sku: 'PM253-2-1', name: 'Canilla válvula tipo ardilla 2', product_id: 'p1' }],
    catalog_products: [{ id: 'p1', name: 'Canilla' }],
    catalog_product_photos: [{ product_id: 'p1', url: 'https://cat/f.jpg' }],
    ml_items: [{ id: 'MLA1', title: 'Canilla ardilla', permalink: 'https://ml/1', status: 'active', sold_quantity: 12, sku: 'PM253-2-1' }],
    purchase_order_events: [{ order_id: 'o1', kind: 'recibida', at: '2026-09-18T15:00:00Z', detail: { renglones: [{ sku: 'PM253-2-1', qty: 50 }] } }],
    contabilium_items: [], contabilium_ventas_por_codigo: [], crm_system_status: [], stock_sku_config: [], produccion_ordenes: [],
  });
  const ordersData = [{ orders: [{ id: 'o1', number: 'OC-7', status: 'recibida', supplier: 'China SA' }], items: [{ order_id: 'o1', sku: 'PM253-2-1', quantity: 50, received_qty: 50 }], loading: false }, () => {}, async () => {}];
  const { container } = render(React.createElement(PurchaseImport, { supabase, ordersData, fetcher }));
  // Ingresado no está entre las abiertas: se ve con el filtro «Todas».
  await waitFor(() => assert.ok(container.querySelector('.import-states button')), { timeout: 15000 });
  fireEvent.click([...container.querySelectorAll('.import-states button')].find((node) => node.textContent.startsWith('Todas')));
  await waitFor(() => assert.ok(container.querySelector('.import-row img')), { timeout: 15000 });
  const row = container.querySelector('.import-row');
  assert.equal(row.querySelector('img').getAttribute('src'), 'https://cat/f.jpg');
  assert.match(row.textContent, /Ingresó 18\/09\/2026/);
  assert.match(row.textContent, /OC-7/);
  assert.match(row.textContent, /Nuestra publicación/);
  const input = container.querySelector('input[aria-label="SKU, nombre o link de Mercado Libre"]');
  fireEvent.change(input, { target: { value: 'https://articulo.mercadolibre.com.ar/MLA-1428753921-rodillo-puntas-5-cm-_JM' } });
  assert.match(container.querySelector('.import-add-hint').textContent, /Rodillo puntas 5 cm/);
  fireEvent.submit(container.querySelector('.import-add'));
  await waitFor(() => assert.ok(calls.some((call) => call.op === 'save')));
  assert.match(calls.find((call) => call.op === 'save').item.mlUrl, /MLA-1428753921/);
  await waitFor(() => assert.ok(container.textContent.includes('Publicación de otro vendedor')));
});
