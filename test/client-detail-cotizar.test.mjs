import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// 5/12 (lanzamiento): la ficha del cliente ya no abre el cotizador viejo en otra pestaña: «Cotizar» va a Presupuestos.
test("la ficha del cliente no enlaza al cotizador viejo", () => {
  const src = readFileSync(new URL("../src/ClientDetail.jsx", import.meta.url), "utf8");
  assert.ok(!/cotizadorUrl|COTIZADOR_URL|poliplast-cotizador/.test(src));
  assert.match(src, /onQuote\(client\)/);
});
