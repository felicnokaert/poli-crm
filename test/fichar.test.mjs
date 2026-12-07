import test from 'node:test';
import assert from 'node:assert/strict';
import { claveNombre, depositoCercano, distancia, estadoDelDia, hashPin, limpiarNombre, pinValido, revisarMarca, rostroValido, usuarioDePlanilla, ficharAdmin } from '../lib/fichar.mjs';
import { filtrarPersonas } from '../src/fichar.mjs';

const cara = (v = 0.1) => Array.from({ length: 128 }, (_, i) => v + i / 1000);

test('PIN: se guarda cifrado con sal y se valida', () => {
  const { salt, hash } = hashPin('1234');
  assert.notEqual(hash, '1234');
  assert.equal(pinValido('1234', salt, hash), true);
  assert.equal(pinValido('4321', salt, hash), false);
  assert.equal(pinValido('12345', salt, hash), false);
  assert.notEqual(hashPin('1234').hash, hash, 'otra sal, otro hash');
});

test('cara: 128 números válidos y distancia', () => {
  assert.equal(rostroValido(cara()), true);
  assert.equal(rostroValido([1, 2]), false);
  assert.equal(rostroValido([...cara().slice(0, 127), NaN]), false);
  assert.equal(distancia(cara(0.1), cara(0.1)), 0);
  assert.ok(distancia(cara(0.1), cara(0.2)) > 1);
});

test('orden del día: entrada, almuerzo, vuelta, salida', () => {
  assert.deepEqual(estadoDelDia([]).permitidos, ['Entrada']);
  assert.equal(estadoDelDia(['Entrada']).siguiente, 'Salida almuerzo');
  assert.deepEqual(estadoDelDia(['Entrada', 'Salida almuerzo']).permitidos, ['Vuelta almuerzo']);
  assert.deepEqual(estadoDelDia(['Entrada']).permitidos, ['Salida almuerzo', 'Salida']);
  assert.equal(estadoDelDia(['Entrada', 'Salida']).terminado, true);
});

test('una marca se frena si no corresponde, es repetida, muy seguida o sin ubicación precisa', () => {
  const base = { lat: -34.7, lon: -58.33, precision: 20, now: Date.parse('2026-12-07T12:00:00Z') };
  assert.match(revisarMarca({ ...base, tipo: 'Salida', marcadosHoy: [] }), /entrada/i);
  assert.match(revisarMarca({ ...base, tipo: 'Entrada', marcadosHoy: ['Entrada'] }), /Ya marcaste/);
  assert.match(revisarMarca({ ...base, tipo: 'Salida almuerzo', marcadosHoy: ['Entrada'], ultimaMarcaAt: '2026-12-07T11:59:30Z' }), /esperá/);
  assert.match(revisarMarca({ ...base, tipo: 'Entrada', precision: 300 }), /no es precisa/);
  assert.match(revisarMarca({ ...base, tipo: 'Entrada', lat: null }), /ubicación/);
  assert.equal(revisarMarca({ ...base, tipo: 'Entrada' }), null);
});

test('nombre: nombre y apellido; misma persona de la planilla por nombre', () => {
  assert.ok(limpiarNombre('Braian').error);
  assert.equal(limpiarNombre('  braian   sayago ').nombre, 'Braian Sayago');
  assert.equal(claveNombre('Sayago, Braián'), claveNombre('braian sayago'));
  const filas = [{ usuario_id: 'U007', nombre: 'Braian Sayago' }, { usuario_id: 'U007', nombre: 'Braian Sayago' }, { usuario_id: 'A-1', nombre: 'Braian Sayago' }];
  assert.equal(usuarioDePlanilla('Sayago Braian', filas), 'U007');
  assert.equal(usuarioDePlanilla('Otra Persona', filas), null);
});

test('depósito más cercano', () => {
  assert.equal(depositoCercano(-34.7019, -58.3373).nombre, 'Villa Domínico');
  assert.ok(depositoCercano(-34.7019, -58.3373).distancia < 30);
  assert.equal(depositoCercano(null, null), null);
});

test('la lista pone primero a los del depósito y busca por cualquier palabra', () => {
  const lista = filtrarPersonas([{ nombre: 'Marcos Pérez', deposito: 'Villa Domínico' }, { nombre: 'Braian Sayago', deposito: 'Mar del Plata' }], '', 'Mar del Plata');
  assert.equal(lista[0].nombre, 'Braian Sayago');
  assert.equal(filtrarPersonas([{ nombre: 'Marcos Pérez' }], 'perez').length, 1);
});

test('servidor: sin el módulo no deja fichar y nunca devuelve la cara ni el PIN', async () => {
  const env = { SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'k' };
  const http = async (url) => ({ ok: true, status: 200, json: async () => (String(url).includes('fichero_personas') ? [{ id: '11111111-2222-4333-8444-555555555555', nombre: 'Marcos Pérez', deposito: 'Villa Domínico', rostro: cara(), pin_hash: 'x' }] : []), text: async () => '' });
  const sinPermiso = await ficharAdmin({ body: { op: 'personas' } }, env, http, { authenticate: async () => ({ id: 'u', email: 'qa@grupopoliplast.com.ar' }), isAdmin: () => false });
  assert.equal(sinPermiso.status, 403);
  const ok = await ficharAdmin({ body: { op: 'personas' } }, env, http, { authenticate: async () => ({ id: 'u', email: 'felipe@grupopoliplast.com.ar' }), isAdmin: () => true });
  assert.equal(ok.status, 200);
  assert.deepEqual(Object.keys(ok.body.personas[0]).sort(), ['deposito', 'id', 'nombre']);
});

test('reconocer por la cara: solo si es claramente una persona', async () => {
  const { identificarCara } = await import('../lib/fichar.mjs');
  const a = { id: 'a', rostro: cara(0.1) };
  const b = { id: 'b', rostro: cara(0.5) };
  const casiA = cara(0.1).map((x, i) => (i === 0 ? x + 0.3 : x));
  assert.equal(identificarCara([a, b], casiA).p.id, 'a');
  assert.equal(identificarCara([a, b], cara(0.9)), null, 'nadie parecido');
  const gemelo = { id: 'c', rostro: cara(0.1).map((x, i) => (i === 0 ? x + 0.6 : x)) };
  assert.equal(identificarCara([a, gemelo], casiA), null, 'dos muy parecidas: no adivina');
});

test('óvalo: pide acercarse, alejarse o centrar', async () => {
  const { guiaCara } = await import('../src/fichar.mjs');
  const en = (x, y, w) => guiaCara({ box: { x, y, width: w, height: w * 1.2 }, ancho: 640, alto: 480 });
  assert.equal(guiaCara(null).ok, false);
  assert.match(en(300, 200, 60).texto, /Acercate/);
  assert.match(en(80, 0, 560).texto, /Alejate/);
  assert.match(en(20, 150, 200).texto, /Centrá/);
  assert.equal(en(220, 110, 200).ok, true);
});

test('planillaPendiente: los de la planilla que no se registraron, con su nombre más usado', async () => {
  const { planillaPendiente } = await import('../lib/fichar.mjs');
  const filas = [
    { usuario_id: 'U003', nombre: 'Marcos Giaimo' }, { usuario_id: 'U003', nombre: 'Marcos Giaimo' }, { usuario_id: 'U003', nombre: 'marcos' },
    { usuario_id: 'U001', nombre: 'Felipe Cnokaert' }, { usuario_id: 'A-1234', nombre: 'Nuevo App' }, { usuario_id: 'U005', nombre: 'Jeremias Raris' },
  ];
  assert.deepEqual(planillaPendiente(filas, [{ usuario_id: 'U001' }]), [
    { usuarioId: 'U005', nombre: 'Jeremias Raris' },
    { usuarioId: 'U003', nombre: 'Marcos Giaimo' },
  ]);
});
