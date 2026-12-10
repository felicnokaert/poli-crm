// 10/12 (Felipe: «¿dónde se pone el preparador, pasillo y zona?»): Clasificar pedía la firma con depósito "" y el
// servidor la rechazaba («Elegí el depósito»): nadie podía editar la ubicación. La firma tiene que ir con un depósito válido.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DEPOSITOS, isLogisticsAdmin } from "../lib/app-firma.mjs";

test("Clasificar pide la firma con un depósito que el servidor acepta", () => {
  const src = readFileSync(new URL("../src/hooks/useUbicaciones.js", import.meta.url), "utf8");
  const dep = src.match(/FIRMA_DEPOSITO = "([^"]+)"/)?.[1];
  assert.ok(DEPOSITOS.includes(dep), `«${dep}» no es un depósito válido`);
  assert.ok(src.includes("deposito: FIRMA_DEPOSITO"));
});

test("Diego (jefe de depósito, no administrador de la app) puede editar la ubicación", () => {
  assert.equal(isLogisticsAdmin("diegoraul@grupopoliplast.com.ar", [], () => false), true);
  const app = readFileSync(new URL("../src/App.jsx", import.meta.url), "utf8");
  assert.ok(!app.includes("getFirma={stockAdmin && onlineConfigured"), "Stock no debe pedir ser administrador de la app para la firma");
});

test("Los cartuchos 3M (filtros) no se sugieren como Pomo; el sellador sí", async () => {
  const { sugerirUnidad } = await import("../src/stock-clasificar.mjs");
  assert.equal(sugerirUnidad("CARTUCHO 3M 6001", "3M-6001-1"), "");
  assert.equal(sugerirUnidad("SELLADOR CARTUCHO 300 ML"), "Pomo");
});

test('Preparadores: un nombre por persona aunque la planilla diga JERE, FACU o JUAN MANUEL', async () => {
  const { listaPreparadores } = await import('../src/logistica/preparar.mjs');
  const l = listaPreparadores(['JERE', 'JEREMÍAS', 'FACU', 'FACUNDO', 'JUAN', 'JUAN MANUEL', 'NEYEN', '', null]);
  assert.deepEqual(l, ['Juan', 'Jeremías', 'Facundo', 'Neyen']);
});
