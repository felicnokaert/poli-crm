// 9/12: MAS TIN → Nuevo pedido como lo usa una persona: lista desplegable de sistemas (lo más vendido), Agregar,
// kilos totales y mail de Clientes.
import "./setup-dom.mjs"; // arma el DOM (jsdom) también si se corre este archivo solo: node --test <archivo>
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

test("Nuevo pedido: tocar un sugerido suma sus tambores, + suma un poliol y se avisa lo que falta", async () => {
  const { MastinPedidos, mailDeCartera } = await loadJsxModule("src/MastinPedidos.jsx");
  render(React.createElement(MastinPedidos, { supabase: fakeSupabase(), email: "juan@grupopoliplast.com.ar" }));
  fireEvent.click(await screen.findByRole("button", { name: "Nuevo pedido" }));
  const falta = () => document.querySelector(".mtp-falta")?.textContent || "";
  assert.match(falta(), /el cliente/);
  assert.match(falta(), /al menos un tambor/);
  const sug = [...document.querySelectorAll(".mtp-sug")];
  assert.ok(sug.length >= 3, "hay sistemas sugeridos");
  assert.ok(!sug.some((b) => /ventas/.test(b.textContent)), "no muestra las ventas");
  fireEvent.click(sug.find((b) => /ViscoPlast/.test(b.textContent)));
  await waitFor(() => assert.ok(document.querySelector(".mtp-total")));
  assert.match(document.querySelector(".mtp-total").textContent, /630 kg/);
  assert.match(document.querySelector(".mtp-total").textContent, /1 × Sistema ViscoPlast/);
  fireEvent.click(sug.find((b) => /618/.test(b.textContent)));
  fireEvent.click(screen.getByRole("button", { name: "Sumar tambores de Poliol 618 SP" }));
  await waitFor(() => assert.match(document.querySelector(".mtp-total").textContent, /440 kg/));
  assert.match(document.querySelector(".mtp-total").textContent, /1 tambor de Poliol 618 SP/);
  assert.doesNotMatch(falta(), /tambor/);
  assert.ok(screen.getByLabelText(/Solo mis pedidos/));
  assert.equal(mailDeCartera([{ name: "Araujo SA", cuit: "30-11111111-2", email: "Compras@Araujo.com" }], { cuit: "30111111112" }), "compras@araujo.com");
  assert.equal(mailDeCartera([{ name: "Araujo", contacts: [{ email: "x@y.com" }] }], { nombre: "araujo" }), "x@y.com");
});
