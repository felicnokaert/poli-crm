import test from 'node:test';
import assert from 'node:assert/strict';
import { cartelesDe, htmlCarteles, textoSobre } from '../src/logistica/carteles-zonas.mjs';
import { SEMILLA_ZONAS } from '../src/logistica/zonas-deposito.mjs';

test('carteles: uno por zona activa y uno por pasillo', () => {
  const c = cartelesDe(SEMILLA_ZONAS.vd);
  assert.equal(c.length, 6 * 6);
  assert.deepEqual(c.slice(0, 3).map((x) => x.pasillo || x.zona.codigo), ['A', '1', '2']);
  assert.equal(cartelesDe(SEMILLA_ZONAS.vd, { soloZona: 'P' }).length, 6);
  assert.equal(cartelesDe([{ ...SEMILLA_ZONAS.vd[0], activa: false }]).length, 0);
});

test('carteles: niveles no multiplican carteles y el HTML escapa texto', () => {
  const z = { ...SEMILLA_ZONAS.vd[0], niveles: 3, descripcion: '<b>tambores</b>' };
  const c = cartelesDe([z]);
  assert.equal(c.length, 6);
  const html = htmlCarteles({ deposito: 'Villa Domínico', carteles: c });
  assert.match(html, /DEPÓSITO VILLA DOMÍNICO/);
  assert.match(html, /Ubicación <b>A-3<\/b>/);
  assert.match(html, /Niveles 1 a 3/);
  assert.ok(!html.includes('<b>tambores</b>'));
  assert.match(html, /size:A4 portrait/);
  assert.match(html, /class="letra" style="font-size:175mm">A</);
});

test('carteles: texto legible sobre el color de la zona', () => {
  assert.equal(textoSobre('#2563eb'), '#ffffff');
  assert.equal(textoSobre('#facc15'), '#292929');
});
