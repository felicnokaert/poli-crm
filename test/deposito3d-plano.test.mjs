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

test('editor 2/12: espacio libre a cada lado, fijar la distancia (pasillo de 3 m) y la losa no cuenta', async () => {
  const { distancias, fijarDistancia } = await import('../src/logistica/deposito3d-plano.mjs');
  const plano = { ancho: 17, largo: 45, objetos: [
    { id: 'a', tipo: 'rack', x: 1, z: 20, rot: 0, largo: 10, prof: 1 },
    { id: 'b', tipo: 'rack', x: 5, z: 20, rot: 0, largo: 10, prof: 2 },
    { id: 'l', tipo: 'losa', x: 11.5, z: 20, rot: 90, largo: 11, prof: 5 },
  ] };
  const d = distancias(plano.objetos[1], plano);
  assert.equal(d.izquierda, 2.5, 'de 1,5 (borde de a) a 4 (borde de b)');
  assert.equal(d.derecha, 11, 'la losa es otro piso: no tapa');
  assert.deepEqual([d.fondo, d.frente], [15, 20]);
  const movido = fijarDistancia(plano.objetos[1], 'izquierda', '3', plano);
  assert.equal(movido.x, 5.5);
  assert.equal(distancias(movido, { ...plano, objetos: [plano.objetos[0], movido] }).izquierda, 3);
  assert.equal(fijarDistancia(plano.objetos[1], 'izquierda', 'x', plano), plano.objetos[1], 'valor raro no mueve');
});

test('editor 2/12: mover en grupo sin salir del galpón, separar parejo, alinear y pegar copias', async () => {
  const { moverGrupo, separar, alinear, pegar, caja, ejeDe } = await import('../src/logistica/deposito3d-plano.mjs');
  const plano = { ancho: 17, largo: 45, objetos: [
    { id: 'a', tipo: 'rack', x: 2, z: 20, rot: 0, largo: 9, prof: 1 },
    { id: 'b', tipo: 'rack', x: 4, z: 22, rot: 0, largo: 9, prof: 1 },
    { id: 'c', tipo: 'rack', x: 9, z: 18, rot: 0, largo: 9, prof: 2 },
  ] };
  const ids = ['a', 'b', 'c'];
  const lejos = moverGrupo(plano.objetos, ids, -50, 0, plano);
  assert.equal(caja(lejos[0]).x0, 0, 'el grupo frena entero contra la pared');
  assert.equal(lejos[1].x - lejos[0].x, 2, 'y no se deforma');
  assert.equal(ejeDe(plano.objetos), 'x');
  const sep = separar(plano.objetos, ids, 3, plano);
  const cs = sep.map(caja);
  assert.equal(sep[0].x, 2, 'el primero no se mueve');
  assert.equal(Math.round((cs[1].x0 - cs[0].x1) * 100) / 100, 3);
  assert.equal(Math.round((cs[2].x0 - cs[1].x1) * 100) / 100, 3);
  const al = alinear(plano.objetos, ids, 'fondo').map(caja);
  assert.ok(al.every((c) => c.z0 === al[0].z0), 'todos con el mismo fondo');
  const copias = pegar(plano.objetos.slice(0, 2), plano, 1);
  assert.equal(copias.length, 2);
  assert.ok(copias.every((o) => !ids.includes(o.id)), 'ids nuevos');
  assert.ok(copias.every((o) => caja(o).x1 <= 17 && caja(o).x0 >= 0), 'adentro del galpón');
  assert.equal(copias[0].largo, 9, 'mismas medidas');
});

test('2/12 Mar del Plata (fotos): rack del fondo con piso + 3 niveles, estantería izquierda, trasvase, mesa; altura por nivel', async () => {
  const { planoBase, alturasDe, conAlturaNivel, maquetaPlano, sanear, caja } = await import('../src/logistica/deposito3d-plano.mjs');
  const m = medidasDe('mdq');
  const p = planoBase('mdq', m, null);
  assert.deepEqual([p.ancho, p.largo], [10, 13]);
  const fondo = p.objetos.find((o) => o.id === 'rack-fondo');
  assert.equal(fondo.rot, 90, 'contra la pared del fondo');
  assert.equal(fondo.niveles, 4, 'piso + 3 niveles');
  assert.ok(['estanteria-izq', 'trasvase', 'mesa', 'escalera-movil-1', 'autoelevador'].every((id) => p.objetos.some((o) => o.id === id)));
  assert.ok(p.objetos.every((o) => { const c = caja(o); return c.x0 >= 0 && c.x1 <= 10 && c.z0 >= 0 && c.z1 <= 13; }), 'todo adentro');
  assert.deepEqual(alturasDe(fondo).alturas, [1.2, 1, 1.3, 1.5], 'el 1.er nivel sobre el piso es más bajo');
  assert.deepEqual(alturasDe({ alto: 4, niveles: 4 }).alturas, [1, 1, 1, 1]);
  const cambiado = conAlturaNivel(fondo, 0, '1,5');
  assert.equal(cambiado.alto, 5.3, 'el alto pasa a ser la suma');
  assert.equal(conAlturaNivel(fondo, 0, 'x'), fondo);
  assert.equal(sanear({ ...fondo, niveles: 3 }).alturas, undefined, 'otra cantidad de niveles: parejo');
  const dep = { zonas: [{ zona: 'A', pasillos: [{ id: 'A-1', num: '1', productos: Array.from({ length: 6 }, (_, i) => ({ sku: `S${i}`, familia: 'X' })) }] }], sinUbicar: [] };
  const rack = maquetaPlano(dep, m, p).racks.find((r) => r.id === 'A-1');
  assert.deepEqual(rack.pisos, [0, 1.2, 2.2, 3.5], 'la escena dibuja los largueros a la altura de cada nivel');
});

test('2/12 (Felipe: «¿cómo muevo los pallets de PURMAC?»): cada producto o una marca entera va al rack/nivel o al piso que se elija', async () => {
  const { planoBase, maquetaPlano, ubicar, productosDe } = await import('../src/logistica/deposito3d-plano.mjs');
  const m = medidasDe('mdq'); const plano = planoBase('mdq', m, null);
  const prods = (f, n) => Array.from({ length: n }, (_, i) => ({ sku: `${f}-${i}`, nombre: `${f} ${i}`, familia: f, cantidad: 3, unidad: 'u' }));
  const dep = { zonas: [{ zona: 'A', pasillos: [{ id: 'A-1', num: '1', productos: prods('RESINA', 2) }] }], sinUbicar: [{ id: 'SU-PURMAC', num: 'PURMAC', productos: prods('PURMAC', 5) }] };
  assert.equal(maquetaPlano(dep, m, plano).sinUbicar, 5);
  let p2 = ubicar(plano, ['purmac-0', 'PURMAC-1', 'PURMAC-2'], { obj: 'rack-fondo', nivel: 3 });
  p2 = ubicar(p2, ['PURMAC-3', 'PURMAC-4'], { piso: true, x: 6, z: 9 });
  p2 = ubicar(p2, ['RESINA-0'], { obj: 'estanteria-izq', nivel: 1 });
  const d = maquetaPlano(dep, m, p2);
  assert.equal(d.sinUbicar, 0, '«Sin ubicar» se vacía');
  const enRack = d.racks.find((r) => r.id === 'elegidos-rack-fondo');
  assert.equal(enRack.cajas.length, 3);
  assert.ok(enRack.cajas.every((c) => Math.abs(c.y - (3.5 + 0.08 + 1.5 * 0.62 / 2)) < 1e-9), 'en el nivel elegido (el de arriba)');
  assert.equal(d.racks.find((r) => r.id === 'piso-elegido-0').cajas.length, 2, 'en el piso, donde se tocó');
  assert.deepEqual(d.listas.find((l) => l.id === 'A-1').productos.map((x) => x.sku), ['RESINA-1'], 'no se dibuja dos veces');
  assert.equal(d.listas.find((l) => l.id === 'elegidos-rack-fondo').productos.length, 3, 'tocando el rack se ve qué hay');
  const lista = productosDe(dep, p2);
  assert.equal(lista.find((x) => x.sku === 'PURMAC-0').de, 'Rack A · nivel 4 (elegido)');
  assert.equal(lista.find((x) => x.sku === 'RESINA-1').de, 'Zona A · pasillo 1');
  assert.equal(lista.find((x) => x.sku === 'PURMAC-0').cantidad, 3, 'el stock no se toca');
  assert.equal(maquetaPlano(dep, m, ubicar(p2, ['PURMAC-0'], null)).sinUbicar, 1, '«Volver a su zona»');
  const sinRack = { ...p2, objetos: p2.objetos.filter((o) => o.id !== 'rack-fondo') };
  assert.equal(maquetaPlano(dep, m, sinRack).sinUbicar, 3, 'si se borra el rack, vuelven a su lugar');
});
