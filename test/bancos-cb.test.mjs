import test from 'node:test';
import assert from 'node:assert/strict';
import { bancoCanon, destinoDeFila, filasCandidatas, numeroRecibo, pruebasDeCobranza, sugerenciasBancos, sumarPrueba, unirEvidencias, etiquetaDestino } from '../src/bancos-cb.mjs';
import { leerDiario } from '../src/cobros-conciliacion.mjs';

const unidades = [{ id: 'u-pp', codigo: 'POLIPLAST' }, { id: 'u-p8', codigo: 'POLIOCHO' }, { id: 'u-ms', codigo: 'MASTIN', tipo: 'tercero' }];
const cuentas = [
  { id: 'c-gal', unidad_id: 'u-pp', banco: 'Galicia', moneda: 'ARS' },
  { id: 'c-gal-usd', unidad_id: 'u-pp', banco: 'Galicia', moneda: 'USD' },
  { id: 'c-mp', unidad_id: 'u-pp', banco: 'Mercado Pago', moneda: 'ARS' },
  { id: 'c-nac1', unidad_id: 'u-pp', banco: 'Nación', moneda: 'ARS' },
  { id: 'c-nac2', unidad_id: 'u-pp', banco: 'Nación', moneda: 'ARS' },
  { id: 'c-macro8', unidad_id: 'u-p8', banco: 'Macro', moneda: 'ARS' },
];

test('bancoCanon reconoce cómo lo escribe el diario', () => {
  assert.equal(bancoCanon('mp'), 'Mercado Pago');
  assert.equal(bancoCanon('MP'), 'Mercado Pago');
  assert.equal(bancoCanon('GALICIA'), 'Galicia');
  assert.equal(bancoCanon('nacion'), 'Nación');
  assert.equal(bancoCanon('DOMINICO'), '');
  assert.equal(bancoCanon('Son cheques depositados en nuestra cuenta'), '');
});

test('numeroRecibo saca punto de venta y ceros', () => {
  assert.equal(numeroRecibo('0006-00047076'), 47076);
  assert.equal(numeroRecibo('47076'), 47076);
  assert.equal(numeroRecibo(''), 0);
});

test('leerDiario lee la columna Bco Propio', () => {
  const { filas } = leerDiario([
    ['FECHA', 'TC', 'CLIENTE', 'BANCO EMISOR', 'REF.', 'importe', 'tipo', 'CUENTA ', 'Bco Propio', 'Recibo cliente', 'Orden de Pago'],
    ['9 diciembre, 2026', '1650', 'Productora', 'Credicoop', '931929', '690,997.12', 'TRF', 'POLIPLAST ', 'GALICIA', '47120'],
  ]);
  assert.equal(filas[0].propio, 'GALICIA');
  assert.equal(filas[0].recibo, '47120');
});

test('destinoDeFila: cuenta única, ambigua y tercero', () => {
  assert.equal(destinoDeFila({ cuenta: 'POLIPLAST ', propio: 'GALICIA' }, cuentas, unidades).key, 'cuenta:c-gal');
  assert.equal(destinoDeFila({ cuenta: 'POLIPLAST', propio: 'mp' }, cuentas, unidades).key, 'cuenta:c-mp');
  const nac = destinoDeFila({ cuenta: 'POLIPLAST', propio: 'NACION' }, cuentas, unidades);
  assert.equal(nac.tipo, 'nombre');
  assert.deepEqual(nac.ambiguas, ['c-nac1', 'c-nac2']);
  assert.equal(destinoDeFila({ cuenta: 'MASTIN ', propio: '' }, cuentas, unidades).key, 'tercero:MASTIN');
  assert.equal(destinoDeFila({ cuenta: 'POLIOCHO', propio: 'CENTRAL' }, cuentas, unidades), null);
});

test('filasCandidatas: solo transferencias y depósitos con recibo', () => {
  const filas = [
    { fecha: '2026-12-09', tipo: 'TRF', recibo: '47120', importe: 10 },
    { fecha: '2026-12-09', tipo: 'ECHEQ', recibo: '47121', importe: 10 },
    { fecha: '2026-12-09', tipo: 'DEP', recibo: '6093', importe: 10 },
    { fecha: '2026-12-09', tipo: 'TRF', recibo: '', importe: 10 },
    { fecha: '2026-10-01', tipo: 'TRF', recibo: '1', importe: 10 },
  ];
  assert.deepEqual(filasCandidatas(filas, { desde: '2026-11-01' }).map((f) => f.recibo), ['47120', '6093']);
});

test('pruebasDeCobranza: mismo recibo, mismo importe, con o sin referencia', () => {
  const filas = [
    { recibo: '6093', importe: 5080000, ref: '191610', cuenta: 'POLIOCHO', propio: 'GALICIA' },
    { recibo: '6093', importe: 5880000, ref: '277661', cuenta: 'POLIOCHO', propio: 'GALICIA' },
    { recibo: '9999', importe: 5080000, ref: '191610' },
  ];
  const cob = { Numero: '0004-00006093', FormasDePago: [
    { IdBanco: 124714, Importe: 5880000, NroReferencia: '277661' },
    { IdBanco: 124714, Importe: 5080000, NroReferencia: null },
    { IdBanco: null, IdCaja: 3, Importe: 100 },
  ] };
  const p = pruebasDeCobranza(cob, filas);
  assert.equal(p.length, 2);
  assert.equal(p[0].fila.ref, '277661');
  assert.equal(p[0].conReferencia, true);
  assert.equal(p[1].fila.ref, '191610');
  assert.equal(p[1].conReferencia, false);
});

test('sugerencias: confiable con 2+ y sin otro número; dudas si hay otro', () => {
  let ev = {};
  sumarPrueba(ev, 'cuenta:c-gal', 500, 'recibo 1');
  sumarPrueba(ev, 'cuenta:c-gal', 500, 'recibo 2', true);
  sumarPrueba(ev, 'cuenta:c-mp', 27924, 'recibo 3');
  const otro = sumarPrueba({}, 'cuenta:c-mp', 111, 'recibo 4');
  ev = unirEvidencias(ev, otro);
  const s = sugerenciasBancos(ev);
  const gal = s.find((x) => x.key === 'cuenta:c-gal');
  assert.equal(gal.idBanco, 500); assert.equal(gal.pruebas, 2); assert.equal(gal.conReferencia, 1); assert.equal(gal.confiable, true);
  const mp = s.find((x) => x.key === 'cuenta:c-mp');
  assert.equal(mp.confiable, false); assert.equal(mp.otros.length, 1);
  assert.match(etiquetaDestino('cuenta:c-gal', { cuentas, unidades }), /POLIPLAST · Galicia/);
  assert.match(etiquetaDestino('tercero:MASTIN@POLIOCHO', { cuentas, unidades }), /MASTIN cobrado por POLIOCHO/);
});

test('op bancos-cb: empresa inválida y lectura de lo guardado', async () => {
  const { bancosCbOp } = await import('../lib/contabilium-bancos.mjs');
  const env = { SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'k' };
  const http = async (url) => ({ ok: true, status: 200, json: async () => (String(url).includes('crm_system_status') ? [{ detail: { at: 'hoy', empresas: { POLIPLAST: { evidencias: {} } } } }] : []), text: async () => '[]' });
  const mal = await bancosCbOp({ body: { empresa: 'MASTIN' } }, env, http);
  assert.equal(mal.status, 400);
  const leido = await bancosCbOp({ body: { leer: true } }, env, http);
  assert.equal(leido.body.at, 'hoy');
  assert.ok(leido.body.empresas.POLIPLAST);
});
