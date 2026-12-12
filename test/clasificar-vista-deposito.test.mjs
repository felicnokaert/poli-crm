// 10/12 (Diego): Stock → Clasificar es de depósito: de fábrica solo unidad, se cuenta, se dosifica, preparador, zona y
// pasillo. Nada de medidas de caja, presentación, tambores ni lo de ventas. La vista completa solo para administradores.
import "./setup-dom.mjs"; // arma el DOM (jsdom) también si se corre este archivo solo: node --test <archivo>
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { render, cleanup, fireEvent } from "@testing-library/react";
import { loadJsxModule } from "./helpers/load-jsx.mjs";

afterEach(cleanup);

const supabase = { from: () => ({ select: () => ({ eq: () => ({ limit: async () => ({ data: [], error: null }), maybeSingle: async () => ({ data: null, error: null }) }), range: async () => ({ data: [], error: null }) }) }) };
const rows = [{ sku: "BLBL-20-1", name: "Balde 20 L blanco" }];
const skuConfig = { config: new Map([["BLBL-20-1", { conteo: true }]]), setConfig: () => {}, error: "" };

test("Clasificar de depósito: columnas justas y sin medidas", async () => {
  const { ClasificarConConfirm } = await loadJsxModule("test/helpers/clasificar-con-confirm.jsx");
  const { container } = render(React.createElement(ClasificarConConfirm, { rows, supabase, skuConfig }));
  const cols = [...container.querySelectorAll("thead th")].map((th) => th.textContent.trim());
  assert.deepEqual(cols.slice(1).map((c) => c.split(" (")[0]), ["Producto", "Unidad", "Se cuenta", "Se dosifica", "Preparador", "Zona", "Pasillo"]);
  const texto = container.textContent;
  for (const fuera of ["Presentación", "Familia", "Tambores", "Repuesto", "medidas", "Caja (cm)", "Demora", "Combos"]) assert.ok(!texto.includes(fuera), `no debería decir «${fuera}»`);
});

test("Clasificar: la vista completa solo con vistaCompleta (administradores)", async () => {
  const { ClasificarConConfirm } = await loadJsxModule("test/helpers/clasificar-con-confirm.jsx");
  const { container } = render(React.createElement(ClasificarConConfirm, { rows, supabase, skuConfig, vistaCompleta: true }));
  const boton = [...container.querySelectorAll("button")].find((b) => b.textContent.startsWith("Completa"));
  assert.ok(boton);
  fireEvent.click(boton);
  assert.ok([...container.querySelectorAll("thead th")].some((th) => th.getAttribute("title") === "Presentación"));
});
