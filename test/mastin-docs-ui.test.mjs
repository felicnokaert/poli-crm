// 9/12: MAS TIN → Armar remito y LP: elegir la factura 0003, «Armar remito» trae el próximo número, el transporte del
// pedido y el VPS como la planilla.
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { render, fireEvent, cleanup, waitFor } from "@testing-library/react";
import { loadJsxModule } from "./helpers/load-jsx.mjs";

afterEach(cleanup);

const tablas = {
  contabilium_comprobantes: [{ company: "POLIOCHO", id: 1, tipo: "FCA", numero: "0003-00001873", fecha: "2026-12-04", cliente: "ELIO OSVALDO ARAUJO", cliente_id: 10, neto: 2319, total: 2805.99, tc: 1645 }],
  contabilium_items: [{ comprobante_id: 1, codigo: "SP-618", nombre: "618 SP", cantidad: 220, neto: 1144 }, { comprobante_id: 1, codigo: "ISOPM", nombre: "ISO PM", cantidad: 250, neto: 1175 }],
  mastin_pedidos: [{ factura_id: 1, expreso: "Conte", entrega: "expreso" }],
  mastin_remitos: [],
  contabilium_clientes: [{ cuit: "20177185737", provincia: "San Juan", raw: {} }],
};
function fake() {
  const builder = (table) => {
    const data = tablas[table] || [];
    const q = { select: () => q, eq: () => q, like: () => q, gte: () => q, in: () => q, not: () => q, order: () => q, limit: () => q,
      maybeSingle: () => Promise.resolve({ data: table === "crm_system_status" ? { detail: { remito: { ultimo: "0002-00001460" } } } : data[0] || null, error: null }),
      then: (ok) => Promise.resolve({ data, error: null }).then(ok) };
    return q;
  };
  return { from: builder, storage: { from: () => ({ download: () => Promise.resolve({ data: null, error: {} }) }) } };
}

test("armar remito desde la factura 0003", async () => {
  const { default: MastinDocs } = await loadJsxModule("src/MastinDocs.jsx");
  const view = render(React.createElement(MastinDocs, { supabase: fake() }));
  await waitFor(() => assert.ok(view.container.querySelector(".mtd-fila")));
  fireEvent.click(view.container.querySelector(".mtd-fila input"));
  const boton = [...view.container.querySelectorAll("button")].find((b) => /Armar remito/.test(b.textContent));
  fireEvent.click(boton);
  await waitFor(() => assert.ok(view.container.querySelector(".mtd-armado")));
  const numero = view.container.querySelector(".mtd-armado input");
  assert.equal(numero.value, "0002-00001461");
  assert.match(view.container.querySelector(".mtd-armado").textContent, /3\.814\.755/);
  assert.match(view.container.querySelector(".mtd-armado").textContent, /Falta cargar el CAI/);
  assert.equal([...view.container.querySelectorAll(".mtd-armado input")].find((i) => i.value === "Conte")?.value, "Conte");
});
