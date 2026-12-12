// Producción (7/12): la pantalla en modo prueba (sin base) y con la base sin la migración.
import "./setup-dom.mjs"; // arma el DOM (jsdom) también si se corre este archivo solo: node --test <archivo>
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { render, cleanup, waitFor, fireEvent } from '@testing-library/react';
import { loadJsxModule } from './helpers/load-jsx.mjs';

afterEach(() => { cleanup(); try { localStorage.clear(); } catch { /* sin almacenamiento */ } });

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
  return { from: builder };
}

const button = (container, text) => [...container.querySelectorAll('button')].find((node) => node.textContent.includes(text));

test('Producción sin base: modo prueba con trabajos «ejemplo», detalle y receta', async () => {
  const { Produccion } = await loadJsxModule('src/Produccion.jsx');
  const { container } = render(React.createElement(Produccion, { supabase: null, email: 'ana@grupopoliplast.com.ar', isAdmin: true }));
  await waitFor(() => assert.ok(container.querySelector('.prod-card')));
  assert.match(container.querySelector('.prod-notice').textContent, /Modo prueba/);
  assert.ok(container.querySelectorAll('.prod-card').length >= 4);
  assert.ok([...container.querySelectorAll('.prod-card')].every((card) => /ejemplo/.test(card.textContent)));
  fireEvent.click(container.querySelector('.prod-card'));
  await waitFor(() => assert.ok(container.querySelector('.prod-detail')));
  assert.match(container.querySelector('.prod-message textarea').value, /Hola/);
  fireEvent.click(button(container, 'Nuevo trabajo'));
  await waitFor(() => assert.ok(container.querySelector('.prod-recipe')));
  assert.match(container.querySelector('.prod-recipe').textContent, /planchas/);
  // 9/12: «Nuevo trabajo» es un botón del Tablero (no una pestaña) y «Volver al tablero» vuelve a la lista.
  assert.ok(![...container.querySelectorAll('[role="tab"]')].some((tab) => /Nuevo trabajo/.test(tab.textContent)));
  assert.ok(!container.querySelector('.prod-card'));
  fireEvent.click(button(container, 'Volver al tablero'));
  await waitFor(() => assert.ok(container.querySelector('.prod-card')));
  fireEvent.click(button(container, 'Plan'));
  await waitFor(() => assert.ok(container.querySelector('.prod-sim')));
  fireEvent.click(button(container, 'Números'));
  await waitFor(() => assert.ok(container.querySelector('.prod-pareto')));
  fireEvent.click(button(container, 'Políticas'));
  await waitFor(() => assert.ok(container.querySelector('.prod-policy')));
  const precios = container.querySelector('[aria-label="Precios de los presupuestos de obra"]');
  assert.ok(precios);
  assert.match(precios.textContent, /Sprinter/);
  assert.equal(container.querySelector('input[aria-label="Precio de Renault Kangoo"]').value, '2989');
});

test('Producción con la base sin la migración: avisa y deja probar', async () => {
  const { Produccion } = await loadJsxModule('src/Produccion.jsx');
  const supabase = fakeSupabase({ produccion_ordenes: new Error('relation "public.produccion_ordenes" does not exist') });
  const { container } = render(React.createElement(Produccion, { supabase, email: 'ana@grupopoliplast.com.ar' }));
  await waitFor(() => assert.ok(container.querySelector('.prod-card')));
  assert.match(container.querySelector('.prod-notice').textContent, /Falta aplicar la migración \(pedir OK a Felipe\)/);
});

test('Producción en línea: lee trabajos y muestra el tablero', async () => {
  const { Produccion } = await loadJsxModule('src/Produccion.jsx');
  globalThis.fetch = async () => ({ ok: true, json: async () => ({ rate: 1000 }) });
  const supabase = fakeSupabase({
    produccion_ordenes: [{ id: 'o1', numero: 7, tipo: 'carrozado', cliente: 'Lácteos Sur', vehiculo: 'Renault Kangoo', tamano: 'chico', frio: 'fresco', estado: 'espera', kit: {}, created_at: '2026-12-01T10:00:00Z' }],
    produccion_eventos: [], crm_system_status: [], v_costo_sku: [], v_precio_minorista: [],
  });
  const { container } = render(React.createElement(Produccion, { supabase, email: 'ana@grupopoliplast.com.ar' }));
  await waitFor(() => assert.ok(container.querySelector('.prod-card')));
  assert.ok(!container.querySelector('.prod-notice'), 'en línea no muestra el aviso de prueba');
  assert.match(container.querySelector('.prod-card').textContent, /#7/);
  fireEvent.click(container.querySelector('.prod-card'));
  await waitFor(() => assert.ok(container.querySelector('.prod-kit')));
  const start = button(container, 'Arrancar');
  assert.ok(start.disabled, 'sin kit completo no arranca');
});
