import "./setup-dom.mjs"; // arma el DOM (jsdom) también si se corre este archivo solo: node --test <archivo>
import { test } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { render, cleanup, fireEvent } from '@testing-library/react';
import { loadJsxModule } from './helpers/load-jsx.mjs';

const { ContarBilletes, BilletesGuardados } = await loadJsxModule('src/CashCount.jsx');

function Prueba({ moneda, onTotal }) {
  const [conteo, setConteo] = React.useState({});
  return React.createElement(ContarBilletes, { moneda, conteo, onChange: (c) => { setConteo(c); onTotal(c); } });
}

test('Contar billetes: +, cantidad escrita, otros y monedas suman en vivo', () => {
  try {
    let ultimo = null;
    const { container } = render(React.createElement(Prueba, { moneda: 'ARS', onTotal: (c) => { ultimo = c; } }));
    const mas = container.querySelector('button[aria-label="Uno más de $ 20.000"]');
    fireEvent.click(mas); fireEvent.click(mas);
    fireEvent.change(container.querySelector('input[aria-label="Cantidad de billetes de $ 1.000"]'), { target: { value: '5' } });
    assert.match(container.querySelector('.billetes-total').textContent, /45\.000,00/);
    assert.ok(!container.querySelector('input[aria-label="Importe total en monedas"]'));
    fireEvent.click(container.querySelector('.billetes-otros-btn'));
    fireEvent.change(container.querySelector('input[aria-label="Importe total en monedas"]'), { target: { value: '250' } });
    assert.match(container.querySelector('.billetes-total').textContent, /45\.250,00/);
    fireEvent.click(container.querySelector('button[aria-label="Uno menos de $ 20.000"]'));
    assert.equal(ultimo[20000], 1);
  } finally { cleanup(); }
});

test('Contar billetes: dólares sin monedas y detalle de un cierre guardado', () => {
  try {
    const { container } = render(React.createElement(Prueba, { moneda: 'USD', onTotal: () => {} }));
    assert.equal(container.querySelectorAll('.billetes-fila').length, 6);
    assert.ok(!container.querySelector('.billetes-otros-btn'));
    cleanup();
    const g = render(React.createElement(BilletesGuardados, { billetes: { moneda: 'ARS', detalle: { 20000: 2 }, total: 40000 }, moneda: 'ARS' }));
    assert.match(g.container.textContent, /2 × \$ 20\.000/);
    cleanup();
    const vacio = render(React.createElement(BilletesGuardados, { billetes: null }));
    assert.equal(vacio.container.textContent, '');
  } finally { cleanup(); }
});
