import test from 'node:test';
import assert from 'node:assert/strict';
import { avisoSkuRepetido, skuRepetido } from '../src/sku-repetido.mjs';

const lista = [{ sku: 'BL-10L-AZ', nombre: 'Balde 10 L azul' }, { sku: 'KT-740-47', descripcion: 'Kit 740 47 kg' }, { sku: 'PG 30', nombre: 'Pigmento', eliminado: true }];

test('SKU repetido sin distinguir mayúsculas ni espacios', () => {
  assert.equal(skuRepetido(' bl-10l-az ', lista).nombre, 'Balde 10 L azul');
  assert.equal(skuRepetido('KT-740 -47', lista).nombre, 'Kit 740 47 kg');
  assert.equal(skuRepetido('pg30', lista).eliminado, true);
  assert.equal(skuRepetido('BL-10L-RO', lista), null);
  assert.equal(skuRepetido('   ', lista), null);
});

test('el aviso dice cuál producto es', () => {
  assert.equal(avisoSkuRepetido(skuRepetido('bl-10l-az', lista)), 'Ese SKU ya existe: BL-10L-AZ · Balde 10 L azul.');
  assert.match(avisoSkuRepetido(skuRepetido('PG30', lista)), /dado de baja/);
  assert.equal(avisoSkuRepetido(null), '');
});
