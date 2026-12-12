import "./setup-dom.mjs"; // arma el DOM (jsdom) también si se corre este archivo solo: node --test <archivo>
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadJsxModule } from './helpers/load-jsx.mjs';

test('Inicio · Logística de hoy: mismo encabezado que las otras tarjetas, accesos según módulos y navega', async () => {
  const React = (await import('react')).default;
  const { render, cleanup, fireEvent } = await import('@testing-library/react');
  const { LogisticsCard } = await loadJsxModule('src/Dashboard.jsx');
  const navs = [];
  render(React.createElement(LogisticsCard, { onNavigate: (v) => navs.push(v), allows: (m) => m !== 'dosificado' }));
  const card = document.querySelector('.logistics-card');
  assert.ok(card.querySelector('.panel-head .eyebrow').textContent.includes('Logística de hoy'));
  const tiles = [...card.querySelectorAll('.logistics-tile')];
  assert.deepEqual(tiles.map((t) => t.querySelector('strong').textContent), ['Entregas', 'Etiquetas', 'Stock', 'Conteo']);
  assert.ok(card.querySelector('.logistics-tiles.count-4'));
  assert.ok(tiles.every((t) => t.getAttribute('type') === 'button'));
  fireEvent.click(tiles[1]);
  assert.deepEqual(navs, ['etiquetas']);
  cleanup();
});
