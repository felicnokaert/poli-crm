// 10/12 (Felipe, con capturas): en Stock → Clasificación eligió Zona «A», dijo «Guardando…» y todas las filas quedaron
// como texto (sin desplegables). El permiso se volvía a pedir al rearmarse la pantalla y, si ese pedido fallaba, quedaba
// «sin permiso» para siempre. El permiso ahora se guarda unos minutos, un fallo pasajero no lo pierde y, si la base
// rechaza el token al guardar, se pide uno nuevo y se reintenta.
import "./setup-dom.mjs"; // arma el DOM (jsdom) también si se corre este archivo solo: node --test <archivo>
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { renderHook, act, waitFor, cleanup } from "@testing-library/react";
import { conteoDb } from "../src/logistica/conteo-db.js";
import { useUbicaciones, __resetPermisoUbicaciones } from "../src/hooks/useUbicaciones.js";

const db = conteoDb();
let sesionOk; let rpcRespuestas; let guardado;
function simular() {
  guardado = {};
  db.from = () => ({ select: () => ({ eq: () => ({ limit: async () => ({ data: [{ value: guardado }], error: null }) }) }) });
  Object.defineProperty(db, "functions", { configurable: true, value: { invoke: async () => (sesionOk() ? { data: { ok: true, admin: true, token: `tok-${Date.now()}`, persona: "Diego" } } : { data: null, error: new Error("caída") }) } });
  db.rpc = async (_fn, args) => { const r = rpcRespuestas.shift() ?? true; if (r === true) guardado = args.p_value; return { data: r, error: null }; };
}
const getFirma = async () => "firma";
beforeEach(() => { cleanup(); __resetPermisoUbicaciones(); simular(); sesionOk = () => true; rpcRespuestas = []; });

test("Después de guardar y rearmar la pantalla sigue editable aunque el permiso no se pueda volver a pedir", async () => {
  const a = renderHook(() => useUbicaciones(getFirma, "Diego"));
  await waitFor(() => assert.equal(a.result.current.puedeEditar, true));
  await act(async () => { assert.equal(await a.result.current.guardar(["MOL-1"], { zona: "A" }), ""); });
  a.unmount();
  sesionOk = () => false; // el segundo pedido falla
  const b = renderHook(() => useUbicaciones(getFirma, "Diego"));
  await waitFor(() => assert.ok(b.result.current.valor));
  assert.equal(b.result.current.puedeEditar, true, "no vuelve a «sin permiso»");
  assert.equal(b.result.current.sinPermiso, false);
});

test("Si la base rechaza el token al guardar, pide uno nuevo y reintenta", async () => {
  rpcRespuestas = [false, true];
  const a = renderHook(() => useUbicaciones(getFirma, "Diego"));
  await waitFor(() => assert.equal(a.result.current.puedeEditar, true));
  let msg;
  await act(async () => { msg = await a.result.current.guardar(["MOL-1"], { zona: "A" }); });
  assert.equal(msg, "");
  assert.equal(guardado.skus["MOL-1"].zona, "A");
  assert.equal(a.result.current.puedeEditar, true);
});

test("Mientras se verifica el permiso no se muestra como «sin permiso»", async () => {
  let soltar; sesionOk = () => true;
  const lento = () => new Promise((r) => { soltar = () => r("firma"); });
  const a = renderHook(() => useUbicaciones(lento, "Diego"));
  assert.equal(a.result.current.verificando, true);
  assert.equal(a.result.current.sinPermiso, false);
  await act(async () => { soltar(); });
  await waitFor(() => assert.equal(a.result.current.puedeEditar, true));
});
