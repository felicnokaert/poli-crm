import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

// QA 04/12: en el celular las pestañas principales bajan de renglón en vez de quedar cortadas a la derecha.
// Ventas (Ventas · Deudores · Ajustes de ventas, hoy Resumen · Ventas · Deudores · Objetivos) medía 418 px y a 390/360 quedaba «Ajustes de ven…».
test('celular: las pestañas de Ventas y Prospección bajan de renglón (no quedan cortadas)', () => {
  const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');
  const block = css.slice(css.indexOf('@media (max-width: 760px) {\n  .ml-tabs[aria-label="Sección"]'));
  const rule = block.slice(0, block.indexOf('}', block.indexOf('.segmented.prospect-tabs')) + 1);
  assert.match(rule, /\.segmented\.sales-tabs[^{]*\{[^}]*flex-wrap: wrap !important/);
  assert.match(rule, /\.segmented\.prospect-tabs[^{]*\{[^}]*flex-wrap: wrap !important/);
});
