import test from "node:test";
import assert from "node:assert/strict";
import { ocultosPorClasificar, textoOcultos } from "../src/logistica/conteo-ocultos.mjs";
import { filtroTildes } from "../src/tambores.mjs";

test("dice qué productos no aparecen por los tildes de Stock → Clasificar", () => {
  const todos = [{ sku: "BL-20LST-1-BL", nombre: "Balde 20 L sin tapa azul" }, { sku: "BLNE-20-1", nombre: "Balde negro" }];
  const filtro = filtroTildes(new Map([["BL-20LST-1-BL", { conteo: false }], ["BLNE-20-1", { conteo: true }]]), "conteo");
  const ocultos = ocultosPorClasificar(todos, filtro);
  assert.deepEqual(ocultos.map((i) => i.sku), ["BL-20LST-1-BL"]);
  const texto = textoOcultos(ocultos);
  assert.match(texto, /^No aparece para contar: BL-20LST-1-BL \(Balde 20 L sin tapa azul\)\./);
  assert.match(texto, /Stock → Clasificar → Conteo/);
});

test("sin filtro o sin ocultos no muestra nada", () => {
  assert.deepEqual(ocultosPorClasificar([{ sku: "A" }], null), []);
  assert.equal(textoOcultos([]), "");
  assert.match(textoOcultos([{ sku: "A" }, { sku: "B" }, { sku: "C" }], 2), /No aparecen 3 productos para contar: A, B y 1 más\./);
});
