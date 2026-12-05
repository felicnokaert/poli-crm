// 07/12 Academia → «Métricas del negocio»: muestra el valor de hoy, las definiciones y el público objetivo.
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { render, cleanup, waitFor, fireEvent } from "@testing-library/react";
import { loadJsxModule } from "./helpers/load-jsx.mjs";
import { kpiValues } from "../src/metricas.mjs";

afterEach(cleanup);

function fakeSupabase(rows) {
  const query = { select: () => query, in: async () => ({ data: rows, error: null }) };
  return { from: () => query };
}

test("Métricas del negocio: valores, definiciones, RRHH sin valores y público objetivo", async () => {
  const { AcademyMetrics } = await loadJsxModule("src/AcademyMetrics.jsx");
  const values = kpiValues(["ventas"], { comps: [{ company: "P", id: 1, tipo: "FCA", fecha: "2026-12-01", cliente_id: "a", neto: 1000, moneda: "USD" }], clientes: [] }, "2026-12-07");
  const supabase = fakeSupabase([
    { key: "metricas-negocio", detail: { at: "2026-12-07T10:00:00Z", values } },
    { key: "publicos-objetivo", detail: { lines: [{ id: "resinplast", name: "Resinplast (resinas)", clientes: 3, usd12m: 900, ticket: 300, frecuencia: 1, zonas: [{ name: "Buenos Aires", n: 3 }], tamanos: [], empresas: [], ml: { publicaciones: 0 }, rubros: ["astillero"] }] } },
  ]);
  const view = render(React.createElement(AcademyMetrics, { supabase, isAdmin: false }));
  await waitFor(() => assert.ok(view.container.textContent.includes("US$ 1.000")));
  assert.ok(view.container.textContent.includes("Cómo se calcula"));
  assert.ok(view.container.textContent.includes("Rubros a buscar"));
  assert.ok(!view.container.querySelector("button.secondary"), "sin botón de actualizar para quien no es administrador");
  const rrhh = [...view.container.querySelectorAll('[role="tab"]')].find((tab) => tab.textContent === "RRHH");
  fireEvent.click(rrhh);
  assert.ok(view.container.textContent.includes("Ver en RRHH"));
});
