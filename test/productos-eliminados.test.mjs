import test from 'node:test';
import assert from 'node:assert/strict';
import { sinEliminados, avisoSkuExistente, normSku, cargarEliminados } from '../src/productos-eliminados.mjs';

test('Eliminar productos: lo eliminado sale de las listas y el SKU del catálogo avisa', async () => {
  const set = new Set(['TRASLADO', '1001-ENVIO']);
  assert.deepEqual(sinEliminados([{ sku: 'traslado' }, { sku: 'PU-46' }, { sku: '1001-envio ' }]).length, 3); // sin set no filtra
  assert.deepEqual(sinEliminados([{ sku: 'traslado' }, { sku: 'PU-46' }, { sku: '1001-envio ' }], set).map((r) => r.sku), ['PU-46']);
  assert.deepEqual(sinEliminados([{ codigo: 'Traslado' }, { codigo: 'X' }], set, 'codigo').map((r) => r.codigo), ['X']);
  assert.match(avisoSkuExistente('pu-46', [{ sku: 'PU-46', name: 'Espuma PU-46' }]), /Espuma PU-46/);
  assert.equal(avisoSkuExistente('MANO-OBRA', [{ sku: 'PU-46' }]), '');
  assert.equal(normSku(' ab c '), 'ABC');
  // tabla que todavía no existe: no rompe y no filtra nada
  const fake = { from: () => ({ select: () => ({ eq: () => ({ limit: async () => ({ data: null, error: { message: 'no existe' } }) }) }) }) };
  const r = await cargarEliminados(fake);
  assert.equal(r.ok, false); assert.equal(r.set.size, 0);
});
