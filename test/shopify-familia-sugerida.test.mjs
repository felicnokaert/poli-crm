import test from 'node:test';
import assert from 'node:assert/strict';
import { familiaConSugerencia } from '../src/shopify-family.mjs';

test('Shopify: sin familia va a General con familia sugerida por el título', () => {
  assert.deepEqual(familiaConSugerencia({ title: 'Balde plástico 20 L', product_type: '' }).sugerida, 'Baldes y envases');
  assert.equal(familiaConSugerencia({ title: 'Cosa rara', product_type: '' }).family, 'General');
  assert.equal(familiaConSugerencia({ title: 'Cosa rara', product_type: '' }).sugerida, '');
  assert.equal(familiaConSugerencia({ title: 'X', product_type: 'Espuma' }).family, 'Poliuretano');
});
