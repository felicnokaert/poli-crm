// 6/12 (Felipe): Clasificar con Repuesto y Preparador, medidas del paquete en un solo lugar, sin «Zipnova» a la vista.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { filaParaGuardar, filtrarMas, paqueteCompleto } from '../src/stock-clasificar.mjs';
import { conUbicacion, ubicacionSku } from '../src/logistica/ubicaciones-sku.mjs';
import { gruposTM, separarMaquinas } from '../src/tambores.mjs';

test('Repuesto: sin la columna no se manda a la base; con ella se guarda sí/no/sin decidir', () => {
  assert.ok(!('es_repuesto' in filaParaGuardar('A', { um: 'Caja' })), 'una fila sin es_repuesto no lo incluye (la base puede no tener la columna)');
  assert.equal(filaParaGuardar('A', { es_repuesto: true }).es_repuesto, true);
  assert.equal(filaParaGuardar('A', { es_repuesto: false }).es_repuesto, false);
  assert.equal(filaParaGuardar('A', { es_repuesto: '' }).es_repuesto, null);
});

test('Repuesto: filtro sí/no/sin decidir y el tilde manda sobre el nombre al separar máquinas de repuestos', () => {
  const rows = [{ sku: 'A' }, { sku: 'B' }, { sku: 'C' }];
  const config = new Map([['A', { es_repuesto: true }], ['B', { es_repuesto: false }]]);
  assert.deepEqual(filtrarMas(rows, config, { es_repuesto: 'si' }).map((r) => r.sku), ['A']);
  assert.deepEqual(filtrarMas(rows, config, { es_repuesto: 'no' }).map((r) => r.sku), ['B']);
  assert.deepEqual(filtrarMas(rows, config, { es_repuesto: 'sin' }).map((r) => r.sku), ['C']);
  const g = gruposTM(new Map([['R1', { es_repuesto: true }]]), new Map());
  assert.ok(g.maquinas.has('R1'), 'un repuesto tildado entra al grupo de máquinas y repuestos');
  const { maquinas, repuestos } = separarMaquinas([
    { sku: 'X', nombre: 'Máquina Graco', repuesto: true },
    { sku: 'Y', nombre: 'Kit de reparación', repuesto: false },
    { sku: 'Z', nombre: 'O-ring', repuesto: null },
  ]);
  assert.deepEqual(repuestos.map((f) => f.sku).sort(), ['X', 'Z']);
  assert.deepEqual(maquinas.map((f) => f.sku), ['Y']);
});

test('Preparador: se guarda por SKU junto a zona y pasillo, sin perder lo que ya estaba, y se filtra', () => {
  const v1 = conUbicacion({}, ['sku-1'], { zona: 'a', pasillo: '3', prep: 'Neyen' });
  assert.deepEqual(ubicacionSku('SKU-1', v1).propia, { zona: 'A', pasillo: '3', prep: 'Neyen' });
  const v2 = conUbicacion(v1, ['SKU-1'], { zona: 'B' });
  assert.equal(ubicacionSku('SKU-1', v2).prep, 'Neyen', 'cambiar la zona no toca el preparador');
  const v3 = conUbicacion(v2, ['SKU-1'], { prep: '' });
  assert.equal(ubicacionSku('SKU-1', v3).propia.prep, '');
  assert.equal(ubicacionSku('SKU-1', v3).zona, 'B');
  const filas = [{ sku: 'SKU-1' }, { sku: 'SKU-2' }];
  const ubicDe = (sku) => ubicacionSku(sku, v2);
  assert.deepEqual(filtrarMas(filas, new Map(), { prep: 'Neyen' }, ubicDe).map((r) => r.sku), ['SKU-1']);
  assert.deepEqual(filtrarMas(filas, new Map(), { prep: '-' }, ubicDe).map((r) => r.sku), ['SKU-2']);
});

test('Medidas del paquete: completas solo con alto, ancho, largo y peso; el filtro «faltan» las encuentra', () => {
  const completa = { paquete_alto_cm: 10, paquete_ancho_cm: 20, paquete_largo_cm: 30, paquete_peso_kg: 1.5 };
  assert.equal(paqueteCompleto(completa), true);
  assert.equal(paqueteCompleto({ ...completa, paquete_peso_kg: null }), false);
  assert.equal(paqueteCompleto({}), false);
  const rows = [{ sku: 'A' }, { sku: 'B' }];
  const config = new Map([['A', completa]]);
  assert.deepEqual(filtrarMas(rows, config, { medidas: 'faltan' }).map((r) => r.sku), ['B']);
  assert.deepEqual(filtrarMas(rows, config, { medidas: 'completas' }).map((r) => r.sku), ['A']);
});

test('Clasificar: ningún texto visible dice Zipnova y las medidas tienen un solo lugar', () => {
  const src = readFileSync(new URL('../src/StockClasificar.jsx', import.meta.url), 'utf8')
    .split('\n').filter((l) => !/^\s*(\/\/|\/\*|\{\/\*)/.test(l)).join('\n')
    .replace(/import \{ cargarZipnova \}[^\n]*\n/, '').replace(/cargarZipnova\(\)/g, '');
  assert.doesNotMatch(src, /zipnova/i);
  assert.match(src, /Medidas del paquete \(/, 'un botón arriba con cuántos faltan');
  assert.match(src, /✓ medidas/);
  assert.match(src, /falta medidas/);
  assert.doesNotMatch(src, /Completar medidas/, 'sin el segundo «Completar medidas»');
});

test('Costos a mano ya no es pestaña de Stock y Tambores y máquinas no se repite para Gerencia', async () => {
  const { STOCK_TABS } = await import('../src/screen-tabs.mjs');
  assert.ok(!STOCK_TABS.some((t) => t.id === 'costos-a-mano'));
  const { ROLES } = await import('../src/poliplast-app-plan.mjs');
  const mods = (id) => ROLES.find((r) => r.id === id).modules;
  assert.ok(!mods('gerencia').includes('tambores'), 'Gerencia ya lo ve en su tablero');
  for (const id of ['expedicion', 'deposito']) assert.ok(mods(id).includes('tambores'), id);
  const app = readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8');
  // 06/12 (Felipe: «en modo administrador quiero ver absolutamente todo»): Gerencia no lo repite, el administrador sí lo ve.
  assert.match(app, /id === "tambores" && previewAccess\.role !== "admin" && accessAllows\(previewAccess, "gerencia"\)/, 'Gerencia no lo repite; el administrador sí lo ve');
  assert.match(app, /<GerenciaStock supabase=\{supabase\} deposito=/);
});
