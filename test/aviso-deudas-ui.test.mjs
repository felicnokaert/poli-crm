// 04/12 · Las pantallas del aviso quincenal se arman sin romperse (render en el servidor, sin llamadas).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { loadJsxModule } from './helpers/load-jsx.mjs';

test('«¿Por qué no pagó?» muestra los motivos y el último elegido', async () => {
  const { AvisoChip, AvisoMotivo } = await loadJsxModule('src/AvisoMotivo.jsx');
  const html = renderToStaticMarkup(createElement(AvisoMotivo, { row: { key: 'POLIPLAST|10', cliente: 'Uno', company: 'POLIPLAST' }, answer: { reason: 'promesa', date: '2026-12-10', note: 'jueves', at: '2026-12-04T12:00:00Z' } }));
  for (const text of ['¿Por qué no pagó?', 'Sin fondos', 'Pagó y falta el comprobante', 'Espera una nota de crédito', 'Disputa o reclamo', 'Promesa de pago', 'Otro', 'paga el 10/12/2026']) assert.ok(html.includes(text), text);
  assert.match(renderToStaticMarkup(createElement(AvisoChip, { answer: { reason: 'sin_fondos' } })), /Motivo: Sin fondos/);
  assert.equal(renderToStaticMarkup(createElement(AvisoChip, { answer: null })), '');
});
