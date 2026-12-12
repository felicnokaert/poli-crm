import "./setup-dom.mjs"; // arma el DOM (jsdom) también si se corre este archivo solo: node --test <archivo>
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { render, cleanup, waitFor, fireEvent } from '@testing-library/react';
import { loadJsxModule } from './helpers/load-jsx.mjs';

afterEach(cleanup);

// Base de mentira: cada tabla devuelve sus filas; los filtros no se aplican (alcanza para dibujar).
function fakeSupabase(tables) {
  const builder = (table) => {
    const rows = tables[table];
    const result = rows instanceof Error ? { data: null, error: rows } : { data: rows || [], error: null };
    const chain = new Proxy({}, {
      get(_, prop) {
        if (prop === 'then') return (resolve, reject) => Promise.resolve(result).then(resolve, reject);
        if (prop === 'single' || prop === 'maybeSingle') return () => Promise.resolve({ data: (result.data || [])[0] || null, error: result.error });
        return () => chain;
      },
    });
    return chain;
  };
  return { from: builder, schema: () => ({ from: () => builder('__none') }), storage: { from: () => ({}) } };
}

const today = new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10);
const thisMonth = today.slice(0, 7);

test('Gastos: lista del mes con «Sin comprobante» en rojo y el tablero', async () => {
  globalThis.fetch = async () => ({ ok: true, json: async () => ({ rate: 1000 }) });
  const { default: Gastos } = await loadJsxModule('src/Gastos.jsx');
  const supabase = fakeSupabase({
    gastos: [
      { id: 'a', fecha: `${thisMonth}-01`, empresa: 'POLIPLAST', categoria: 'luz', total: 12100, iva: 2100, moneda: 'ARS', tc: 1000, comprobante_path: '2026-12/x.jpg', comprobante_tipo: 'factura', cargado_por: 'ana@grupopoliplast.com.ar' },
      { id: 'b', fecha: `${thisMonth}-01`, empresa: 'COMARG', categoria: 'combustible', total: 5000, moneda: 'ARS', tc: 1000, deposito: 'Berazategui' },
    ],
    gasto_categorias: [],
  });
  const { container } = render(React.createElement(Gastos, { supabase, who: 'ana@grupopoliplast.com.ar', isAdmin: true }));
  await waitFor(() => assert.ok(container.querySelector('.gastos-table')));
  assert.equal(container.querySelectorAll('.gastos-table tbody tr').length, 2);
  assert.ok(container.textContent.includes('Sin comprobante'));
  assert.ok(container.textContent.includes('USD 15 sin IVA'));
  const tablero = [...container.querySelectorAll('button[role="tab"]')].find((button) => button.textContent === 'Tablero');
  fireEvent.click(tablero);
  await waitFor(() => assert.ok(container.querySelector('.gastos-meses')));
  assert.ok(container.textContent.includes('Combustible'));
  const cargar = [...container.querySelectorAll('button')].find((button) => button.textContent.includes('Cargar gasto'));
  fireEvent.click(cargar);
  await waitFor(() => assert.ok(container.querySelector('.gastos-form')));
});

test('Gastos: sin la tabla en la base avisa que falta la migración', async () => {
  globalThis.fetch = async () => ({ ok: false, json: async () => ({}) });
  const { default: Gastos } = await loadJsxModule('src/Gastos.jsx');
  const supabase = fakeSupabase({ gastos: new Error('relation "public.gastos" does not exist') });
  const { container } = render(React.createElement(Gastos, { supabase }));
  await waitFor(() => assert.ok(container.textContent.includes('20261202_gastos.sql')));
});

test('Gerencia → Canales (ventas y ganancia en una vista): dibuja canales y cuántos productos no tienen costo', async () => {
  globalThis.fetch = async () => ({ ok: true, json: async () => ({ rate: 1000 }) });
  const { GerenciaCanales } = await loadJsxModule('src/GerenciaCanales.jsx');
  const supabase = fakeSupabase({
    contabilium_comprobantes: [{ company: 'POLIPLAST', id: 1, tipo: 'FCA', numero: '0006-00000001', fecha: `${thisMonth}-01` }],
    contabilium_items: [
      { company: 'POLIPLAST', comprobante_id: 1, codigo: 'BL-10-1', nombre: 'Balde', signo: 1, cantidad: 10, neto_usd: 50 },
      { company: 'POLIPLAST', comprobante_id: 1, codigo: 'ZZ-1', nombre: 'Otro', signo: 1, cantidad: 1, neto_usd: 10 },
    ],
    v_costo_sku: [{ sku: 'BL-10-1', costo: 2, moneda: 'USD', fuente: 'contabilium' }],
  });
  const { container } = render(React.createElement(GerenciaCanales, { supabase, today }));
  await waitFor(() => assert.ok(container.textContent.includes('1 de 2')));
  assert.ok(container.textContent.includes('Directa'));
  assert.ok(container.textContent.includes('USD 30'));
});
