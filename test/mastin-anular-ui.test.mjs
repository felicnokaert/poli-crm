// 11/12: MAS TIN → Remitos hechos: filtros, «Anular remito» con motivo obligatorio y el anulado a la vista.
import "./setup-dom.mjs"; // arma el DOM (jsdom) también si se corre este archivo solo: node --test <archivo>
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { render, fireEvent, cleanup, waitFor } from "@testing-library/react";
import { loadJsxModule } from "./helpers/load-jsx.mjs";

afterEach(cleanup);

const remitos = () => [
  { id: "a", numero: "0002-00001449", fecha: "2026-12-02", cliente: "INGER", sistemas: "220 SP-618", estado: "pendiente", archivado: false, created_at: "2026-12-02T12:00:00Z" },
  { id: "b", numero: "0002-00001450", fecha: "2026-12-02", cliente: "MATCH POINT GROUP SA", sistemas: "250 ISO", estado: "anulado", anulado_at: "2026-12-11T15:00:00Z", anulado_por: "felipe@grupopoliplast.com.ar", anulado_motivo: "Datos mal cargados", archivado: false, created_at: "2026-12-02T13:00:00Z" },
];

function fake(rows, updates) {
  const builder = (table) => {
    const data = table === "mastin_remitos" ? rows : [];
    let cambio = null;
    const q = { select: () => q, eq: () => q, like: () => q, gte: () => q, lte: () => q, in: () => q, not: () => q, order: () => q, limit: () => q,
      update: (c) => { cambio = c; updates.push(c); return q; },
      maybeSingle: () => Promise.resolve({ data: cambio ? { ...data[0], ...cambio } : data[0] || null, error: null }),
      then: (ok) => Promise.resolve({ data, error: null }).then(ok) };
    return q;
  };
  return { from: builder, auth: { getSession: async () => ({ data: { session: { user: { email: "felipe@grupopoliplast.com.ar" } } } }) }, storage: { from: () => ({ download: () => Promise.resolve({ data: null, error: {} }) }) } };
}

test("lista con filtros, el anulado en grande y anular pide motivo", async (t) => {
  const original = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => ({ ok: true, mails: { remito: [], lp: [], envios: [] }, link: { activo: false } }) });
  const conf = globalThis.window.confirm;
  globalThis.window.confirm = () => true;
  t.after(() => { globalThis.fetch = original; globalThis.window.confirm = conf; });
  const updates = [];
  const { default: MastinRemitos } = await loadJsxModule("src/MastinRemitos.jsx");
  const view = render(React.createElement(MastinRemitos, { supabase: fake(remitos(), updates), docs: {} }));
  await waitFor(() => assert.ok(view.container.querySelector(".mastin-item")));
  assert.match(view.container.textContent, /Anulados \(1\)/);
  const tabAnulados = [...view.container.querySelectorAll(".mastin-filtros button")].find((b) => /Anulados/.test(b.textContent));
  fireEvent.click(tabAnulados);
  await waitFor(() => assert.ok(view.container.querySelector(".mastin-sello")));
  assert.match(view.container.textContent, /Anulado el 11\/12\/2026 por felipe: Datos mal cargados/);
  assert.ok(![...view.container.querySelectorAll(".mastin-item button")].some((b) => /Anular remito/.test(b.textContent)), "un anulado no se vuelve a anular");
  // Por salir: anular el 1449.
  fireEvent.click([...view.container.querySelectorAll(".mastin-filtros button")].find((b) => /Por salir/.test(b.textContent)));
  await waitFor(() => assert.ok([...view.container.querySelectorAll(".mastin-item button")].some((b) => /Anular remito/.test(b.textContent))));
  fireEvent.click([...view.container.querySelectorAll(".mastin-item button")].find((b) => /Anular remito/.test(b.textContent)));
  const form = view.container.querySelector(".mastin-anular");
  assert.ok(form);
  fireEvent.submit(form);
  await waitFor(() => assert.match(form.textContent, /Escribí por qué se anula/));
  assert.equal(updates.length, 0);
  fireEvent.click([...form.querySelectorAll(".mastin-motivo")].find((b) => b.textContent === "Datos mal cargados"));
  fireEvent.submit(form);
  await waitFor(() => assert.equal(updates.length, 1));
  assert.equal(updates[0].estado, "anulado");
  assert.equal(updates[0].anulado_motivo, "Datos mal cargados");
  assert.equal(updates[0].anulado_por, "felipe@grupopoliplast.com.ar");
});
