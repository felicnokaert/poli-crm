import test from "node:test";
import assert from "node:assert/strict";
import { createTracker, kindOf, shortPath } from "../src/speed-monitor.mjs";
import { resumenVelocidad, segundos } from "../src/app-speed.mjs";

test("kindOf: cuenta base y servidor, no el propio medidor ni lo de afuera", () => {
  const sb = "https://x.supabase.co";
  assert.equal(kindOf(`${sb}/rest/v1/contabilium_items?select=a`), "load");
  assert.equal(kindOf(`${sb}/rest/v1/rpc/gerencia_ventas`, "POST"), "load");
  assert.equal(kindOf(`${sb}/rest/v1/rpc/registrar_velocidad`, "POST"), null);
  assert.equal(kindOf(`${sb}/rest/v1/rpc/registrar_uso`, "POST"), null);
  assert.equal(kindOf(`${sb}/rest/v1/rpc/workspace_patch`, "POST"), "save");
  assert.equal(kindOf(`${sb}/rest/v1/workspace_states?x=1`, "PATCH"), "save");
  assert.equal(kindOf(`${sb}/rest/v1/workspace_states?x=1`, "GET"), "load");
  assert.equal(kindOf("/api/admin-users", "POST"), "load");
  assert.equal(kindOf("/api/dolar"), null);
  assert.equal(kindOf("https://tile.openstreetmap.org/1/1/1.png"), null);
  assert.equal(kindOf(`${sb}/storage/v1/object/public/fotos/a.webp`), null);
});

test("shortPath nunca manda filtros", () => {
  assert.equal(shortPath("https://x.supabase.co/rest/v1/clientes_compras?cuit=eq.20123"), "clientes_compras");
  assert.equal(shortPath("https://x.supabase.co/rest/v1/rpc/gerencia_ventas"), "rpc/gerencia_ventas");
  assert.equal(shortPath("/api/admin-users?cron=x"), "api/admin-users");
});

test("tracker: mide hasta que termina el último pedido de la carga", () => {
  let t = 0;
  const tr = createTracker(() => t);
  tr.open("stock");
  const a = tr.start("/rest/v1/a");
  t = 100; const b = tr.start("/rest/v1/b");
  t = 400; tr.end(a);
  assert.equal(tr.check(), null);
  t = 1300; tr.end(b);
  t = 3500; // pasó la ventana y no hay pendientes
  const r = tr.check();
  assert.equal(r.screen, "stock");
  assert.equal(r.ms, 1300);
  assert.equal(r.requests, 2);
  assert.equal(r.slowest.path, "b");
});

test("tracker: lo que arranca después de 3 s (sondeo) no cuenta", () => {
  let t = 0;
  const tr = createTracker(() => t);
  tr.open("inicio");
  const a = tr.start("/rest/v1/a");
  t = 200; tr.end(a);
  t = 3200; const late = tr.start("/rest/v1/poll");
  assert.equal(late.tracked, false);
  t = 3600;
  assert.equal(tr.check().ms, 200);
});

test("tracker: al cambiar de pantalla con pedidos pendientes anota lo que lleva", () => {
  let t = 0;
  const tr = createTracker(() => t);
  tr.open("gerencia");
  tr.start("/rest/v1/rpc/gerencia_ventas");
  t = 1800;
  const r = tr.check(true);
  assert.equal(r.ms, 1800);
  assert.equal(tr.screen, "");
});

test("tracker: a los 30 s corta y anota 30 s", () => {
  let t = 0;
  const tr = createTracker(() => t);
  tr.open("cobros");
  tr.start("/rest/v1/x");
  t = 31000;
  assert.equal(tr.check().ms, 30000);
});

test("tracker: pantalla sin pedidos a la base no se anota", () => {
  let t = 0;
  const tr = createTracker(() => t);
  tr.open("perfil");
  t = 4000;
  assert.equal(tr.check(), null);
});

test("resumenVelocidad: promedio, peor vez y % de lentas por pantalla", () => {
  const rows = [
    { email: "a@x", pantalla: "stock", veces: 2, suma_ms: 5000, max_ms: 4000, lentas: 1, pedido_lento: "contabilium_ventas_por_codigo" },
    { email: "b@x", pantalla: "stock", veces: 2, suma_ms: 1000, max_ms: 600, lentas: 0, pedido_lento: "" },
    { email: "a@x", pantalla: "guardado", veces: 4, suma_ms: 2000, max_ms: 900, lentas: 0 },
  ];
  const r = resumenVelocidad(rows, [{ id: "stock", label: "Stock" }], { nombres: { "a@x": "Ana" } });
  assert.equal(r.veces, 8);
  assert.equal(r.pctRapidas, 88);
  const stock = r.pantallas.find((p) => p.id === "stock");
  assert.equal(stock.promedio, 1500);
  assert.equal(stock.max, 4000);
  assert.equal(stock.maxDe, "Ana");
  assert.equal(stock.pedido, "contabilium_ventas_por_codigo");
  assert.equal(stock.pctLentas, 25);
  assert.equal(r.pantallas.find((p) => p.id === "guardado").label, "Guardar cambios");
  assert.equal(segundos(1530), "1,5 s");
});
