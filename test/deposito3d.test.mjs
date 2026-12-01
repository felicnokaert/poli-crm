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

test('depósito 3D: estantes por familia, color estable y maqueta con todas las zonas', () => {
  assert.deepEqual(familiasDe([{ familia: 'A' }, { familia: 'A' }, { familia: 'B' }]), [{ familia: 'A', n: 2 }, { familia: 'B', n: 1 }]);
  assert.equal(colorFamilia('Penosil'), colorFamilia('penosil'));
  const m = maqueta(arm('vd'));
  assert.deepEqual(m.etiquetas.map((e) => e.texto), ['Zona A', 'Zona B', 'Zona C', 'Zona D', 'Zona P', 'Sin ubicar']);
  assert.ok(m.cajas.some((c) => c.id === 'A-2' && c.estantes[0].familia === 'Penosil'));
  assert.ok(m.cajas.some((c) => c.id === 'vacio-D'), 'zona sin pasillos: un piso marcado');
  assert.ok(m.ancho > 0);
});

test('depósito 3D es módulo nuevo: solo administradores hasta que Felipe lo habilite', () => {
  assert.equal(accessAllows({ role: 'admin' }, 'deposito3d'), true);
  for (const role of ['deposito', 'expedicion', 'comercial', 'administrativo']) assert.equal(accessAllows({ role }, 'deposito3d'), false, role);
  assert.equal(accessAllows({}, 'deposito3d'), false, 'cuentas sin perfil tampoco');
  assert.equal(accessAllows({ role: 'deposito', overrides: { deposito3d: true } }, 'deposito3d'), true, 'se habilita a mano');
});
