// 05/12 · Cobranzas con escalado (resumen, lectura de la respuesta, bloqueo de despacho) y controles del agente
// contador (importes, punto de venta, Mesa). Datos inventados.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cobranzaState, leerRespuesta, resumenReclamos, textoFreno, vencidosDespacho } from '../src/cobranza-reclamos.mjs';
import { clientBalances } from '../src/client-balances.mjs';
import { checkAmounts, checkPointsOfSale, controlesAlerts, controlesSection, ivaOf, pvOf, runControles } from '../src/control-comprobantes.mjs';
import { AREA_SECTIONS } from '../src/mesa-chica-board.mjs';

const TODAY = '2026-12-04'; // viernes
const debtor = (fecha) => ({
  key: 'POLIPLAST|10', company: 'POLIPLAST', clienteId: '10', cliente: 'ACME SA', debe: { ARS: 300000, USD: 0 },
  items: [{ id: '1', tipo: 'FCA', numero: '0006-00000001', fecha, pendiente: 300000, currency: 'ARS', days: 0, notes: [] }],
});
const reclamo = (created_at, extra = {}) => ({ id: created_at, company: 'POLIPLAST', cliente_id: '10', tipo: 'reclamo', created_at, created_by: 'b@x', created_by_name: 'Brenda', nivel: 1, ...extra });

test('resumen: reclamos, última respuesta y próximo tono', () => {
  const state = cobranzaState(debtor('2026-10-25'), [reclamo('2026-11-20T10:00:00Z', { respuesta_tipo: 'promete_fecha', fecha_prometida: '2026-12-10' })], TODAY);
  const text = resumenReclamos(state);
  assert.match(text, /^Reclamos: 1/);
  assert.match(text, /última respuesta: promete pagar en una fecha \(10\/12\)/);
  assert.match(text, /próximo tono: /);
  assert.equal(resumenReclamos(cobranzaState(debtor('2026-11-25'), [], TODAY)), 'Reclamos: 0 · próximo tono: ameno');
});

test('bloqueo de despacho: más de 30 días sin autorización; la autorización o la prórroga lo levantan', () => {
  assert.equal(cobranzaState(debtor('2026-11-10'), [], TODAY).bloqueo, false, '24 días: en plazo');
  assert.equal(cobranzaState(debtor('2026-10-30'), [], TODAY).bloqueo, true, '35 días');
  const autoriza = { id: 'a', company: 'POLIPLAST', cliente_id: '10', tipo: 'autoriza_salida', created_at: '2026-12-03T10:00:00Z', created_by: 'david@x', created_by_name: 'David', hasta: '2026-12-08' };
  const state = cobranzaState(debtor('2026-10-30'), [autoriza], TODAY);
  assert.equal(state.bloqueo, false);
  assert.ok(state.motivos.some((m) => /salida autorizada por David/.test(m)), 'queda anotado quién autorizó');
});

test('lee lo que dijo el cliente', () => {
  assert.deepEqual(leerRespuesta('te pago mañana', TODAY), { tipo: 'promete_fecha', fecha: '2026-12-05' });
  assert.deepEqual(leerRespuesta('Pasado mañana te transfiero', TODAY), { tipo: 'promete_fecha', fecha: '2026-12-06' });
  assert.deepEqual(leerRespuesta('la semana que viene', TODAY), { tipo: 'promete_fecha', fecha: '2026-12-11' }, 'el viernes de la semana que viene');
  assert.deepEqual(leerRespuesta('el miércoles sin falta', TODAY), { tipo: 'promete_fecha', fecha: '2026-12-09' });
  assert.deepEqual(leerRespuesta('a fin de mes', TODAY), { tipo: 'promete_fecha', fecha: '2026-12-31' });
  assert.deepEqual(leerRespuesta('el 15', TODAY), { tipo: 'promete_fecha', fecha: '2026-12-15' });
  assert.deepEqual(leerRespuesta('el 2', TODAY), { tipo: 'promete_fecha', fecha: '2027-01-02' }, 'día ya pasado: el mes que viene');
  assert.deepEqual(leerRespuesta('te pago el 20/1', TODAY), { tipo: 'promete_fecha', fecha: '2027-01-20' });
  assert.deepEqual(leerRespuesta('en 10 días', TODAY), { tipo: 'promete_fecha', fecha: '2026-12-14' });
  assert.equal(leerRespuesta('ya te transferí ayer', TODAY).tipo, 'pago');
  assert.equal(leerRespuesta('no estoy de acuerdo con esa factura', TODAY).tipo, 'disputa');
  assert.equal(leerRespuesta('necesito más plazo', TODAY).tipo, 'pide_prorroga');
  assert.equal(leerRespuesta('hola', TODAY), null);
});

test('vencidos para despacho: misma cuenta de saldos (corte, NC aplicada, sin ML)', () => {
  const rows = [
    { company: 'POLIPLAST', id: '1', numero: '0006-00000001', cliente_id: '10', cliente: 'ACME', tipo: 'FCA', fecha: '2026-10-20', total: 1000, saldo: 1000, moneda: '12756' },
    { company: 'POLIPLAST', id: '2', numero: '0006-00000002', cliente_id: '11', cliente: 'BETA', tipo: 'FCA', fecha: '2026-10-20', total: 500, saldo: 500, moneda: '12756' },
    { company: 'POLIPLAST', id: '3', numero: '0006-00000003', cliente_id: '11', cliente: 'BETA', tipo: 'NCA', fecha: '2026-10-25', total: -500, saldo: 500, moneda: '12756', asociado: '2' },
    { company: 'POLIPLAST', id: '4', numero: '0006-00000004', cliente_id: '12', cliente: 'GAMA', tipo: 'FCA', fecha: '2026-11-20', total: 800, saldo: 800, moneda: '12756' },
    { company: 'POLIPLAST', id: '5', numero: '0006-00000005', cliente_id: '13', cliente: 'VIEJO', tipo: 'FCA', fecha: '2025-11-20', total: 800, saldo: 800, moneda: '12756' },
    { company: 'POLIPLAST', id: '6', numero: '0006-00000006', cliente_id: '14', cliente: 'ML', tipo: 'FCB', fecha: '2026-10-01', total: 90, saldo: 90, moneda: '12756', origen: 'MercadoLibre' },
  ];
  const { clients } = clientBalances(rows, { today: TODAY });
  const list = vencidosDespacho(clients, { cuits: new Map([['POLIPLAST|10', '30-71234567-8']]) });
  assert.deepEqual(list.map((row) => row.cliente), ['ACME'], 'BETA anulada por NC, GAMA en plazo, VIEJO antes del corte, ML no cuenta');
  assert.equal(list[0].cuit, '30712345678');
  assert.equal(list[0].dias, 45);
  assert.equal(list[0].vencido_usd, 1000);
  assert.match(textoFreno({ ...list[0], motivo: 'vencida' }), /más de 30 días.*45 días.*comercial, gerencia o David/);
});

test('IVA por total ÷ neto', () => {
  assert.equal(ivaOf(1210, 1000).iva, '21');
  assert.equal(ivaOf(-1105, -1000).iva, '10.5');
  assert.equal(ivaOf(1000, 1000).iva, '0');
  assert.equal(ivaOf(1240, 1000).iva, 'otro');
  assert.equal(ivaOf(1000, null).iva, 'sin-dato');
});

const comp = (extra) => ({ company: 'POLIPLAST', id: String(Math.random()), tipo: 'FCA', numero: '0006-00000010', fecha: '2026-12-01', cliente: 'X', total: 1210, neto: 1000, saldo: 0, moneda: '12756', ...extra });

test('importes inconsistentes: graves y para confirmar', () => {
  const rows = [
    comp({ id: 'ok' }),
    comp({ id: 'cot', tipo: 'COT', total: 1210, neto: 1000 }),
    comp({ id: 'cotok', tipo: 'COT', total: 1000, neto: 1000 }),
    comp({ id: 'fsin', tipo: 'FCB', total: 1000, neto: 1000 }),
    comp({ id: 'fce', tipo: 'FCE', total: 1000, neto: 1000 }),
    comp({ id: 'neto', total: 900, neto: 1000 }),
    comp({ id: 'signo', tipo: 'NCA', total: 1210, neto: 1000 }),
    comp({ id: 'saldo', saldo: 5000 }),
    comp({ id: '105', total: 1105, neto: 1000 }),
    comp({ id: 'nd', tipo: 'NDA', total: 1000, neto: 1000 }),
    comp({ id: 'raro', total: 1240, neto: 1000 }),
    comp({ id: 'borrador', numero: '0006-00000000', total: 900, neto: 1000 }),
    comp({ id: 'lp', tipo: 'LP', total: 900, neto: 1000 }),
  ];
  const byId = Object.fromEntries(checkAmounts(rows).map((row) => [row.id, row.checks.map((check) => check.id)]));
  assert.deepEqual(Object.keys(byId).sort(), ['105', 'cot', 'fsin', 'nd', 'neto', 'raro', 'saldo', 'signo'].sort());
  assert.deepEqual(byId.cot, ['cot-con-iva']);
  assert.deepEqual(byId.fsin, ['factura-sin-iva']);
  assert.deepEqual(byId.neto, ['neto-mayor']);
  assert.ok(byId.signo.includes('signo'));
  assert.deepEqual(byId.saldo, ['saldo-mayor']);
  assert.deepEqual(byId['105'], ['factura-10-5']);
  assert.deepEqual(byId.nd, ['nd-sin-iva']);
  assert.deepEqual(byId.raro, ['iva-raro']);
  const graves = checkAmounts(rows).filter((row) => row.grave).map((row) => row.id).sort();
  assert.deepEqual(graves, ['cot', 'fsin', 'neto', 'saldo', 'signo']);
});

test('punto de venta inesperado: error de carga o punto nuevo', () => {
  assert.equal(pvOf('0006-00011425'), '0006');
  assert.equal(pvOf('sin número'), '');
  const rows = [
    comp({ numero: '0006-00000001' }),
    comp({ numero: '0060-00000001' }),
    ...Array.from({ length: 5 }, (_, i) => comp({ company: 'COMARG', numero: `0020-0000000${i}` })),
    comp({ company: 'OTRA', numero: '9999-00000001' }),
  ];
  const groups = checkPointsOfSale(rows);
  assert.deepEqual(groups.map((group) => `${group.company}|${group.pv}|${group.likely}`), ['POLIPLAST|0060|error', 'COMARG|0020|nuevo']);
});

test('alertas, Mesa y LP con TC equivocado (caso 1615 en vez de 1618)', () => {
  const rows = [
    { company: 'POLIPLAST', id: 'lp1', tipo: 'LP', numero: '0001-00001209', fecha: '2026-12-01', cliente: 'Prov', total: 1000, moneda: '12756', tc: 1615 },
    comp({ id: 'cot', tipo: 'COT', total: 1210, neto: 1000 }),
    comp({ numero: '0060-00000001' }),
  ];
  const result = runControles(rows, { rates: [{ fecha: '2026-12-01', venta: 1618 }, { fecha: '2026-11-30', venta: 1618 }] });
  assert.equal(result.summary.tc, 1);
  assert.equal(result.summary.lp, 1);
  assert.equal(result.summary.importesGraves, 1);
  assert.equal(result.summary.pvErrores, 1);
  const alerts = controlesAlerts(result);
  assert.deepEqual(alerts.map((alert) => alert.type), ['comprobante-inconsistente', 'punto-venta-inesperado']);
  assert.ok(alerts.every((alert) => alert.link.tab === 'Controles'));
  const text = controlesSection(result);
  assert.match(text, /usó 1615 y correspondía 1618/);
  assert.match(text, /COT con IVA/i);
  assert.match(text, /contador/);
  assert.match(controlesSection(null), /no se pudo leer/);
  assert.ok(AREA_SECTIONS.tesorero.includes('controles'), 'Administración y finanzas recibe los controles');
});

test('la migración del bloqueo es repetible, no borra y deja afuera a Expedición', () => {
  const sql = readFileSync(new URL('../supabase/migrations/20261205_cobranza_bloqueo_despacho.sql', import.meta.url), 'utf8');
  assert.match(sql, /create or replace view public\.cobranza_frenos with \(security_invoker = true\)/);
  assert.match(sql, /is_poliplast_oficina/);
  assert.match(sql, /'autoriza_salida'/);
  assert.doesNotMatch(sql, /\b(drop table|delete from|truncate)\b/i);
  // Las columnas viejas siguen en el mismo orden (create or replace view solo deja sumar al final).
  assert.match(sql, /select r\.company, r\.cliente_id, r\.cliente, r\.cuit, r\.frenado_at, r\.frenado_por, r\.comprobantes, r\.motivo, r\.dias/);
});
