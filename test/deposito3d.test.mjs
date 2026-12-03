import test from 'node:test';
import assert from 'node:assert/strict';
import { armarDeposito, colorFamilia, familiasDe, maqueta } from '../src/logistica/deposito3d.mjs';
import { ubicacionesDe } from '../src/logistica/preparar.mjs';
import { depotSlot } from '../src/stock-model.mjs';
import { accessAllows } from '../src/team-access.mjs';

const ubic = ubicacionesDe({ skus: { 'PU-46': { zona: 'A', pasillo: '2' } }, familias: [{ prefijo: 'BL', zona: 'B', pasillo: '10' }, { prefijo: 'RE-', zona: 'A', pasillo: '1' }, { prefijo: 'GU', zona: 'C', pasillo: '3' }] });
const fam = { 'PU-46': 'Penosil', 'BLBL-20-1': 'Baldes', 'BLNE-20-1': 'Baldes', 'RE-608-750': 'Resinas', 'RE-608-1500': 'Resinas', '3M-6001': 'EPP' };
const conteos = [
  { sku: 'PU-46', name: 'Espuma', depot: 'Villa Domínico', count: 120, unit: 'Unidad' },
  { sku: 'BLNE-20-1', name: 'Balde negro', depot: 'Villa Domínico', count: 5, unit: 'Unidad' },
  { sku: 'BLBL-20-1', name: 'Balde blanco', depot: 'Villa Domínico', count: 8, unit: 'Unidad' },
  { sku: 'RE-608-750', name: 'Resina 750', depot: 'Mar del Plata', count: 4, unit: 'Unidad' },
  { sku: '3M-6001', name: 'Cartucho', depot: 'Villa Domínico', count: 9, unit: 'Unidad' },
  { sku: 'IF-1517', name: 'Iso', depot: 'Villa Domínico', count: 2, unit: 'Tambor', kgNow: 440 },
];
const arm = (dep) => armarDeposito({ conteos, dep, ubic, familiaDe: (s) => fam[s] || '', slotDe: depotSlot });

test('depósito 3D: cada producto contado va a su zona y pasillo, por depósito, ordenado por familia', () => {
  const vd = arm('vd');
  assert.equal(vd.total, 5, 'solo lo de Villa Domínico');
  const zona = (z) => vd.zonas.find((x) => x.zona === z);
  assert.deepEqual(zona('A').pasillos.map((p) => [p.num, p.productos.map((x) => x.sku)]), [['1', []], ['2', ['PU-46']]], 'pasillos en orden numérico; el 1 se dibuja aunque esté vacío');
  assert.deepEqual(zona('B').pasillos[0].productos.map((p) => p.nombre), ['Balde blanco', 'Balde negro']);
  assert.equal(zona('C').pasillos[0].productos.length, 0, '3M no matchea GU: queda sin ubicar');
  assert.deepEqual(vd.sinUbicar.map((f) => [f.num, f.productos.map((p) => p.sku)]), [['EPP', ['3M-6001']], ['Sin familia', ['IF-1517']]]);
  assert.equal(vd.sinUbicar[1].productos[0].cantidad, 440, 'kilos si los hay');
  assert.equal(vd.ubicados, 3);
  const mdq = arm('mdq');
  assert.equal(mdq.total, 1);
  assert.equal(mdq.zonas.find((z) => z.zona === 'A').pasillos.find((p) => p.num === '1').productos[0].sku, 'RE-608-750');
});

test('depósito 3D v2: racks de 3 niveles con 2 pallets por nivel, medidas estándar y editables', async () => {
  const { medidasDe, MEDIDAS_ESTANDAR } = await import('../src/logistica/deposito3d-config.mjs');
  assert.deepEqual(familiasDe([{ familia: 'A' }, { familia: 'A' }, { familia: 'B' }]), [{ familia: 'A', n: 2 }, { familia: 'B', n: 1 }]);
  assert.equal(colorFamilia('Penosil'), colorFamilia('penosil'));
  // 02/12: Villa Domínico ya tiene sus medidas (6 m, 4 niveles, pasillo 3 m); el estándar se prueba con Mar del Plata
  assert.deepEqual((({ alto, niveles, pasillo }) => [alto, niveles, pasillo])(medidasDe('vd')), [6, 4, 3]);
  const m = medidasDe('mdq');
  assert.deepEqual([m.alto, m.niveles, m.moduloLargo, m.columna, m.profundidad, m.pasillo], [4, 3, 2.7, 0.1, 1, 1.5]);
  assert.equal(medidasDe('vd', { pasillo: '2', niveles: '2', alto: '-1' }).pasillo, 2, 'el pasillo se edita');
  assert.equal(medidasDe('vd', { alto: '-1' }).alto, MEDIDAS_ESTANDAR.alto, 'valores raros vuelven al estándar');
  // 8 productos en un pasillo: 6 lugares por módulo (3 niveles × 2) → 2 módulos
  const muchos = { zonas: [{ zona: 'A', pasillos: [{ id: 'A-1', num: '1', productos: Array.from({ length: 8 }, (_, i) => ({ sku: `S${i}`, familia: i < 4 ? 'Baldes' : 'EPP' })) }] }, { zona: 'B', pasillos: [] }], sinUbicar: [] };
  const plano = maqueta(muchos, m);
  const rack = plano.racks.find((r) => r.id === 'A-1');
  assert.equal(rack.modulos, 2);
  assert.ok(Math.abs(rack.largo - (2 * 2.8 + 0.1)) < 1e-9, '2 módulos de 2,70 + columnas de 0,10');
  assert.equal(rack.cajas.length, 8);
  const niveles = rack.cajas.slice(0, 6).map((c) => Math.round(c.y * 100));
  assert.equal(new Set(niveles).size, 3, 'el primer módulo usa los 3 niveles');
  assert.ok(rack.cajas[6].z > rack.cajas[5].z, 'el séptimo va al segundo módulo');
  assert.equal(rack.cajas[0].color, colorFamilia('Baldes'));
  assert.ok(plano.racks.some((r) => r.id === 'vacio-B' && !r.tocable), 'zona sin pasillos: un rack vacío');
  const ancho = maqueta(muchos, medidasDe('vd', { pasillo: 3 })).ancho;
  assert.ok(ancho > plano.ancho, 'un pasillo más ancho separa más los racks');
  assert.deepEqual(maqueta(arm('vd'), m).etiquetas.map((e) => e.texto), ['Zona A', 'Zona B', 'Zona C', 'Zona D', 'Zona E', 'Zona P', 'Sin ubicar']);
});

test('depósito 3D es módulo nuevo: administradores y Jefe de depósito (02/12, perfil completo); el resto no', () => {
  assert.equal(accessAllows({ role: 'admin' }, 'deposito3d'), true);
  assert.equal(accessAllows({ role: 'deposito' }, 'deposito3d'), true);
  for (const role of ['expedicion', 'comercial', 'administrativo']) assert.equal(accessAllows({ role }, 'deposito3d'), false, role);
  assert.equal(accessAllows({}, 'deposito3d'), false, 'cuentas sin perfil tampoco');
  assert.equal(accessAllows({ role: 'comercial', overrides: { deposito3d: true } }, 'deposito3d'), true, 'se habilita a mano');
});

test('2/12 galpón de Villa Domínico: todo adentro, nada pisa la losa y cada pasillo es tocable con su id', async () => {
  const { maquetaGalpon } = await import('../src/logistica/deposito3d.mjs');
  const { GALPONES, medidasDe } = await import('../src/logistica/deposito3d-config.mjs');
  const prods = (n, fam) => Array.from({ length: n }, (_, i) => ({ sku: fam + i, familia: fam }));
  const dep = { zonas: [{ zona: 'A', pasillos: [{ id: 'A-1', num: '1', productos: prods(10, 'Poliuretano') }] }, { zona: 'B', pasillos: [] }, { zona: 'C', pasillos: [] }, { zona: 'D', pasillos: [{ id: 'D-1', num: '1', productos: prods(5, 'Resinas') }] }, { zona: 'P', pasillos: [{ id: 'P-1', num: '1', productos: prods(4, 'EPP') }] }], sinUbicar: [{ id: 'SU-x', num: 'x', productos: prods(3, 'Varios') }] };
  const g = GALPONES.vd;
  const pl = maquetaGalpon(dep, medidasDe('vd'), g);
  // 02/12 (Felipe): solo los racks que hay hoy: A, B y C desde el fondo, y UNA hilera de 2 racks abajo de la losa
  assert.deepEqual([...new Set(pl.racks.filter((r) => !r.y0 && r.zona !== 'Sin ubicar' && r.zona !== 'Bajo losa').map((r) => r.zona))], ['A', 'B', 'C']);
  assert.deepEqual(pl.racks.filter((r) => r.zona === 'Bajo losa').map((r) => r.modulos), [2]);
  const { losa } = pl.edificio;
  assert.equal(losa.z1, g.largo - g.escalera.desdeFrente - g.escalera.ancho, 'la escalera empieza a 3 m del frente, pegada a la losa');
  assert.equal(losa.x1 - losa.x0, g.losa.fondo);
  for (const r of pl.racks) {
    assert.ok(r.x >= 0 && r.x + r.ancho <= g.ancho + 0.01, `${r.id} dentro a lo ancho`);
    assert.ok(r.z0 >= 0 && r.z0 + r.largo <= g.largo + 0.01, `${r.id} dentro a lo largo`);
    const pisaLosa = !r.y0 && r.zona !== 'Bajo losa' && r.x + r.ancho > losa.x0 && r.z0 + r.largo > losa.z0 && r.z0 < losa.z1;
    assert.ok(!pisaLosa, `${r.id} no queda debajo de la losa`);
  }
  const ids = pl.racks.filter((r) => r.tocable).map((r) => r.id);
  assert.ok(ids.includes('A-1') && ids.includes('P-1') && ids.includes('SU-x'));
  assert.ok(!ids.includes('D-1'), 'la zona D todavía no tiene rack dibujado');
  assert.ok(pl.racks.find((r) => r.id === 'P-1').y0 > g.losa.alto, 'la zona P va arriba de la losa');
  assert.equal(pl.fueraDeLugar, 5, 'lo de la zona D se avisa como fuera del plano');
  const a1 = pl.racks.find((r) => r.id === 'A-1');
  assert.equal(a1.cajas.length, 10);
});

test('02/12: editar el plano 3D, solo Felipe y Diego (no todos los administradores)', async () => {
  const { puedeEditarPlano3D } = await import('../src/logistica/plano3d-editores.mjs');
  for (const m of ['felipe@grupopoliplast.com.ar', 'FelipeCnokaert@gmail.com', ' diegoraul@grupopoliplast.com.ar ']) assert.equal(puedeEditarPlano3D(m), true, m);
  for (const m of ['juan@grupopoliplast.com.ar', 'david@grupopoliplast.com.ar', 'expedicion@grupopoliplast.com.ar', '', null]) assert.equal(puedeEditarPlano3D(m), false, String(m));
});
