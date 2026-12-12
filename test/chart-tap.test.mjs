import "./setup-dom.mjs"; // arma el DOM (jsdom) también si se corre este archivo solo: node --test <archivo>
import test from 'node:test';
import assert from 'node:assert/strict';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { loadJsxModule } from './helpers/load-jsx.mjs';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const { DailyChart } = await loadJsxModule('src/DailyChart.jsx');

test('gráfico por día: tocar una barra muestra su valor (y volver a tocarla no lo esconde)', async () => {
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  const days = [{ day: '2026-11-29', amount: 1000, orders: 2 }, { day: '2026-11-30', amount: 3000, orders: 5 }];
  await act(async () => { root.render(React.createElement(DailyChart, { days, metric: 'amount', currency: 'ARS' })); });
  const hits = host.querySelectorAll('.ml-chart-hit');
  await act(async () => { hits[0].dispatchEvent(new MouseEvent('click', { bubbles: true })); });
  assert.match(host.querySelector('.ml-chart-tip').textContent, /29\/11/);
  await act(async () => { hits[0].dispatchEvent(new MouseEvent('click', { bubbles: true })); });
  assert.ok(host.querySelector('.ml-chart-tip'));
  await act(async () => { root.unmount(); });
  host.remove();
});
