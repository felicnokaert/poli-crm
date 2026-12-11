import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CHEQUE_PROMPT, avisosDeCheques, chequesParaReleer, controlarCheque, cuitValido, letrasANumero, revisarCheques, unirCheque,
} from '../lib/recibos-cheques.mjs';
import { leerArchivo, normalizarCheque, guardarLectura } from '../lib/recibos-lector.mjs';

// CUIT válido armado con el dígito verificador (los de la prueba son inventados).
const conVerificador = (diez) => {
  const pesos = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2];
  const r = 11 - (pesos.reduce((a, p, i) => a + p * Number(diez[i]), 0) % 11);
  return `${diez}${r === 11 ? 0 : r === 10 ? 9 : r}`;
};

test('cheques: importe en letras → número', () => {
  assert.equal(letrasANumero('Doscientos cincuenta mil'), 250000);
  assert.equal(letrasANumero('UN MILLÓN'), 1000000);
  assert.equal(letrasANumero('un millón cuatrocientos mil con cero centavos'), 1400000);
  assert.equal(letrasANumero('Setecientos ochenta y siete mil sesenta con 92/100'), 787060.92);
  assert.equal(letrasANumero('Dos millones novecientos veintitrés mil trescientos sesenta'), 2923360);
  assert.equal(letrasANumero('pesos veintiún mil quinientos con cincuenta centavos'), 21500.5);
  assert.equal(letrasANumero(''), null);
  assert.equal(letrasANumero('ilegible'), null);
});

test('cheques: CUIT con dígito verificador', () => {
  assert.equal(cuitValido('30-71576484-5'), true);
  assert.equal(cuitValido('30715764846'), false);
  assert.equal(cuitValido('99715764845'), false);
  assert.equal(cuitValido('123'), false);
});

test('cheques: cada cheque se controla solo (números vs letras, fechas, CUIT)', () => {
  const bien = { nro: '86224355', banco: 'Credicoop', importe: 1400000, importe_letras: 'un millón cuatrocientos mil', fecha_emision: '2026-12-04', fecha_pago: '2027-02-04', librador_cuit: conVerificador('3070000001') };
  assert.deepEqual(controlarCheque(bien, { hoy: '2026-12-11' }).dudas, []);
  const letrasDistintas = controlarCheque({ ...bien, importe: 140000 }).dudas;
  assert.match(letrasDistintas[0], /en números dice \$ 140\.000,00 y en letras \$ 1\.400\.000,00/);
  assert.match(controlarCheque({ ...bien, fecha_pago: '2026-11-01' }).dudas.join(), /anterior a la de emisión/);
  assert.match(controlarCheque({ ...bien, librador_cuit: '30700000010' }).dudas.join(), /dígito verificador/);
  const desdeLetras = controlarCheque({ ...bien, importe: null });
  assert.equal(desdeLetras.cheque.importe, 1400000);
  assert.match(desdeLetras.dudas[0], /tomado de las letras/);
});

test('cheques: el total es la suma y solo el cheque que falla queda con dudas', () => {
  const d = {
    documento: 'comprobante_pago', tipo: 'cheque', importe: null, confianza: 0.3,
    cheques: [
      { nro: '00036361', banco: 'Nación', importe: 250000, importe_letras: 'doscientos cincuenta mil', fecha_emision: '2026-12-02', fecha_pago: '2026-07-22', es_electronico: false },
      { nro: '34053938', banco: 'Galicia', importe: 1000000, importe_letras: 'un millón', fecha_emision: '2026-12-03', fecha_pago: '2027-01-20', es_electronico: false },
    ],
  };
  const r = revisarCheques(d, { hoy: '2026-12-11' });
  assert.equal(r.importe, 1250000);
  assert.equal(r.cheques[0].dudas.length, 1); // pago antes que emisión
  assert.deepEqual(r.cheques[1].dudas, []);
  assert.ok(r.confianza <= 0.5);
  const avisos = avisosDeCheques(r);
  assert.equal(avisos.length, 1);
  assert.match(avisos[0], /cheque Nº 00036361 \(Nación\)/);
  // todo cierra: deja de ser «dudosa» aunque la IA haya dado poca confianza
  const ok = revisarCheques({ ...d, cheques: [d.cheques[1]] }, { hoy: '2026-12-11' });
  assert.ok(ok.confianza >= 0.85);
  assert.equal(ok.referencia, '34053938');
  // boleta de depósito: el importe es el total depositado, no se toca
  assert.equal(revisarCheques({ ...d, tipo: 'deposito', importe: 5 }, { hoy: '2026-12-11' }).importe, 5);
  // e-cheq: no se toca
  assert.equal(revisarCheques({ tipo: 'echeq', importe: 7, cheques: [{ nro: '1', importe: 3, es_electronico: true }] }).importe, 7);
});

test('cheques: qué se vuelve a leer y cómo se junta', () => {
  const d = { documento: 'comprobante_pago', tipo: 'cheque', cheques: [{ nro: '1', banco: 'Macro', es_electronico: false }, { nro: '2', banco: 'Nación', importe: 5, fecha_emision: '2026-12-01', fecha_pago: '2026-12-01', librador_nombre: 'X', es_electronico: false }] };
  assert.deepEqual(chequesParaReleer(d, { hoy: '2026-12-11' }).map((x) => x.indice), [0]);
  assert.deepEqual(chequesParaReleer({ ...d, tipo: 'transferencia' }), []);
  const unido = unirCheque({ nro: '1', importe: 100, importe_letras: 'mil' }, { nro: '1', importe: 1000, importe_letras: 'mil', fecha_pago: '2027-01-01', librador_nombre: 'ACME' });
  assert.equal(unido.importe, 1000); // la segunda cierra con sus letras
  assert.equal(unido.fecha_pago, '2027-01-01');
  assert.equal(normalizarCheque('{"nro":"7","importe":"2.923.360,00","fecha_emision":"2026-10-26","es_pago_diferido":false}').fecha_pago, '2026-10-26');
});

// La foto real del 11/12: 6 cheques físicos. La primera lectura trae solo los números; la segunda pasada lee cada uno.
const SEIS = [
  { nro: '00036361', banco: 'Banco de la Nación Argentina', importe: 250000, importe_letras: 'doscientos cincuenta mil', fecha_emision: '2026-07-22', fecha_pago: '2026-08-22', librador_nombre: 'PERALTA CLAUDIO SANTIAGO', librador_cuit: conVerificador('2015675754') },
  { nro: '34053938', banco: 'Galicia', importe: 1000000, importe_letras: 'un millón', fecha_emision: '2026-08-20', fecha_pago: '2026-12-03', librador_nombre: 'BROVERSAS', librador_cuit: conVerificador('3071476381') },
  { nro: '86224355', banco: 'Credicoop', importe: 1400000, importe_letras: 'un millón cuatrocientos mil', fecha_emision: '2026-12-04', fecha_pago: '2027-02-04', librador_nombre: 'WAGON SRL', librador_cuit: conVerificador('3070726636') },
  { nro: '86224354', banco: 'Credicoop', importe: 1400000, importe_letras: 'un millón cuatrocientos mil', fecha_emision: '2026-12-04', fecha_pago: '2027-01-04', librador_nombre: 'WAGON SRL', librador_cuit: conVerificador('3070726636') },
  { nro: '00000977', banco: 'Banco de la Nación Argentina', importe: 787060.92, importe_letras: 'setecientos ochenta y siete mil sesenta con 92/100', fecha_emision: '2026-12-02', fecha_pago: '2026-12-12', librador_nombre: 'RUSSO GUSTAVO GUILLERMO', librador_cuit: conVerificador('2014639553') },
  { nro: '69954738', banco: 'Macro', importe: 2923360, importe_letras: 'dos millones novecientos veintitrés mil trescientos sesenta', fecha_emision: '2026-10-26', fecha_pago: '2026-12-26', librador_nombre: 'SCAVIS SAS', librador_cuit: conVerificador('3071727726') },
];

function iaSimulada() {
  const pedidos = [];
  const http = async (url, init = {}) => {
    const body = JSON.parse(init.body);
    pedidos.push(body);
    const ask = body.messages[0].content[1].text;
    let respuesta;
    if (body.system === CHEQUE_PROMPT) {
      const c = SEIS.find((x) => ask.includes(x.nro));
      respuesta = { ...c, es_pago_diferido: true, confianza: 0.9 };
    } else {
      respuesta = { documento: 'comprobante_pago', tipo: 'cheque', importe: null, confianza: 0.3, cheques: SEIS.map((c) => ({ nro: c.nro, banco: c.banco, es_electronico: false })) };
    }
    return new Response(JSON.stringify({ content: [{ type: 'text', text: JSON.stringify(respuesta) }], stop_reason: 'end_turn', usage: { input_tokens: 3000, output_tokens: 300 } }), { status: 200 });
  };
  return { http, pedidos };
}

test('lector: foto con 6 cheques físicos → un cheque por renglón, total = suma, sin «dudosa»', async () => {
  const { http, pedidos } = iaSimulada();
  const r = await leerArchivo({ environment: { ANTHROPIC_API_KEY: 'sk-test' }, http, mime: 'image/jpeg', data: 'AAAA', nombre: 'WhatsApp Image 2026-12-11.jpeg', now: Date.parse('2026-12-11T15:00:00Z') });
  assert.ok(!r.error, r.error);
  assert.equal(pedidos.length, 7); // 1 general + 6 de a un cheque
  assert.equal(pedidos[0].output_config.effort, 'medium'); // foto: más esfuerzo
  assert.equal(r.datos.cheques.length, 6);
  assert.equal(r.datos.importe, 7760420.92);
  assert.deepEqual(r.datos.cheques.map((c) => c.importe), [250000, 1000000, 1400000, 1400000, 787060.92, 2923360]);
  assert.equal(r.datos.cheques[0].fecha_pago, '2026-08-22');
  assert.equal(r.datos.cheques[5].librador_nombre, 'SCAVIS SAS');
  assert.ok(r.datos.cheques.every((c) => c.dudas.length === 0));
  assert.ok(r.datos.confianza >= 0.85);
  assert.ok(r.usd > 0);
});

test('lector: PDF no hace segunda pasada y sigue con esfuerzo bajo', async () => {
  const { http, pedidos } = iaSimulada();
  await leerArchivo({ environment: { ANTHROPIC_API_KEY: 'sk-test' }, http, mime: 'application/pdf', data: 'AAAA', nombre: 'x.pdf' });
  assert.equal(pedidos.length, 1);
  assert.equal(pedidos[0].output_config.effort, 'low');
});

test('lector: el aviso nombra solo el cheque que no cierra', async () => {
  const calls = [];
  const base = {
    get: async () => [], insert: async (t, rows) => { calls.push(['insert', t, rows]); return [{ id: 'x' }]; },
    update: async (t, f, row) => { calls.push(['update', t, row]); return [{}]; }, rpc: async () => [],
  };
  const d = revisarCheques({ documento: 'comprobante_pago', tipo: 'cheque', cheques: [
    { ...SEIS[2], es_electronico: false }, { ...SEIS[3], importe: 140000, es_electronico: false },
  ] }, { hoy: '2026-12-11' });
  const res = await guardarLectura(base, { pagoId: 'p1', path: 'a/b.jpg', nombre: 'b.jpg', d, hoy: '2026-12-11' });
  assert.match(res.aviso, /cheque Nº 86224354 \(Credicoop\): en números dice/);
  const motivo = calls.filter(([op, t, row]) => op === 'update' && t === 'pagos' && row.sugerencia_motivo).pop()[2].sugerencia_motivo;
  assert.doesNotMatch(motivo, /La lectura salió dudosa/);
  const cheques = calls.find(([op, t]) => op === 'insert' && t === 'cheques')[2];
  assert.equal(cheques.length, 2);
  assert.ok(!('dudas' in cheques[0])); // la tabla cheques recibe solo sus columnas
});
