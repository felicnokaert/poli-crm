import test from 'node:test';
import assert from 'node:assert/strict';
import { gruposTM, filasGrupo, esTamborCfg, esMaquinaCfg } from '../src/tambores.mjs';
import { aplicarCambio, camposTM, filaParaGuardar } from '../src/stock-clasificar.mjs';
import { stockMinimoNews, NOTIFY_GROUPS } from '../src/notification-prefs.mjs';
import { parseZipnova, conRespaldoZipnova, esDeUnaUnidad } from '../src/zipnova.mjs';
import { loadJsxModule } from './helpers/load-jsx.mjs';

test('Tambores y Máquinas separados; sin tildes, Máquinas = familia PURMAC; lo viejo (tambor_maquina) sigue andando', () => {
  const fams = new Map([['PM-1', 'PURMAC'], ['PM-2', 'PURMAC'], ['RE-1', 'Resinplast']]);
  let g = gruposTM(new Map([['SP-618', { tambor_maquina: true, um: 'Tambor' }]]), fams);
  assert.deepEqual([[...g.tambores], [...g.maquinas].sort(), g.porDefecto], [['SP-618'], ['PM-1', 'PM-2'], true]);
  g = gruposTM(new Map([['PM-9', { es_maquina: true }], ['PM-2', { es_maquina: false }]]), fams);
  assert.deepEqual([...g.maquinas], ['PM-9'], 'si Diego tildó alguna, entran solo las tildadas');
  g = gruposTM(new Map([['PM-2', { es_maquina: false }]]), fams);
  assert.deepEqual([...g.maquinas], ['PM-1'], 'lo destildado no entra aunque sea PURMAC');
  assert.equal(esTamborCfg({ tambor_maquina: true, um: 'Tambor' }), true);
  assert.equal(esMaquinaCfg({ tambor_maquina: true, um: 'Máquina' }), true);
});

test('stock mínimo: lo bajo el mínimo va primero y avisa (Gerencia + admins + Diego)', () => {
  const config = new Map([['A', { es_tambor: true, um: 'Tambor', presentacion: '250 kg', stock_minimo: 4, demora_dias: 30 }], ['B', { es_tambor: true, stock_minimo: 1 }]]);
  const counts = [{ sku: 'A', name: 'Poliol', depot: 'Villa Domínico', count: 2, unit: 'tambor' }, { sku: 'A', name: 'Poliol', depot: 'Mar del Plata', count: 1, unit: 'tambor' }, { sku: 'B', name: 'Iso', depot: 'Villa Domínico', count: 3, unit: 'tambor' }];
  const filas = filasGrupo(new Set(['B', 'A']), config, counts);
  assert.deepEqual(filas.map((f) => [f.sku, f.total, f.bajo]), [['A', 3, true], ['B', 3, false]]);
  assert.ok(NOTIFY_GROUPS.some(([k]) => k === 'Stock mínimo'));
  const items = stockMinimoNews(filas.map((f) => ({ ...f, grupo: 'Tambores' })), '2026-12-02');
  assert.equal(items.length, 1);
  assert.equal(items[0].title, '1 producto bajo el mínimo: Poliol', '02/12: un aviso agrupado para todos los productos');
  assert.equal(items[0].detail, 'Poliol (3 de 4)');
});

test('Clasificar: tildes separados, mínimo y demora saneados; tambor_maquina sigue = tambor o máquina', () => {
  assert.deepEqual(camposTM({ es_tambor: true, stock_minimo: '2,5', demora_dias: '400' }), { es_tambor: true, es_maquina: null, stock_minimo: 2.5, demora_dias: 365 });
  const f = aplicarCambio({ es_tambor: null, es_maquina: null }, { es_maquina: true });
  assert.equal(f.tambor_maquina, true);
  assert.equal(aplicarCambio({ es_tambor: true, es_maquina: null }, { es_tambor: false }).tambor_maquina, false);
  assert.equal(aplicarCambio({ es_tambor: null }, { um: 'Tambor' }).es_tambor, true, 'con las columnas nuevas, la unidad Tambor lo tilda');
  assert.ok(!('es_tambor' in filaParaGuardar('X', { um: 'Lata' })), 'sin la migración no se mandan columnas nuevas');
});

test('Zipnova: medidas del paquete como respaldo (la unidad) y solo para SKU de 1 unidad en el botón', () => {
  const z = parseZipnova('sku,nombre,alto_cm,ancho_cm,largo_cm,peso_kg\nPS-810ML-1,"Espuma, Penosil",25,8,8,0.9\nX-2,Sin medida,,,,\n');
  assert.deepEqual(z.get('PS-810ML-1'), { nombre: 'Espuma, Penosil', alto_cm: 25, ancho_cm: 8, largo_cm: 8, peso_kg: 0.9 });
  assert.equal(z.has('X-2'), false);
  assert.deepEqual(conRespaldoZipnova({ um: 'Lata' }, z.get('PS-810ML-1')), { um: 'Lata', caja_alto_cm: 25, caja_ancho_cm: 8, caja_largo_cm: 8, unidades_por_caja: 1, desdeZipnova: true });
  const propia = { caja_alto_cm: 26, caja_ancho_cm: 33, caja_largo_cm: 25, unidades_por_caja: 12 };
  assert.equal(conRespaldoZipnova(propia, z.get('PS-810ML-1')), propia, 'no pisa las medidas propias');
  assert.equal(esDeUnaUnidad('PS-810ML-1'), true);
  assert.equal(esDeUnaUnidad('KT-PS-810ML-12'), false);
});

test('Depósito 3D es una pestaña de Stock (solo si la persona lo puede ver)', async () => {
  const { stockExtraTabIds } = await loadJsxModule('src/StockHub.jsx');
  assert.ok(stockExtraTabIds({ deposito3d: true }).includes('deposito3d'));
  assert.ok(!stockExtraTabIds({ deposito3d: false }).includes('deposito3d'));
});
