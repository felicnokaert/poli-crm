// 9/12: MAS TIN → Nuevo pedido como lo usa una persona: lista desplegable de sistemas (lo más vendido), Agregar,
// kilos totales y mail de Clientes.
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { render, screen, fireEvent, cleanup, waitFor } from "@testing-library/react";
import { loadJsxModule } from "./helpers/load-jsx.mjs";

afterEach(cleanup);

function fakeSupabase() {
  const builder = (data) => {
    const q = { select: () => q, eq: () => q, like: () => q, gte: () => q, in: () => q, or: () => q, is: () => q, order: () => q, limit: () => q, maybeSingle: () => Promise.resolve({ data: null, error: null }), then: (ok) => Promise.resolve({ data, error: null }).then(ok) };
    return q;
  };
  return { from: (table) => builder(table === "contabilium_comprobantes" ? [] : []), rpc: () => Promise.resolve({ data: null, error: null }) };
}

test("Nuevo pedido: elegir sistema en el desplegable y agregarlo suma los kilos", async () => {
  const { MastinPedidos, mailDeCartera } = await loadJsxModule("src/MastinPedidos.jsx");
  render(React.createElement(MastinPedidos, { supabase: fakeSupabase(), email: "juan@grupopoliplast.com.ar" }));
  fireEvent.click(await screen.findByRole("button", { name: "Nuevo pedido" }));
  const select = document.querySelector('select[aria-label="Elegí un sistema"]');
  assert.ok(select, "hay desplegable de sistemas");
  fireEvent.change(select, { target: { value: "visco" } });
  fireEvent.click(select.parentElement.querySelector("button"));
  await waitFor(() => assert.ok(document.querySelector(".mtp-total")));
  assert.match(document.querySelector(".mtp-total").textContent, /630 kg/);
  assert.match(document.querySelector(".mtp-total").textContent, /2 tambores/);
  assert.equal(mailDeCartera([{ name: "Araujo SA", cuit: "30-11111111-2", email: "Compras@Araujo.com" }], { cuit: "30111111112" }), "compras@araujo.com");
  assert.equal(mailDeCartera([{ name: "Araujo", contacts: [{ email: "x@y.com" }] }], { nombre: "araujo" }), "x@y.com");
});
