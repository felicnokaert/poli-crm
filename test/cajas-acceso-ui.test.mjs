// 06/12: Cobros → Cajas con acceso por caja (solo sus cajas, arranca en la predeterminada, sin crear/editar).
import "./setup-dom.mjs"; // arma el DOM (jsdom) también si se corre este archivo solo: node --test <archivo>
import { test } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { render, waitFor, cleanup } from '@testing-library/react';
import { loadJsxModule } from './helpers/load-jsx.mjs';

const { CobrosCajas } = await loadJsxModule('src/CobrosCajas.jsx');

function fakeClient(tables, mis) {
  const chainFor = (table) => {
    const chain = new Proxy({}, {
      get(_, prop) {
        if (prop === 'then') return (resolve) => resolve({ data: tables[table] || [], error: null, count: (tables[table] || []).length });
        return () => chain;
      },
    });
    return chain;
  };
  return {
    auth: { getUser: async () => ({ data: { user: { id: 'u1', email: 'ezequiel@grupopoliplast.com.ar' } } }) },
    schema: () => ({ from: chainFor, rpc: async (name) => ({ data: name === 'mis_cajas' ? mis : [], error: null }) }),
  };
}

const CAJAS = [
  { id: 'rp', nombre: 'Caja Resinplast MdP (pesos)', tipo: 'caja', moneda: 'ARS', activa: true, saldo_inicial: 0, grupo: 'mostrador' },
  { id: 'im', nombre: 'Caja Imperpur MdP', tipo: 'caja', moneda: 'ARS', activa: true, saldo_inicial: 0, grupo: 'mostrador' },
];

test('con solo cajas: sin «Nueva caja» ni «Editar», la predeterminada primero y abierta, «solo ver» marcado', async () => {
  const client = fakeClient({ cajas: CAJAS, saldos_cajas: [], movimientos_caja: [] }, [
    { caja_id: 'im', puede_mover: true, predeterminada: true, completo: false },
    { caja_id: 'rp', puede_mover: false, predeterminada: false, completo: false },
  ]);
  try {
    render(React.createElement(CobrosCajas, { client, soloCajas: true }));
    await waitFor(() => assert.match(document.body.textContent, /Tu caja/));
    const text = document.body.textContent;
    assert.ok(text.indexOf('Caja Imperpur MdP') < text.indexOf('Caja Resinplast MdP'), 'la predeterminada va primero');
    // 11/12: cada caja de efectivo en una tarjeta con su moneda adentro (el nombre va sin «(pesos)»).
    assert.ok(document.querySelectorAll('.cobros-caja-grupo').length >= 2);
    assert.match(text, /solo ver/);
    assert.doesNotMatch(text, /Nueva caja/);
    assert.ok(![...document.querySelectorAll('button')].some((b) => b.textContent === 'Editar'));
    // Arranca con los movimientos de la predeterminada abiertos (botón «Cerrar» en esa tarjeta).
    await waitFor(() => assert.ok([...document.querySelectorAll('button')].some((b) => b.textContent === 'Cerrar')));
  } finally { cleanup(); }
});
