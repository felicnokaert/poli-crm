// 07/12 · Cobros → MASTIN y SERCOB → SERCOB: cuenta de tercero con comisión y «SERCOB trajo efectivo» a una caja.
import "./setup-dom.mjs"; // arma el DOM (jsdom) también si se corre este archivo solo: node --test <archivo>
import { test } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { render, waitFor, cleanup, fireEvent, screen } from '@testing-library/react';
import { loadJsxModule } from './helpers/load-jsx.mjs';

const { default: CobrosTerceros } = await loadJsxModule('src/CobrosTerceros.jsx');

function fakeClient(tables) {
  const calls = [];
  const chainFor = (table) => {
    const q = { table, ops: [] };
    const chain = new Proxy({}, {
      get(_, prop) {
        if (prop === 'then') { calls.push(q); const insert = q.ops.some(([n]) => n === 'insert' || n === 'update'); return (resolve) => resolve({ data: insert ? null : tables[table] || [], error: null }); }
        return (...args) => { q.ops.push([prop, ...args]); return chain; };
      },
    });
    return chain;
  };
  return {
    calls,
    auth: { getUser: async () => ({ data: { user: { id: 'u1', email: 'juanmanuel@grupopoliplast.com.ar' } } }) },
    schema: () => ({ from: chainFor, rpc: async () => ({ data: [], error: null }) }),
  };
}

test('SERCOB: muestra cobrado, comisión, nos debe y anota el efectivo en la caja elegida', async () => {
  const client = fakeClient({
    pagos: [{ id: 'p1', estado: 'confirmado', fecha_operacion: '2026-12-01', importe: 1000000, moneda: 'ARS', sercob_estado: null, sercob_pagado: 0 }],
    terceros_comisiones: [{ tercero: 'SERCOB', pct: 5, desde: '2026-01-01' }],
    cajas: [{ id: 'cj', nombre: 'Caja chica VD', moneda: 'ARS', activa: true }, { id: 'cu', nombre: 'Caja USD', moneda: 'USD', activa: true }],
    saldos_cajas: [],
  });
  try {
    render(React.createElement(CobrosTerceros, { client }));
    fireEvent.click(screen.getByRole('tab', { name: 'SERCOB' }));
    await waitFor(() => assert.match(document.body.textContent, /SERCOB nos debe\$\s?950\.000/));
    assert.match(document.body.textContent, /Hoy: 5 %/);
    const select = await waitFor(() => { const s = [...document.querySelectorAll('select')].find((n) => /Elegí la caja/.test(n.textContent)); assert.ok(s); return s; });
    assert.ok(!/Caja USD/.test(select.textContent), 'solo cajas en pesos');
    fireEvent.change(screen.getByLabelText('Cuánto'), { target: { value: '500000' } });
    fireEvent.change(select, { target: { value: 'cj' } });
    fireEvent.click(screen.getByRole('button', { name: 'Anotar efectivo de SERCOB' }));
    await waitFor(() => assert.match(document.body.textContent, /Entró a Caja chica VD y se aplicó a 1 cobro/));
    const mov = client.calls.find((q) => q.table === 'movimientos_caja' && q.ops.some(([n]) => n === 'insert'));
    const row = mov.ops.find(([n]) => n === 'insert')[1];
    assert.equal(row.caja_id, 'cj');
    assert.equal(row.importe, 500000);
    assert.equal(row.contraparte, 'SERCOB');
  } finally { cleanup(); }
});
