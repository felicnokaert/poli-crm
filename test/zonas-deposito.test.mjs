// 03/12 (Diego): «Zonas del depósito» editables por depósito; zona y pasillo se eligen de la lista; el 3D pinta cada zona.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SEMILLA_ZONAS, zonasDe, normalizarZona, validarZonas, pasillosDeZona, pasilloBase, opcionesZonas, zonasEnUso, usosDeZona, renombrarEnUbicaciones, renombres, coloresZonas, zonaNueva, codigoZona } from '../src/logistica/zonas-deposito.mjs';
import { armarDeposito } from '../src/logistica/deposito3d.mjs';

test('semilla: Villa Domínico A-E y P con pasillos 1-5; Mar del Plata vacío', () => {
  const vd = zonasDe({}, 'vd');
  assert.deepEqual(vd.map((z) => z.codigo), ['A', 'B', 'C', 'D', 'E', 'P']);
  assert.ok(vd.every((z) => z.pasillos.join() === '1,2,3,4,5' && z.activa && /^#[0-9a-f]{6}$/.test(z.color)));
  assert.deepEqual(zonasDe({}, 'mdq'), []);
  assert.equal(SEMILLA_ZONAS.mdq.length, 0);
  // con fila en la base vale lo guardado (aunque sea vacío)
  assert.deepEqual(zonasDe({ vd: [] }, 'vd'), []);
});

test('la migración siembra lo mismo que la semilla del código y no borra', () => {
  const sql = readFileSync(new URL('../supabase/migrations/20261203_deposito_zonas.sql', import.meta.url), 'utf8');
  for (const c of ['A', 'B', 'C', 'D', 'E', 'P']) assert.match(sql, new RegExp(`"codigo":"${c}"`));
  assert.match(sql, /on conflict \(deposito\) do nothing/);
  assert.match(sql, /puede_editar_deposito_layout/);
  assert.doesNotMatch(sql, /\bdelete\b|\bdrop table\b|truncate/i);
});

test('normalizar y validar: código en mayúsculas, sin duplicados, niveles acotados', () => {
  const z = normalizarZona({ codigo: ' á-1 ', nombre: 'x'.repeat(80), pasillos: ['1', '1', ' 2 ', '3-2'], niveles: 40, color: 'rojo' }, 0);
  assert.equal(z.codigo, 'A1');
  assert.equal(z.nombre.length, 40);
  assert.deepEqual(z.pasillos, ['1', '2', '32']);
  assert.equal(z.niveles, 12);
  assert.match(z.color, /^#/);
  assert.equal(codigoZona('p'), 'P');
  assert.equal(validarZonas([{ codigo: 'A' }, { codigo: 'a' }]), 'La zona «A» está dos veces.');
  assert.match(validarZonas([{ codigo: '' }]), /letra/);
  assert.equal(validarZonas([{ codigo: 'A' }, { codigo: 'B' }]), '');
});

test('pasillos con niveles (A-3-2) y base para el 3D', () => {
  assert.deepEqual(pasillosDeZona({ pasillos: ['2', '1'], niveles: 0 }), ['1', '2']);
  assert.deepEqual(pasillosDeZona({ pasillos: ['3'], niveles: 2 }), ['3', '3-1', '3-2']);
  assert.equal(pasilloBase('3-2'), '3');
  assert.equal(pasilloBase('4'), '4');
});

test('opciones para los desplegables: activas, sin repetir, y las que ya se usan no se pierden', () => {
  const config = { vd: [{ codigo: 'A', pasillos: ['1'] }, { codigo: 'B', activa: false, pasillos: ['1'] }], mdq: [{ codigo: 'A', pasillos: ['9'] }] };
  const op = opcionesZonas(config, ['Z', 'A']);
  assert.deepEqual(op.map((z) => z.codigo), ['A', 'B', 'Z']);
  assert.deepEqual(op[0].pasillos, ['1', '9']);
  assert.equal(op[1].activa, false);
  assert.equal(op[2].fuera, true);
  const uso = zonasEnUso({ skus: { X: { zona: 'a', pasillo: '2' } }, familias: [{ prefijo: 'PG', zona: 'B', pasillo: '1' }] });
  assert.deepEqual(uso.zonas, ['A', 'B']);
  assert.deepEqual(uso.pasillos.A, ['2']);
});

test('renombrar una zona actualiza SKU y familias (y nada más)', () => {
  const valor = { skus: { X: { zona: 'A', pasillo: '1', prep: 'Juan' }, Y: { zona: 'B' } }, familias: [{ prefijo: 'PG', zona: 'A' }] };
  assert.deepEqual(usosDeZona(valor, 'a'), { skus: 1, familias: 1 });
  const n = renombrarEnUbicaciones(valor, 'A', 'f');
  assert.deepEqual(n.skus.X, { zona: 'F', pasillo: '1', prep: 'Juan' });
  assert.deepEqual(n.skus.Y, { zona: 'B' });
  assert.equal(n.familias[0].zona, 'F');
  assert.equal(renombrarEnUbicaciones(valor, 'A', 'A'), valor);
  assert.deepEqual(renombres([{ _id: '1', codigo: 'A' }, { _id: '2', codigo: 'B' }], [{ _id: '1', codigo: 'F' }, { _id: '2', codigo: 'B' }, { _id: '3', codigo: 'G' }]), [{ viejo: 'A', nuevo: 'F' }]);
});

test('zona nueva: próxima letra libre; colores por zona', () => {
  assert.equal(zonaNueva(zonasDe({}, 'vd')).codigo, 'F');
  assert.equal(zonaNueva([]).codigo, 'A');
  assert.equal(coloresZonas({}, 'vd').get('A'), SEMILLA_ZONAS.vd[0].color);
});

test('3D: usa las zonas de la lista con su color, agrupa niveles en el pasillo y sin zonas vuelve a las de siempre', () => {
  const conteos = [{ sku: 'X1', name: 'X', depot: 'VD', count: 2 }, { sku: 'E1', name: 'E', depot: 'VD', count: 1 }, { sku: 'Q1', name: 'Q', depot: 'VD', count: 1 }];
  const ubic = { skus: { X1: { zona: 'A', pasillo: '3-2' }, E1: { zona: 'E', pasillo: '1' }, Q1: { zona: 'Q', pasillo: '1' } }, familias: [] };
  const dep = armarDeposito({ conteos, dep: 'vd', ubic, slotDe: () => 'vd', zonasDep: zonasDe({}, 'vd') });
  const a = dep.zonas.find((z) => z.zona === 'A');
  assert.equal(a.color, SEMILLA_ZONAS.vd[0].color);
  assert.equal(a.pasillos[0].num, '3');
  assert.equal(dep.zonas.find((z) => z.zona === 'E').pasillos[0].productos.length, 1);
  assert.equal(dep.sinUbicar.flatMap((f) => f.productos).length, 1); // Q no está en la lista
  const viejo = armarDeposito({ conteos, dep: 'vd', ubic, slotDe: () => 'vd', zonasDep: [] });
  assert.deepEqual(viejo.zonas.map((z) => z.zona), ['A', 'B', 'C', 'D', 'E', 'P']);
});

test('pantallas: Clasificar y Etiquetas eligen la zona de la lista (sin texto libre) y el 3D recibe los colores', () => {
  const clasif = readFileSync(new URL('../src/StockClasificar.jsx', import.meta.url), 'utf8');
  assert.doesNotMatch(clasif, /list="clasif-zonas"/);
  assert.match(clasif, /<ZonasDeposito /);
  assert.match(clasif, /sin zona/);
  const etq = readFileSync(new URL('../src/logistica/Etiquetas.jsx', import.meta.url), 'utf8');
  assert.doesNotMatch(etq, /ZONAS\.map/);
  assert.match(etq, /useZonasDeposito/);
  const d3 = readFileSync(new URL('../src/logistica/Deposito3D.jsx', import.meta.url), 'utf8');
  assert.match(d3, /colores=\{coloresZona\}/);
  const esc = readFileSync(new URL('../src/logistica/deposito3d-escena.js', import.meta.url), 'utf8');
  assert.match(esc, /pisoZona/);
  const editor = readFileSync(new URL('../src/logistica/ZonasDeposito.jsx', import.meta.url), 'utf8');
  assert.doesNotMatch(editor, /window\.confirm/);
});
