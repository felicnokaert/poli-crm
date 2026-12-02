import test from 'node:test';
import assert from 'node:assert/strict';
import { filasTambores, filtroTildes, medidaDe, textoConteo } from '../src/tambores.mjs';

test('2/12 Tambores y máquinas: presentación al lado de lo contado', () => {
  assert.deepEqual(medidaDe('250 kg'), { n: 250, u: 'kg' });
  assert.equal(textoConteo({ count: 3, unit: 'tambor' }, '250 kg', 'Tambor'), '3 × 250 kg = 750 kg');
  assert.equal(textoConteo({ count: 750, unit: 'kg' }, '250 kg', 'Tambor'), '750 kg ≈ 3 tambores de 250 kg');
  assert.equal(textoConteo(null, '250 kg'), 'Sin contar');
  const config = new Map([['SP-618', { tambor_maquina: true, um: 'Tambor', presentacion: '220 kg' }], ['X', { tambor_maquina: false }]]);
  const filas = filasTambores(config, [{ sku: 'sp-618', name: 'Poliol 618', depot: 'Villa Domínico', count: 2, unit: 'tambor' }]);
  assert.equal(filas.length, 1);
  assert.equal(filas[0].depositos[0].texto, '2 × 220 kg = 440 kg');
});

test('2/12 tildes de Clasificar: lo destildado no aparece; «solo lo tildado» solo con el interruptor prendido', async () => {
  const { SKU_INTERRUPTOR } = await import('../src/tambores.mjs');
  assert.equal(filtroTildes(new Map(), 'conteo'), null, 'sin tildes, todo como hoy');
  const soloNo = filtroTildes(new Map([['A', { conteo: false }]]), 'conteo');
  assert.equal(soloNo('a'), false); assert.equal(soloNo('B'), true);
  const unTilde = new Map([['A', { conteo: true }], ['B', { conteo: null }]]);
  assert.equal(filtroTildes(unTilde, 'conteo'), null, 'con el interruptor apagado, un tilde no esconde el resto');
  unTilde.set(SKU_INTERRUPTOR, { conteo: true });
  const conSi = filtroTildes(unTilde, 'conteo');
  assert.equal(conSi('A'), true); assert.equal(conSi('B'), false);
  assert.equal(filtroTildes(new Map([[SKU_INTERRUPTOR, { dosificado: true }]]), 'dosificado'), null, 'prendido pero sin nada tildado: todo como hoy');
});
