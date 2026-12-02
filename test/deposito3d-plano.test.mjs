import test from 'node:test';
import assert from 'node:assert/strict';
import { GALPONES, medidasDe } from '../src/logistica/deposito3d-config.mjs';
import { dentro, huella, maquetaPlano, objetoNuevo, planoBase, sanear } from '../src/logistica/deposito3d-plano.mjs';

const prods = (n, fam = 'Baldes') => Array.from({ length: n }, (_, i) => ({ sku: `S${i}`, familia: fam }));
const dep = { zonas: [{ zona: 'A', pasillos: [{ id: 'A-1', num: '1', productos: prods(3) }] }, { zona: 'P', pasillos: [{ id: 'P-1', num: '1', productos: prods(2, 'EPP') }] }, { zona: 'Z', pasillos: [{ id: 'Z-1', num: '1', productos: prods(4) }] }], sinUbicar: [{ id: 'su-EPP', num: 'EPP', productos: prods(2, 'EPP') }] };

test('plano de fábrica de Villa Domínico: galpón 17×45, racks A/B/C, losa P, escalera, una hilera bajo la losa', () => {
  const m = medidasDe('vd');
  const p = planoBase('vd', m, GALPONES.vd);
  assert.deepEqual([p.ancho, p.largo], [17, 45]);
  const tipos = p.objetos.map((o) => o.tipo);
  assert.deepEqual(tipos.filter((t) => t === 'rack').length, 3);
  assert.equal(tipos.filter((t) => t === 'losa').length, 1);
  assert.equal(tipos.filter((t) => t === 'escalera').length, 1);
  assert.equal(tipos.filter((t) => t === 'estanteria').length, 1, 'bajo la losa: una sola hilera');
  for (const o of p.objetos) { const h = huella(o); assert.ok(o.x - h.ancho / 2 >= -1e-9 && o.x + h.ancho / 2 <= 17 + 1e-9 && o.z - h.largo / 2 >= -1e-9 && o.z + h.largo / 2 <= 45 + 1e-9, `${o.id} dentro del galpón`); }
  const mdq = planoBase('mdq', medidasDe('mdq'), null);
  assert.ok(mdq.objetos.filter((o) => o.tipo === 'rack').length >= 1, 'Mar del Plata también tiene plano');
});

test('editor: medidas saneadas, giro cambia la huella y nada se sale del galpón', () => {
  const plano = { ancho: 10, largo: 20, objetos: [] };
  const r = sanear({ id: 'r', tipo: 'rack', x: 5, z: 5, rot: 0, largo: '-3', prof: 'x', alto: '4', niveles: '2.6', lados: 2 });
  assert.ok(r.largo > 0 && r.prof > 0 && r.alto === 4 && Number.isInteger(r.niveles) && r.niveles >= 1);
  const largo = { ...r, largo: 8, prof: 1 };
  assert.deepEqual(huella({ ...largo, rot: 90 }), { ancho: 8, largo: 1 });
  const afuera = dentro({ ...largo, x: 50, z: -50 }, plano);
  const h = huella(afuera);
  assert.ok(afuera.x + h.ancho / 2 <= 10 + 1e-9 && afuera.z - h.largo / 2 >= -1e-9);
  const nuevo = objetoNuevo('rack', plano, medidasDe('mdq'));
  assert.equal(nuevo.tipo, 'rack');
  assert.ok(nuevo.id && nuevo.niveles >= 1);
});

test('3D desde el plano: productos en su rack, zona P en la losa, zona sin rack cuenta como fuera de lugar', () => {
  const m = medidasDe('vd');
  const plano = { ancho: 17, largo: 45, objetos: [
    { id: 'rack-A', tipo: 'rack', zona: 'A', x: 3, z: 20, rot: 90, largo: 9, prof: 1, alto: 6, niveles: 4, lados: 1 },
    { id: 'losa', tipo: 'losa', zona: 'P', x: 11.5, z: 2.5, rot: 0, largo: 5, prof: 11, alto: 3, niveles: 1, lados: 1 },
  ] };
  const d = maquetaPlano(dep, m, plano);
  const a = d.racks.find((r) => r.id === 'A-1');
  assert.equal(a.cajas.length, 3);
  assert.equal(a.rot, 90, 'el rack girado lleva su giro');
  assert.equal(d.racks.find((r) => r.id === 'P-1').cajas.length, 2, 'zona P: pallets sobre la losa');
  assert.ok(d.edificio.losa && d.edificio.losa.alto === 3);
  assert.equal(d.fueraDeLugar, 4, 'zona Z sin rack: 4 fuera de lugar');
  assert.ok(d.racks.some((r) => r.id === 'su-EPP'), 'sin ubicar: en el piso, adelante');
  const sinLosa = maquetaPlano(dep, m, { ...plano, objetos: plano.objetos.filter((o) => o.tipo !== 'losa') });
  assert.equal(sinLosa.edificio.losa, null);
  assert.equal(sinLosa.fueraDeLugar, 6, 'sin losa, lo de P también queda fuera de lugar');
});
