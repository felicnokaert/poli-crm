// 11/12: MAS TIN → Facturas 0003 con resumen arriba, filtros y lista por mes (antes una lista larga).
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { render, fireEvent, cleanup, waitFor } from "@testing-library/react";
import { loadJsxModule } from "./helpers/load-jsx.mjs";

afterEach(cleanup);

const tablas = {
  contabilium_comprobantes: [
    { company: "POLIOCHO", id: 1, tipo: "FCA", numero: "0003-00001880", fecha: "2026-12-10", cliente: "BRUNO GENTILI S. R. L.", cliente_id: 10, neto: 2319, total: 2805.99, tc: 1655, vendedor: "18003" },
    { company: "POLIOCHO", id: 2, tipo: "FCA", numero: "0003-00001870", fecha: "2026-11-28", cliente: "CORIA POWER", cliente_id: 11, neto: 1144, total: 1384, tc: 1645, vendedor: "20594" },
  ],
  contabilium_items: [{ comprobante_id: 1, codigo: "SP-618", cantidad: 220, neto: 1144 }, { comprobante_id: 1, codigo: "ISOPM", cantidad: 250, neto: 1175 }, { comprobante_id: 2, codigo: "SP-618", cantidad: 220, neto: 1144 }],
  mastin_pedidos: [],
  mastin_remitos: [{ numero: "0002-00001456", sistemas: "220 SP-618\nFactura 0003-00001870" }],
  comprobante_vendedor: [],
};

function fake() {
  const builder = (table) => {
    const data = tablas[table] || [];
    const q = { select: () => q, eq: () => q, like: () => q, gte: () => q, in: () => q, order: () => q, limit: () => q, then: (ok) => Promise.resolve({ data, error: null }).then(ok) };
    return q;
  };
  return { from: builder, rpc: () => Promise.resolve({ error: null }) };
}

test("Facturas 0003: resumen arriba, lo pendiente por mes y filtros", async () => {
  const { MastinFacturas } = await loadJsxModule("src/MastinPedidos.jsx");
  const docs = { lps: [{ numero: "0002-00001211", facturas: [{ id: "2", numero: "0003-00001870" }] }] };
  const view = render(React.createElement(MastinFacturas, { supabase: fake(), docs }));
  await waitFor(() => assert.ok(view.container.querySelector(".mtf-tarjeta")));
  const tarjetas = [...view.container.querySelectorAll(".mtf-tarjeta")].map((b) => b.textContent);
  assert.deepEqual(tarjetas, ["1Para hacer", "1Sin vendedor", "1Sin remito", "1Sin LP"]);
  // Para hacer: solo la de Gentili, en Diciembre 2026, con lo que le falta.
  const filas = view.container.querySelectorAll(".mtf-fila");
  assert.equal(filas.length, 1);
  assert.match(filas[0].textContent, /BRUNO GENTILI/);
  assert.match(filas[0].textContent, /Falta vendedor/);
  assert.match(filas[0].textContent, /470 kg/);
  assert.match(view.container.querySelector(".mtf-mes h4").textContent, /Diciembre 2026/);
  assert.match(view.container.textContent, /1 completas/);
  // Completas: la de Coria, con remito y LP.
  fireEvent.change(view.container.querySelector(".mtf-barra select"), { target: { value: "completas" } });
  const completa = view.container.querySelector(".mtf-fila");
  assert.match(completa.textContent, /CORIA POWER/);
  assert.match(completa.textContent, /Remito 1456/);
  assert.match(completa.textContent, /LP 1211/);
  assert.match(completa.textContent, /Juan/);
});
