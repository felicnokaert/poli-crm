// «Recomendado» (9/12): la tarjeta con la cantidad calculada, editable, y «Sumar» que no agrega nada solo.
import "./setup-dom.mjs"; // arma el DOM (jsdom) también si se corre este archivo solo: node --test <archivo>
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { render, cleanup, fireEvent, waitFor } from '@testing-library/react';
import { loadJsxModule } from './helpers/load-jsx.mjs';
import { recommendFor } from '../src/quote-recommend.mjs';

afterEach(() => { cleanup(); });

test('Recomendado: tambor de R-11 → acelerador y catalizador con cantidad; «Sumar» usa la cantidad editada', async () => {
  const { default: Recommended } = await loadJsxModule('src/Recommended.jsx');
  const items = recommendFor([{ sku: 'R-11', quantity: 220 }], [{ code: 'P1001', name: 'Pincel 2', ratio: 0.02, integer: true, bases: ['R-11'], times: 9 }]);
  const added = [];
  const { container } = render(React.createElement(Recommended, { items, onAdd: async (item, qty) => { added.push([item.sku, qty]); return true; } }));
  const text = container.textContent;
  assert.match(text, /Recomendado/);
  assert.match(text, /Acelerador 2%/);
  assert.match(text, /Catalizador MEK/);
  assert.match(text, /lo que se suele llevar/);
  assert.ok(!/veces/.test(text), 'no dice cuántas veces se compró junto');
  assert.equal(added.length, 0, 'no suma nada solo');
  const input = container.querySelector('input[aria-label="Cantidad de Catalizador MEK"]');
  assert.equal(input.value, '4,4');
  fireEvent.change(input, { target: { value: '5' } });
  const rows = [...container.querySelectorAll('.reco-row')];
  const mekRow = rows.find((row) => /Catalizador MEK/.test(row.textContent));
  fireEvent.click(mekRow.querySelector('button'));
  await waitFor(() => assert.deepEqual(added, [['1001-MEK', 5]]));
});
