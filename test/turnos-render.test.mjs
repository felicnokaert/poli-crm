// 11/12: calendario de turnos (Mostrador y Producción) y la pestaña Calendario de Producción en modo prueba.
import "./setup-dom.mjs"; // arma el DOM (jsdom) también si se corre este archivo solo: node --test <archivo>
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { render, cleanup, waitFor, fireEvent } from '@testing-library/react';
import { loadJsxModule } from './helpers/load-jsx.mjs';

afterEach(() => { cleanup(); try { localStorage.clear(); } catch { /* sin almacenamiento */ } });
const button = (container, text) => [...container.querySelectorAll('button')].find((node) => node.textContent.includes(text));

test('Producción → Calendario muestra los trabajos y «Ver en el tablero» vuelve al tablero', async () => {
  const { Produccion } = await loadJsxModule('src/Produccion.jsx');
  const { container } = render(React.createElement(Produccion, { supabase: null, email: 'ana@grupopoliplast.com.ar', isAdmin: true }));
  await waitFor(() => assert.ok(container.querySelector('.prod-card')));
  fireEvent.click(button(container, 'Calendario'));
  await waitFor(() => assert.ok(container.querySelector('.turnos-month')));
  fireEvent.click(button(container, 'Lista'));
  await waitFor(() => assert.ok(container.querySelector('.turno-card')));
  fireEvent.click(button(container, 'Ver en el tablero'));
  await waitFor(() => assert.ok(container.querySelector('.prod-detail')));
});

test('Turnos: el formulario llega completo desde un presupuesto y valida las fechas', async () => {
  const { default: TurnosCalendar } = await loadJsxModule('src/TurnosCalendar.jsx');
  const { mergeConfig } = await import('../src/produccion.mjs');
  let saved = null;
  const { container } = render(React.createElement(TurnosCalendar, {
    ordenes: [], plan: [], config: mergeConfig(null), today: '2026-12-14', canCreate: true, canEdit: true,
    draft: { tipo: 'carrozado', cliente: 'Lácteos Sur', vehiculo: 'Renault Kangoo' }, onCreate: async (row) => { saved = row; },
  }));
  assert.ok(container.querySelector('.turno-form'));
  fireEvent.click(button(container, 'Guardar turno'));
  await waitFor(() => assert.ok(container.querySelector('[role=alert]')));
  assert.match(container.querySelector('[role=alert]').textContent, /Falta el día/);
  const [inicio, fin] = container.querySelectorAll('input[type=date]');
  fireEvent.change(inicio, { target: { value: '2026-12-16' } });
  fireEvent.change(fin, { target: { value: '2026-12-30' } });
  fireEvent.click(button(container, 'Guardar turno'));
  await waitFor(() => assert.ok(saved));
  assert.equal(saved.cliente, 'Lácteos Sur');
  await waitFor(() => assert.ok(container.querySelector('.turnos-month')));
});
