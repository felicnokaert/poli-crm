import "./setup-dom.mjs"; // arma el DOM (jsdom) también si se corre este archivo solo: node --test <archivo>
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { render, cleanup, fireEvent } from '@testing-library/react';
import { loadJsxModule } from './helpers/load-jsx.mjs';

afterEach(cleanup);

test('3/12: cantidad con decimales — se puede escribir 0,5 sin que salte a 1 ni se borre el renglón', async () => {
  const { default: QtyInput, parseQty } = await loadJsxModule('src/QtyInput.jsx');
  assert.equal(parseQty('0,5'), 0.5);
  assert.equal(parseQty('1.25'), 1.25);
  assert.equal(parseQty(''), NaN);
  assert.equal(parseQty('abc'), NaN);
  const seen = [];
  const { container } = render(React.createElement(QtyInput, { value: 1, 'aria-label': 'Cantidad', onChange: (qty) => seen.push(qty) }));
  const input = container.querySelector('input');
  fireEvent.change(input, { target: { value: '0' } });
  assert.equal(input.value, '0'); // queda lo escrito
  fireEvent.change(input, { target: { value: '0,' } });
  fireEvent.change(input, { target: { value: '0,5' } });
  assert.deepEqual(seen, [0.5]); // solo avisa cantidades válidas
  fireEvent.change(input, { target: { value: '' } });
  fireEvent.blur(input);
  assert.equal(input.value, '1'); // vacío al salir: vuelve a la cantidad que tenía
});
