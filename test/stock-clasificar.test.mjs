import test from 'node:test';
import assert from 'node:assert/strict';
import { aplicarCambio, clasificado, filaParaGuardar, filtrarClasificar, opcionesPresentacion, sugerirPresentacion, sugerirUnidad } from '../src/stock-clasificar.mjs';

test('2/12 Clasificar: sugiere la unidad y la presentación por el nombre (solo sugiere)', () => {
  assert.equal(sugerirUnidad('ISO PM TAMBOR 250 KG'), 'Tambor');
  assert.equal(sugerirUnidad('Balde plástico negro 20 L'), 'Balde');
  assert.equal(sugerirUnidad('Cinta PVC rollo 50 m'), 'Rollo');
  assert.equal(sugerirUnidad('Espuma Fischer PU 750'), '');
  assert.equal(sugerirPresentacion('ISO PM TAMBOR 250 KG'), '250 kg');
  assert.equal(sugerirPresentacion('Bidón 20 lts'), '20 L');
  assert.equal(sugerirPresentacion('Guantes nitrilo x 20', 'Tira'), '20 unidades');
});

test('2/12 Clasificar: al elegir Tambor ofrece los kg, primero los que Diego ya usó', () => {
  const config = new Map([['A', { um: 'Tambor', presentacion: '225 kg' }], ['B', { um: 'Tambor', presentacion: '225 kg' }], ['C', { um: 'Tira', presentacion: '20 unidades' }]]);
  const op = opcionesPresentacion('Tambor', config);
  assert.equal(op[0], '225 kg');
  assert.ok(op.includes('250 kg') && op.includes('200 kg'));
  assert.ok(!op.includes('20 unidades'));
  assert.deepEqual(opcionesPresentacion('', config), []);
});

test('2/12 Clasificar: Tambor/Máquina tilda «Tambores y máquinas» la primera vez y completa la presentación del nombre', () => {
  const f = aplicarCambio({}, { um: 'Tambor' }, 'POLIOL 618 TAMBOR 220 KG');
  assert.equal(f.tambor_maquina, true);
  assert.equal(f.presentacion, '220 kg');
  const destildado = aplicarCambio({ um: 'Bidón', tambor_maquina: false }, { um: 'Tambor' }, '');
  assert.equal(destildado.tambor_maquina, false, 'si Diego ya lo había destildado, se respeta');
  assert.ok(clasificado(f) && !clasificado({ um: 'Tambor' }));
});

test('2/12 Clasificar: fila para la base y filtros', () => {
  const fila = filaParaGuardar(' sp-618 ', { um: 'Tambor', presentacion: ' 250 kg ', conteo: true, dosificado: undefined }, 'diegoraul@grupopoliplast.com.ar');
  assert.equal(fila.sku, 'SP-618'); assert.equal(fila.presentacion, '250 kg'); assert.equal(fila.conteo, true); assert.equal(fila.dosificado, null); assert.equal(fila.tambor_maquina, false);
  const rows = [{ sku: 'A' }, { sku: 'B' }, { sku: 'C' }];
  const config = new Map([['A', { um: 'Tambor', presentacion: '250 kg', tambor_maquina: true }], ['B', { um: 'Tira' }]]);
  assert.deepEqual(filtrarClasificar(rows, config, 'sin').map((r) => r.sku), ['B', 'C']);
  assert.deepEqual(filtrarClasificar(rows, config, 'con').map((r) => r.sku), ['A']);
  assert.deepEqual(filtrarClasificar(rows, config, 'tambores').map((r) => r.sku), ['A']);
});

test('2/12 Clasificar: familia y tipo (combo con desglose de Dosificado) solo viajan si se cargaron', async () => {
  const { tipoDe, desglose, filaParaGuardar, filtrarClasificar } = await import('../src/stock-clasificar.mjs');
  assert.equal(tipoDe({}, true), 'combo', 'un kit de Dosificado es combo aunque no se marque');
  assert.equal(tipoDe({ tipo: 'producto' }, true), 'producto', 'lo marcado a mano manda');
  assert.equal(tipoDe({}, false), 'producto');
  assert.deepEqual(desglose({ componentes: [{ descripcion: 'CATALIZADOR', kg: '0,3' }, { descripcion: 'Envase', kg: 1, unidad: 'u' }] }), [{ descripcion: 'CATALIZADOR', sku: '', cantidad: 0.3, unidad: 'kg' }, { descripcion: 'Envase', sku: '', cantidad: 1, unidad: 'u' }]);
  const sin = filaParaGuardar('a', { um: 'Tambor' });
  assert.ok(!('familia' in sin) && !('tipo' in sin), 'sin cargar no se mandan (la base todavía puede no tener las columnas)');
  const con = filaParaGuardar('a', { familia: 'Poliuretano', tipo: 'combo' });
  assert.equal(con.familia, 'Poliuretano'); assert.equal(con.tipo, 'combo');
  assert.deepEqual(filtrarClasificar([{ sku: 'A', tipo: 'combo' }, { sku: 'B', tipo: 'producto' }], new Map(), 'combos').map((r) => r.sku), ['A']);
});
