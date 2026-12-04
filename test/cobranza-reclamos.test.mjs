// 04/12 · Cobranzas con tono que sube: nivel de reclamo, mensajes y frenos. Datos inventados.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  chequeFueraDePlazo, cobranzaMessage, cobranzaState, frenoFor, gestionKey, groupGestiones, nivelPorAtraso, promesaAviso, reclamoComprobantes,
} from '../src/cobranza-reclamos.mjs';

const TODAY = '2026-12-04';
const debtor = (fecha, extra = {}) => ({
  key: 'POLIPLAST|10', company: 'POLIPLAST', clienteId: '10', cliente: 'ACME SA',
  debe: { ARS: 300000, USD: 0 },
  items: [{ id: '1', tipo: 'FCA', numero: '0006-00000001', fecha, pendiente: 300000, currency: 'ARS', days: 0, notes: [] }],
  ...extra,
});
const reclamo = (created_at, extra = {}) => ({ id: created_at, company: 'POLIPLAST', cliente_id: '10', tipo: 'reclamo', created_at, created_by: 'brenda@x', created_by_name: 'Brenda', nivel: 1, ...extra });

test('nivel por atraso: hasta 30 días en plazo, después sube cada 15', () => {
  assert.deepEqual([10, 30, 31, 45, 46, 60, 61, 200].map(nivelPorAtraso), [1, 1, 2, 2, 3, 3, 4, 4]);
});

test('factura nueva sin reclamos: ameno, vence a los 30 días', () => {
  const state = cobranzaState(debtor('2026-11-25'), [], TODAY);
  assert.equal(state.nivel, 1);
  assert.equal(state.vence, '2026-12-25');
  assert.equal(state.frenada, false);
});

test('dentro del plazo no pasa de firme aunque se haya reclamado varias veces', () => {
  const g = [reclamo('2026-12-03T10:00:00Z'), reclamo('2026-11-30T10:00:00Z'), reclamo('2026-11-28T10:00:00Z')];
  const state = cobranzaState(debtor('2026-11-20'), g, TODAY);
  assert.equal(state.reclamos, 3);
  assert.equal(state.nivel, 2);
});

test('vencida y con reclamos sube; promesa incumplida la lleva a frenada', () => {
  const g = [reclamo('2026-11-20T10:00:00Z', { respuesta_tipo: 'promete_fecha', fecha_prometida: '2026-11-28' }), reclamo('2026-11-10T10:00:00Z')];
  const state = cobranzaState(debtor('2026-10-25'), g, TODAY); // 40 días: atraso → nivel 2
  assert.equal(state.nivelAtraso, 2);
  assert.equal(state.incumplidas, 1);
  assert.equal(state.nivel, 4, '1 + 2 reclamos + 1 incumplida');
  assert.equal(state.frenada, true);
  assert.ok(state.motivos.some((m) => /promesa incumplida/.test(m)));
});

test('más de 60 días sin reclamos ya es nivel 4', () => {
  assert.equal(cobranzaState(debtor('2026-09-01'), [], TODAY).nivel, 4);
});

test('prórroga vigente baja a ameno y libera la mercadería; vencida cuenta como incumplida', () => {
  const prorroga = { id: 'p', company: 'POLIPLAST', cliente_id: '10', tipo: 'prorroga', created_at: '2026-12-01T10:00:00Z', created_by: 'juan@x', created_by_name: 'Juan', hasta: '2026-12-15', fidelizado: true };
  const vigente = cobranzaState(debtor('2026-09-01'), [prorroga], TODAY);
  assert.equal(vigente.nivel, 1);
  assert.equal(vigente.frenada, false);
  assert.ok(vigente.motivos.some((m) => /prórroga de Juan hasta el 15\/12/.test(m)));
  const vencida = cobranzaState(debtor('2026-10-25'), [{ ...prorroga, hasta: '2026-12-02' }], TODAY);
  assert.equal(vencida.incumplidas, 1);
  assert.equal(vencida.nivel, 2);
});

test('autorización de salida: sigue nivel 4 pero no frenada', () => {
  const auth = { id: 'a', company: 'POLIPLAST', cliente_id: '10', tipo: 'autoriza_salida', created_at: '2026-12-03T10:00:00Z', created_by_name: 'David', hasta: '2026-12-05' };
  const state = cobranzaState(debtor('2026-09-01'), [auth], TODAY);
  assert.equal(state.nivel, 4);
  assert.equal(state.frenada, false);
});

test('reclamos de antes de la deuda actual no cuentan', () => {
  const state = cobranzaState(debtor('2026-11-25'), [reclamo('2026-06-01T10:00:00Z')], TODAY);
  assert.equal(state.reclamos, 0);
});

test('dice que pagó: ameno y pide verificar', () => {
  const state = cobranzaState(debtor('2026-09-01'), [reclamo('2026-12-03T10:00:00Z', { respuesta_tipo: 'pago' })], TODAY);
  assert.equal(state.nivel, 1);
  assert.ok(state.motivos.some((m) => /verificalo/.test(m)));
});

test('cheque: a 30 días de la emisión de la factura', () => {
  assert.equal(chequeFueraDePlazo('2026-11-01', '2026-12-01'), false);
  assert.equal(chequeFueraDePlazo('2026-11-01', '2026-12-05'), true);
  assert.match(promesaAviso({ oldest: '2026-11-01', formaPago: 'cheque', chequeFecha: '2026-12-20' }), /a más tardar el 01\/12/);
  assert.equal(promesaAviso({ oldest: '2026-11-01', formaPago: 'transferencia', fechaPrometida: '2026-12-20' }), '');
});

test('mensajes: tono sube, usan los saldos reales y nunca amenazan', () => {
  const row = debtor('2026-10-01');
  const texts = [1, 2, 3, 4].map((nivel) => cobranzaMessage(row, { nivel, incumplidas: nivel === 3 ? 1 : 0 }, { contact: 'Carlos Pérez', sender: 'Brenda López' }));
  for (const text of texts) {
    assert.match(text, /Carlos/);
    assert.match(text, /soy Brenda,/);
    assert.match(text, /FCA 0006-00000001 del 01\/10/);
    assert.match(text, /300\.000/);
    assert.doesNotMatch(text, /abogad|legal|judicial|intimaci|embarg|denunci/i);
  }
  assert.match(texts[0], /Si ya lo abonaste/);
  assert.match(texts[1], /dentro de los 30 días/);
  assert.match(texts[2], /no puedo permitir que se prolongue más/);
  assert.match(texts[2], /la fecha que habíamos quedado ya pasó/);
  assert.match(texts[3], /no podemos despachar mercadería nueva/);
  assert.match(texts[3], /este comprobante sigue pendiente/);
});

test('agrupa gestiones por empresa + ficha y guarda lo reclamado sin datos de más', () => {
  const map = groupGestiones([reclamo('2026-11-01T00:00:00Z'), reclamo('2026-12-01T00:00:00Z'), { ...reclamo('2026-12-02T00:00:00Z'), company: 'COMARG' }]);
  assert.equal(map.get(gestionKey('POLIPLAST', '10')).length, 2);
  assert.equal(map.get(gestionKey('POLIPLAST', '10'))[0].created_at, '2026-12-01T00:00:00Z');
  assert.deepEqual(reclamoComprobantes(debtor('2026-10-01')), [{ tipo: 'FCA', numero: '0006-00000001', fecha: '2026-10-01', pendiente: 300000, moneda: 'ARS' }]);
});

test('freno por CUIT o nombre (para Mostrador y presupuestos)', () => {
  const frenos = [{ cliente: 'Acme S.A.', cuit: '30712345678', frenado_at: '2026-12-02T10:00:00Z' }];
  assert.ok(frenoFor(frenos, { cuit: '30-71234567-8' }));
  assert.ok(frenoFor(frenos, { cliente: 'ACME' }));
  assert.equal(frenoFor(frenos, { cliente: 'Otra' }), null);
});

test('migración: RLS de oficina (sin expedición), vista con security_invoker', () => {
  const sql = readFileSync('supabase/migrations/20261204_cobranza_gestiones.sql', 'utf8');
  assert.match(sql, /enable row level security/);
  assert.match(sql, /\(select public\.is_poliplast_oficina\(\)\)/);
  assert.match(sql, /security_invoker = true/);
  assert.doesNotMatch(sql, /using \(true\)/i);
});
