import test from "node:test";
import assert from "node:assert/strict";
import { canPrintRemitos } from "../src/entregas-print.mjs";

test("imprimen Expedición, Depósito y administradores; los comerciales no", () => {
  assert.equal(canPrintRemitos({ role: "expedicion" }), true);
  assert.equal(canPrintRemitos({ role: "deposito" }), true);
  assert.equal(canPrintRemitos({ role: "admin" }), true);
  assert.equal(canPrintRemitos({ role: "comercial" }), false);
  assert.equal(canPrintRemitos({ role: "jefe-ventas" }, true), false, "un administrador viendo «como comercial» no imprime");
});

test("sin perfil manda si es administrador", () => {
  assert.equal(canPrintRemitos(null, true), true);
  assert.equal(canPrintRemitos(null, false), false);
  assert.equal(canPrintRemitos(undefined), false);
});
