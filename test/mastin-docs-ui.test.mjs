// 9/12: MAS TIN → Armar remito (uno por pedido o por factura sin pedido) y Liquidación (LP) con el control OK/DIF.
import "./setup-dom.mjs"; // arma el DOM (jsdom) también si se corre este archivo solo: node --test <archivo>
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { render, fireEvent, cleanup, waitFor } from "@testing-library/react";
import { loadJsxModule } from "./helpers/load-jsx.mjs";

afterEach(cleanup);

const base = () => ({
  contabilium_comprobantes: [
    { company: "POLIOCHO", id: 1, tipo: "FCA", numero: "0003-00001873", fecha: "2026-12-04", cliente: "ELIO OSVALDO ARAUJO", cliente_id: 10, neto: 2319, total: 2805.99, tc: 1645 },
    { company: "POLIOCHO", id: 2, tipo: "FCA", numero: "0003-00001874", fecha: "2026-12-05", cliente: "OTRO CLIENTE", cliente_id: 11, neto: 1210, total: 1464, tc: 1600 },
  ],
  contabilium_items: [
    { comprobante_id: 1, codigo: "SP-618", nombre: "618 SP", cantidad: 220, neto: 1144 }, { comprobante_id: 1, codigo: "ISOPM", nombre: "ISO PM", cantidad: 250, neto: 1175 },
    { comprobante_id: 2, codigo: "770IR", nombre: "770 IM", cantidad: 220, neto: 1210 },
  ],
  mastin_pedidos: [{ id: "p1", numero: 7, estado: "facturado", factura_id: 1, factura_numero: "0003-00001873", cliente_nombre: "ELIO OSVALDO ARAUJO", cliente_ficha: "POLIOCHO:10", expreso: "Conte", entrega: "expreso", renglones: [{ codigo: "SP-618", nombre: "Poliol 618 SP", kg: 220 }, { codigo: "ISOPMTAM", nombre: "Isocianato ISO PM", kg: 250 }], created_at: "2026-12-03T12:00:00Z" }],
  mastin_remitos: [],
  contabilium_clientes: [{ cuit: "20177185737", provincia: "San Juan", raw: {} }],
});

function fake(tablas = base()) {
  const builder = (table) => {
    const data = tablas[table] || [];
    const q = { select: () => q, eq: () => q, like: () => q, or: () => q, gte: () => q, lte: () => q, in: () => q, not: () => q, order: () => q, limit: () => q,
      maybeSingle: () => Promise.resolve({ data: data[0] || null, error: null }),
      then: (ok) => Promise.resolve({ data, error: null }).then(ok) };
    return q;
  };
  return { from: builder, storage: { from: () => ({ download: () => Promise.resolve({ data: null, error: {} }) }) } };
}

test("remito: uno por pedido (con su factura) y la factura sin pedido aparte", async () => {
  const { default: Armar } = await loadJsxModule("src/MastinDocs.jsx");
  const view = render(React.createElement(Armar, { supabase: fake(), docs: { remito: { ultimo: "0002-00001460" } } }));
  await waitFor(() => assert.ok(view.container.querySelector(".mtd-fila")));
  const filas = [...view.container.querySelectorAll(".mtd-fila")];
  assert.equal(filas.length, 2);
  assert.match(filas.map((f) => f.textContent).join("|"), /Pedido #7/);
  assert.match(filas.map((f) => f.textContent).join("|"), /Sin pedido en la app/);
  const fila = filas.find((f) => /Pedido #7/.test(f.textContent));
  fireEvent.click(fila.querySelector("button"));
  await waitFor(() => assert.ok(view.container.querySelector(".mtd-armado")));
  const armado = view.container.querySelector(".mtd-armado");
  assert.equal(armado.querySelector("input").value, "0002-00001461");
  assert.match(armado.textContent, /3\.814\.755/); // VPS = neto × dólar de la factura
  assert.ok([...armado.querySelectorAll("input")].some((i) => i.value === "Conte"));
  assert.match(armado.textContent, /Igual al documento real/);
});

test("LP: control OK/DIF contra la factura y 770 IM sin precio de rendición avisa", async (t) => {
  // 9/12: el T.C. sale del dólar divisa BNA guardado (/api/dolar?tipo=divisa&desde&hasta), no del de Contabilium.
  const pedidos = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (url) => { pedidos.push(String(url)); return { ok: true, json: async () => ({ rates: [{ fecha: "2026-12-03", venta: 1615 }] }) }; };
  t.after(() => { globalThis.fetch = original; });
  const { MastinLp } = await loadJsxModule("src/MastinDocs.jsx");
  const view = render(React.createElement(MastinLp, { supabase: fake(), docs: { lp: { ultimo: "0002-00001210" }, lps: [] } }));
  await waitFor(() => assert.ok(view.container.querySelector(".mtd-fila")));
  for (const box of view.container.querySelectorAll(".mtd-fila input")) fireEvent.click(box);
  const boton = [...view.container.querySelectorAll("button")].find((b) => /Armar LP/.test(b.textContent));
  fireEvent.click(boton);
  await waitFor(() => assert.ok(view.container.querySelector(".mtd-control")));
  assert.equal(view.container.querySelector(".mtd-armado input").value, "0002-00001211");
  const tabla = view.container.querySelector(".mtd-control").textContent;
  assert.match(tabla, /770IM/);
  assert.match(view.container.querySelector(".mtd-control").textContent, /770IM no tiene precio de rendición/);
  // 618 a 3,80 de la lista: OK en P.U. Liq.
  const fila618 = [...view.container.querySelectorAll(".mtd-control-tabla tbody tr")].find((tr) => /SP-618/.test(tr.textContent));
  assert.ok(!/DIF/.test(fila618.textContent));
  assert.ok(pedidos.some((u) => /tipo=divisa&desde=2026-11-24&hasta=2026-12-05/.test(u)));
  const tc = view.container.querySelector(".mtd-tc input");
  assert.equal(tc.value, "1615"); // divisa del 03/12 (el 04/12 no está guardado): nunca el 1.645 de la factura
  assert.match(view.container.querySelector(".mtd-tc-fuente").textContent, /Divisa BNA del 03\/12 \(no hay dato del 04\/12/);
  assert.match(view.container.querySelector(".mtd-tc-fuente").textContent, /Billete en Contabilium: \$ 1\.645,00 \(no se usa\)/);
});

test("remito: entrega parcial con kilos a mano y «Ya lo hice a mano» en la factura sin pedido", async () => {
  const { default: Armar } = await loadJsxModule("src/MastinDocs.jsx");
  const view = render(React.createElement(Armar, { supabase: fake(), docs: { remito: { ultimo: "0002-00001460" } } }));
  await waitFor(() => assert.ok(view.container.querySelector(".mtd-fila")));
  const filas = [...view.container.querySelectorAll(".mtd-fila")];
  const sinPedido = filas.find((f) => /Sin pedido en la app/.test(f.textContent));
  assert.ok([...sinPedido.querySelectorAll("button")].some((b) => /a mano/.test(b.textContent)));
  fireEvent.click(filas.find((f) => /Pedido #7/.test(f.textContent)).querySelector("button"));
  await waitFor(() => assert.ok(view.container.querySelector(".mtd-armado")));
  const armado = view.container.querySelector(".mtd-armado");
  const check = [...armado.querySelectorAll("input[type=checkbox]")].find((i) => /Entrega parcial/.test(i.parentElement.textContent));
  fireEvent.click(check);
  const kilos = [...armado.querySelectorAll("input[type=number]")].filter((i) => /factura \d/.test(i.parentElement.textContent));
  assert.equal(kilos.length, 2);
  fireEvent.change(kilos[0], { target: { value: "110" } });
  fireEvent.change(kilos[1], { target: { value: "125" } });
  await waitFor(() => assert.match(armado.textContent, /1\.907\.377,5/)); // mitad del VPS
  assert.match(armado.textContent, /Entrega parcial: el VPS es la parte proporcional/);
});

test("remito: número sugerido = mayor usado + 1 (editable) y T.C. del VPS a mano", async () => {
  const { default: Armar } = await loadJsxModule("src/MastinDocs.jsx");
  const tablas = { ...base(), mastin_remitos: [{ numero: "0002-00001472", sistemas: "220 SP-618\nFactura 0003-00009999" }] };
  const view = render(React.createElement(Armar, { supabase: fake(tablas), docs: { remito: { ultimo: "0002-00001463" } } }));
  await waitFor(() => assert.ok(view.container.querySelector(".mtd-fila")));
  fireEvent.click([...view.container.querySelectorAll(".mtd-fila")].find((f) => /Pedido #7/.test(f.textContent)).querySelector("button"));
  await waitFor(() => assert.ok(view.container.querySelector(".mtd-armado")));
  const armado = view.container.querySelector(".mtd-armado");
  const numero = armado.querySelector(".mtd-numero input");
  assert.equal(numero.value, "0002-00001473");
  fireEvent.change(numero, { target: { value: "0002-00001472" } });
  assert.match(armado.textContent, /ya se usó/);
  assert.ok([...armado.querySelectorAll("button")].some((b) => /Hicieron uno a mano/.test(b.textContent)));
  assert.match(armado.textContent, /3\.814\.755/);
  const tc = [...armado.querySelectorAll("input[type=number]")].find((i) => /T\.C\./.test(i.parentElement.textContent));
  assert.equal(tc.value, "1645");
  fireEvent.change(tc, { target: { value: "1655" } });
  await waitFor(() => assert.match(armado.textContent, /3\.837\.945/));
  assert.match(armado.textContent, /Escrito a mano/);
});
