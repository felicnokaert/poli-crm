// 07/12 Academia → «Métricas del negocio»: tablero de tarjetas (número grande, estado, explicación plegada).
import "./setup-dom.mjs"; // arma el DOM (jsdom) también si se corre este archivo solo: node --test <archivo>
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { render, cleanup, waitFor, fireEvent } from "@testing-library/react";
import { loadJsxModule } from "./helpers/load-jsx.mjs";
import { kpiValues, kpiStatus } from "../src/metricas.mjs";

afterEach(cleanup);

function fakeSupabase(rows) {
  const query = { select: () => query, in: async () => ({ data: rows, error: null }) };
  return { from: () => query };
}

test("kpiStatus usa solo umbrales ya definidos y nunca inventa", () => {
  assert.equal(kpiStatus("tacos", { valor: 12 }), "bien");
  assert.equal(kpiStatus("tacos", { valor: 20 }), "mal");
  assert.equal(kpiStatus("dias_stock", { valor: 10 }), "mal");
  assert.equal(kpiStatus("dias_stock", { valor: 200 }), "atencion");
  assert.equal(kpiStatus("dias_stock", { valor: 60 }), "bien");
  assert.equal(kpiStatus("facturacion", { valor: 5000 }), null);
  assert.equal(kpiStatus("tacos", { valor: null }), null);
});

test("Métricas del negocio: número grande, estado, explicación plegada, sin dato al final y público objetivo", async () => {
  const { AcademyMetrics } = await loadJsxModule("src/AcademyMetrics.jsx");
  const values = kpiValues(["ventas"], { comps: [{ company: "P", id: 1, tipo: "FCA", fecha: "2026-12-01", cliente_id: "a", neto: 1000, moneda: "USD" }], clientes: [] }, "2026-12-07");
  values.canales = { tacos: { valor: 22, texto: "22 % (objetivo menos de 17 %)", fuente: "Product Ads", periodo: "30 días" } };
  const supabase = fakeSupabase([
    { key: "metricas-negocio", detail: { at: "2026-12-07T10:00:00Z", values } },
    { key: "publicos-objetivo", detail: { lines: [{ id: "resinplast", name: "Resinplast (resinas)", clientes: 3, usd12m: 900, ticket: 300, frecuencia: 1, zonas: [{ name: "Buenos Aires", n: 3 }], tamanos: [], empresas: [], ml: { publicaciones: 0 }, rubros: ["astillero"] }] } },
  ]);
  const view = render(React.createElement(AcademyMetrics, { supabase, isAdmin: false }));
  const root = view.container;
  await waitFor(() => assert.ok(root.textContent.includes("US$ 1.000")));
  assert.ok(root.querySelector(".mt-card.is-mal"), "TACoS 22 % por encima del 17 % queda en rojo");
  assert.ok(!root.textContent.includes("Cómo se calcula"), "la explicación arranca plegada");
  assert.ok(!root.textContent.includes("Rubros a buscar"), "el público objetivo arranca plegado");
  const missing = root.querySelector("details.mt-missing");
  assert.ok(missing && /métricas sin dato todavía/.test(missing.textContent));
  const btn = [...root.querySelectorAll(".mt-card-btn")].find((b) => b.textContent.includes("Facturación"));
  fireEvent.click(btn);
  assert.equal(btn.getAttribute("aria-expanded"), "true");
  assert.ok(root.textContent.includes("Cómo se calcula"));
  assert.ok(!root.querySelector("button.secondary"), "sin botón de actualizar para quien no es administrador");
  const linea = [...root.querySelectorAll(".mt-card-btn")].find((b) => b.textContent.includes("Resinplast"));
  fireEvent.click(linea);
  assert.ok(root.textContent.includes("Rubros a buscar"));
});
