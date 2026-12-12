// 11/12: Cobros → «Recibos y diario»: cada recibo con su empresa, las facturas que cancela y sus pagos.
import "./setup-dom.mjs"; // arma el DOM (jsdom) también si se corre este archivo solo: node --test <archivo>
import { test } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { render, waitFor, cleanup } from '@testing-library/react';
import { loadJsxModule } from './helpers/load-jsx.mjs';

const { default: CobrosRecibos } = await loadJsxModule('src/CobrosRecibos.jsx');

function fakeClient(tables) {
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
    auth: { getUser: async () => ({ data: { user: { id: 'u1', email: 'nahuel@grupopoliplast.com.ar' } } }) },
    storage: { from: () => ({}) },
    schema: () => ({ from: chainFor, rpc: async () => ({ data: [], error: null }) }),
  };
}

test('Recibos y diario: empresa, cliente, facturas que cancela y la forma de pago con su Nº', async () => {
  const client = fakeClient({
    recibos: [{ id: 'r1', pago_id: 'p1', unidad_id: 'u-pp', estado: 'emitido', importe: 1500, moneda: 'ARS', nro_recibo: '0006-00001241', created_at: '2026-12-10T12:00:00Z', unidad: { codigo: 'POLIPLAST', nombre: 'Poliuretano y Plástico Proyectado SRL' }, cliente: { razon_social: 'Thorne SA', cuit: '30-1' }, envios: [] }],
    pagos: [{ id: 'p1', tipo: 'transferencia', referencia: '3410', importe: 1500, moneda: 'ARS', fecha_operacion: '2026-12-09', unidad_id: 'u-pp', comprobantes_cb: [11425], cheques: [] }],
    comprobantes_cache: [{ contabilium_id: 11425, unidad_id: 'u-pp', tipo: 'FCA', numero: '0006-00011425' }],
    unidades_negocio: [{ id: 'u-pp', codigo: 'POLIPLAST', nombre: 'Poliuretano y Plástico Proyectado SRL', tipo: 'emisora' }],
  });
  try {
    render(React.createElement(CobrosRecibos, { client }));
    await waitFor(() => assert.match(document.body.textContent, /FCA 0006-00011425/));
    const text = document.body.textContent;
    assert.match(text, /Recibo 0006-00001241/);
    assert.match(text, /Poliuretano y Plástico Proyectado SRL/);
    assert.match(text, /Thorne SA/);
    assert.match(text, /Transferencia Nº 3410/);
    assert.ok([...document.querySelectorAll('button')].some((b) => b.textContent === 'Editar número'));
    assert.ok([...document.querySelectorAll('summary')].some((s) => /Historial de cobros/.test(s.textContent)));
    assert.ok([...document.querySelectorAll('summary')].some((s) => /Diario contra la app/.test(s.textContent)));
  } finally { cleanup(); }
});
