// 11/12: MAS TIN → Facturas 0003 con resumen arriba, filtros y lista por mes (antes una lista larga).
import "./setup-dom.mjs"; // arma el DOM (jsdom) también si se corre este archivo solo: node --test <archivo>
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
    { company: "POLIOCHO", id: 3, tipo: "FCA", numero: "0003-00001862", fecha: "2026-11-20", cliente: "INGER SA", cliente_id: 12, neto: 1144, total: 1384, tc: 1645, vendedor: "20594" },
  ],
  contabilium_items: [{ comprobante_id: 1, codigo: "SP-618", cantidad: 220, neto: 1144 }, { comprobante_id: 1, codigo: "ISOPM", cantidad: 250, neto: 1175 }, { comprobante_id: 2, codigo: "SP-618", cantidad: 220, neto: 1144 }, { comprobante_id: 3, codigo: "SP-618", cantidad: 220, neto: 1144 }],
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

test("Facturas 0003: resumen arriba, de la más reciente a la más vieja y filtros de estado y fecha", async () => {
  const { MastinFacturas } = await loadJsxModule("src/MastinPedidos.jsx");
  const docs = { lps: [{ numero: "0002-00001211", facturas: [{ id: "2", numero: "0003-00001870" }] }] };
  const view = render(React.createElement(MastinFacturas, { supabase: fake(), docs }));
  await waitFor(() => assert.ok(view.container.querySelector(".mtf-tarjeta")));
  const c = view.container;
  const tarjetas = () => [...c.querySelectorAll(".mtf-tarjeta")].map((b) => b.textContent);
  const clientes = () => [...c.querySelectorAll(".mtf-fila strong")].map((s) => s.textContent);
  const meses = () => [...c.querySelectorAll(".mtf-mes h4")].map((h) => h.textContent);
  assert.deepEqual(tarjetas(), ["2Para hacer", "1Sin vendedor", "2Sin remito", "2Sin LP"]);
  // Para hacer: Gentili (diciembre) arriba de Inger (noviembre): la más reciente primero, también los meses.
  assert.deepEqual(clientes(), ["BRUNO GENTILI S. R. L.", "INGER SA"]);
  assert.match(meses()[0], /Diciembre 2026/);
  assert.match(meses()[1], /Noviembre 2026/);
  const filas = c.querySelectorAll(".mtf-fila");
  assert.match(filas[0].textContent, /Falta vendedor/);
  assert.match(filas[0].textContent, /470 kg/);
  assert.match(c.textContent, /1 completas/);
  // Desplegable de meses con los que hay.
  const selMes = c.querySelector('select[aria-label="Mes de la factura"]');
  assert.deepEqual([...selMes.options].map((o) => o.textContent), ["Todos los meses", "Diciembre 2026 (1)", "Noviembre 2026 (2)"]);
  // Mes noviembre: el resumen respeta el período y la lista también.
  fireEvent.change(selMes, { target: { value: "2026-11" } });
  assert.deepEqual(tarjetas(), ["1Para hacer", "0Sin vendedor", "1Sin remito", "1Sin LP"]);
  assert.deepEqual(clientes(), ["INGER SA"]);
  assert.match(c.querySelector(".mtf-activos").textContent, /1 factura · Noviembre 2026/);
  // Todas en noviembre: Coria (28/11) arriba de Inger (20/11).
  fireEvent.change(c.querySelector(".mtf-barra select"), { target: { value: "todas" } });
  assert.deepEqual(clientes(), ["CORIA POWER", "INGER SA"]);
  // Se combina con desde/hasta.
  fireEvent.change(c.querySelector('input[aria-label="Hasta la fecha"]'), { target: { value: "2026-11-25" } });
  assert.deepEqual(clientes(), ["INGER SA"]);
  // Limpiar filtros vuelve a «Para hacer» con todo el período.
  fireEvent.click([...c.querySelectorAll("button")].find((b) => b.textContent === "Limpiar filtros"));
  assert.deepEqual(clientes(), ["BRUNO GENTILI S. R. L.", "INGER SA"]);
  assert.equal(selMes.value, "");
  assert.ok(!c.querySelector(".mtf-activos"));
  // Desde 01/12: solo Gentili; el resumen cuenta solo diciembre.
  fireEvent.change(c.querySelector('input[aria-label="Desde la fecha"]'), { target: { value: "2026-12-01" } });
  assert.deepEqual(tarjetas(), ["1Para hacer", "1Sin vendedor", "1Sin remito", "1Sin LP"]);
  assert.deepEqual(clientes(), ["BRUNO GENTILI S. R. L."]);
  // Completas: la de Coria, con remito y LP (fuera del período de diciembre no aparece).
  fireEvent.change(c.querySelector('input[aria-label="Desde la fecha"]'), { target: { value: "" } });
  fireEvent.change(c.querySelector(".mtf-barra select"), { target: { value: "completas" } });
  const completa = c.querySelector(".mtf-fila");
  assert.match(completa.textContent, /CORIA POWER/);
  assert.match(completa.textContent, /Remito 1456/);
  assert.match(completa.textContent, /LP 1211/);
  assert.match(completa.textContent, /Juan/);
});
