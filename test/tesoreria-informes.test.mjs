// 07/12 · Tesorería → «Informes de la semana»: tenencias y cheques por rango, saldos P8 y MAS TIN, el mail de los lunes
// (primer día hábil de la semana, una vez, respetando la pausa) y el bloque de la pantalla. Sin red ni base reales.
import "./setup-dom.mjs"; // arma el DOM (jsdom) también si se corre este archivo solo: node --test <archivo>
import { test } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { render, waitFor, cleanup, fireEvent } from '@testing-library/react';
import { loadJsxModule } from './helpers/load-jsx.mjs';
import {
  RANGOS, rangoDe, informeTenencias, informeP8, informeMastin, cleanManual, parseImporte, tocaEnviar, informesMail, whatsapp, lunesDe, dosMonedas,
  INFORMES_ENVIO_KEY,
} from '../src/tesoreria-informes.mjs';
import { tenenciasSemanalSiToca, tesoreriaInformesAdmin } from '../lib/tesoreria-informes.mjs';
import { fixedCalendar } from '../lib/working-day.mjs';
import { MAIL_ALERTS, resolveRecipients } from '../src/mail-alerts.mjs';

const TODAY = '2026-12-07'; // lunes
const cheque = (id, importe, fecha_pago, { moneda = 'ARS', empresa = 'POLIPLAST', estado = 'en_cartera', pagoEstado = 'confirmado' } = {}) => ({
  id, nro: String(id), importe, fecha_pago, estado, pago: { estado: pagoEstado, moneda, unidad: { codigo: empresa } },
});

test('rangos de vencimiento: vencidos, esta semana, 8-15, 16-30, 31-60, más de 60 y sin fecha', () => {
  assert.deepEqual(RANGOS.map((r) => r.id), ['vencidos', 'semana', 'd15', 'd30', 'd60', 'mas60', 'sinFecha']);
  assert.equal(rangoDe('2026-12-06', TODAY), 'vencidos');
  assert.equal(rangoDe('2026-12-07', TODAY), 'semana');
  assert.equal(rangoDe('2026-12-14', TODAY), 'semana');
  assert.equal(rangoDe('2026-12-15', TODAY), 'd15');
  assert.equal(rangoDe('2026-12-22', TODAY), 'd15');
  assert.equal(rangoDe('2026-12-23', TODAY), 'd30');
  assert.equal(rangoDe('2027-01-06', TODAY), 'd30');
  assert.equal(rangoDe('2027-01-07', TODAY), 'd60');
  assert.equal(rangoDe('2027-02-05', TODAY), 'd60');
  assert.equal(rangoDe('2027-02-06', TODAY), 'mas60');
  assert.equal(rangoDe('', TODAY), 'sinFecha');
  assert.equal(rangoDe(null, TODAY), 'sinFecha');
});

test('tenencias: pesos y dólares nunca se suman; solo cheques en cartera; cajas propias', () => {
  const inf = informeTenencias({
    today: TODAY,
    cheques: [
      cheque(1, 1000, '2026-12-01'),
      cheque(2, 500, '2026-12-10'),
      cheque(3, 200, '2026-12-10', { moneda: 'USD', empresa: 'POLIOCHO' }),
      cheque(4, 9999, '2026-12-10', { estado: 'depositado' }),
      cheque(5, 7777, '2026-12-10', { pagoEstado: 'descartado' }),
      cheque(6, 300, null, { empresa: 'BENOSILIO' }),
    ],
    cajas: [
      { id: 'a', nombre: 'Efectivo Poliplast', moneda: 'ARS', saldo: 100, empresa: 'POLIPLAST', tipo: 'caja' },
      { id: 'b', nombre: 'Galicia USD', moneda: 'USD', saldo: 50, empresa: 'POLIPLAST', tipo: 'banco' },
      { id: 'c', nombre: 'Cuenta promo', moneda: 'ARS', saldo: 999, empresa: 'POLIOCHO', tipo: 'caja' },
    ],
  });
  const r = Object.fromEntries(inf.rangos.map((x) => [x.id, x]));
  assert.deepEqual(r.vencidos.total, { ARS: 1000, USD: 0 });
  assert.deepEqual(r.semana.total, { ARS: 500, USD: 200 });
  assert.equal(r.semana.cantidad, 2);
  assert.equal(r.sinFecha.cantidad, 1);
  assert.equal(inf.total.cantidad, 4);
  assert.equal(inf.total.ARS, 1800);
  assert.equal(inf.total.USD, 200);
  const p8 = inf.porEmpresa.find((e) => e.empresa === 'POLIOCHO');
  assert.deepEqual([p8.ARS, p8.USD], [0, 200]);
  // La cuenta promo no es plata disponible.
  assert.deepEqual(inf.cajas.map((c) => c.id).sort(), ['a', 'b']);
  assert.deepEqual(inf.disponible, { ARS: 100, USD: 50 });
  assert.equal(dosMonedas({ ARS: 1800, USD: 200 }), '$ 1.800 + US$ 200');
  const texto = whatsapp('tenencias', inf, TODAY);
  assert.match(texto, /\*Informe de tenencias/);
  assert.match(texto, /Disponible: \$ 100 y US\$ 50 \(no se suman\)/);
});

test('P8: sin cargar dice «sin cargar», Parte A en pesos y Parte B en dólares por separado', () => {
  const base = { cheques: [cheque(1, 1000, '2026-12-10', { empresa: 'POLIOCHO' }), cheque(2, 50, '2026-12-10', { empresa: 'POLIOCHO', moneda: 'USD' }), cheque(3, 7, '2026-12-10')], today: TODAY };
  const vacio = informeP8({ ...base, cobranzas: null, sercob: null });
  assert.equal(vacio.promo.texto, 'Sin cargar');
  assert.equal(vacio.parteA.debemos.length, 0);
  assert.equal(vacio.parteA.cheques, 1000);
  assert.equal(vacio.parteA.cobranzas, null);
  assert.equal(vacio.parteA.sercob, null);
  assert.equal(vacio.parteB.cheques, 50);
  assert.match(whatsapp('p8', vacio, TODAY), /Lo que debemos: sin cargar/);

  const lleno = informeP8({
    ...base,
    cobranzas: { ARS: { total: 2000, clientes: 3 }, USD: { total: 10, clientes: 1 } },
    sercob: { nosDebe: 400, masViejoDias: 20, sinComision: 0 },
    manual: { promo: { estado: 'a-favor', monto: 380, moneda: 'USD' }, deudasP8: [{ concepto: 'Envases', monto: '500', moneda: 'ARS', vence: '2026-12-01' }] },
  });
  assert.equal(lleno.promo.texto, 'A favor nuestro US$ 380');
  assert.equal(lleno.parteA.calle, 3000);
  assert.equal(lleno.parteA.nosDeben, 3400);
  assert.equal(lleno.parteA.debemosTotal, 500);
  assert.equal(lleno.parteA.neto, 2900);
  assert.equal(lleno.parteA.debemos[0].vencido, true);
  assert.equal(lleno.parteB.calle, 60);
  assert.equal(lleno.parteB.aFavorPromo, 380);
  assert.equal(lleno.parteB.sercob, 0);
  assert.equal(informeP8({ ...base, manual: { promo: { estado: 'cero' } } }).promo.texto, 'Estamos en 0');
});

test('MAS TIN: por empresa con el reporte de Contabilium y los vencimientos cargados a mano', () => {
  const reporte = [
    { company: 'POLIPLAST', fecha_reporte: '2026-12-04', razon_social: 'MAS-TIN S.A.', saldo: 1500000 },
    { company: 'FOAMFACTORY', fecha_reporte: '2026-12-04', razon_social: 'Mas Tin SA', saldo: 200000 },
    { company: 'POLIPLAST', fecha_reporte: '2026-12-04', razon_social: 'Otro proveedor', saldo: 9 },
  ];
  const sin = informeMastin({ reporte: null, today: TODAY });
  assert.equal(sin.empresas[0].reporte, null);
  assert.equal(sin.empresas[0].sinPagos, true);
  assert.match(whatsapp('mastin', sin, TODAY), /sin reporte subido[\s\S]*Pagos con vencimiento: sin cargar/);
  const inf = informeMastin({
    reporte, today: TODAY,
    manual: { mastinPagos: [{ empresa: 'BENOSILIO', monto: 100, vence: '2026-12-20' }, { empresa: 'BENOSILIO', monto: 50, vence: '2026-12-01', moneda: 'USD' }, { empresa: 'X', monto: 1, vence: '2026-12-20' }], mastinFavor: { POLIPLAST: { monto: 30 } } },
  });
  const [srl, ben] = inf.empresas;
  assert.equal(srl.empresa, 'POLIPLAST');
  assert.equal(srl.reporte.saldo, 1500000);
  assert.deepEqual(srl.aFavor, { monto: 30, moneda: 'ARS' });
  assert.equal(ben.reporte.saldo, 200000);
  assert.equal(ben.pagos.length, 2);
  assert.equal(ben.pagos[0].vencido, true);
  assert.deepEqual(ben.totalPagos, { ARS: 100, USD: 50 });
  assert.equal(ben.proximo.vence, '2026-12-20');
});

test('lo cargado a mano se limpia y los importes escritos a mano se leen bien', () => {
  assert.equal(parseImporte('1.234,56'), 1234.56);
  assert.equal(parseImporte('1.250.000'), 1250000);
  assert.equal(parseImporte('380'), 380);
  assert.equal(parseImporte(''), null);
  const m = cleanManual({ promo: { estado: 'raro' }, deudasP8: [{ concepto: '', monto: 5 }], mastinPagos: [{ empresa: 'POLIPLAST', monto: 5 }] });
  assert.equal(m.promo, null);
  assert.equal(m.deudasP8.length, 0);
  assert.equal(m.mastinPagos.length, 0); // sin vencimiento no entra
});

test('el mail sale el lunes o, si es feriado, el primer día hábil de la semana; una vez por semana', () => {
  assert.equal(lunesDe('2026-12-09'), '2026-12-07');
  assert.deepEqual(tocaEnviar({ today: '2026-12-07', habilHoy: true, hora: 9 }), { toca: true, semana: '2026-12-07' });
  assert.equal(tocaEnviar({ today: '2026-12-07', habilHoy: true, hora: 7 }).toca, false);
  assert.equal(tocaEnviar({ today: '2026-12-07', habilHoy: false, hora: 9 }).toca, false);
  assert.equal(tocaEnviar({ today: '2026-12-08', habilHoy: true, hora: 9, envio: { semana: '2026-12-07' } }).toca, false);
  assert.equal(tocaEnviar({ today: '2026-12-08', habilHoy: true, hora: 9, envio: { semana: '2026-11-30' } }).toca, true);
  assert.equal(tocaEnviar({ today: '2026-12-08', habilHoy: true, hora: 9, envio: { intentosSemana: '2026-12-07', intentos: 3 } }).toca, false);
  const mail = informesMail({ tenencias: informeTenencias({ today: TODAY }), p8: informeP8({ today: TODAY }), mastin: informeMastin({ today: TODAY }), today: '2026-12-08', prueba: true });
  assert.match(mail.subject, /^\[PRUEBA\] .*semana del 07\/12/);
  assert.match(mail.body, /Saldos P8[\s\S]*Saldo MAS TIN/);
});

test('aviso por mail registrado: por defecto a Felipe y Juan', () => {
  const alert = MAIL_ALERTS.find((a) => a.id === 'tenencias-semanal');
  assert.ok(alert);
  const r = resolveRecipients('tenencias-semanal', {});
  assert.equal(r.activo, true);
  assert.deepEqual(r.para, ['felipe@grupopoliplast.com.ar', 'juan@grupopoliplast.com.ar']);
});

function fakeStore(status = {}) {
  const writes = [];
  return {
    writes,
    async select(path) {
      const key = /key=eq\.([^&]+)/.exec(path)?.[1];
      if (path.startsWith('crm_system_status')) return status[key] ? [{ detail: status[key] }] : [];
      return [];
    },
    async upsert(table, rows) { writes.push(...rows); for (const row of rows) status[row.key] = row.detail; return rows; },
  };
}
const jsonResponse = (body, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => body, text: async () => JSON.stringify(body) });
const http = async () => jsonResponse([]);
const ENV = { SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'k' };
// 8/12/2026 = martes (feriado Inmaculada Concepción es martes 8; lunes 7 es puente → hábil). Probamos un lunes feriado a mano.
const MARTES_10 = Date.parse('2026-12-08T13:00:00Z'); // 10:00 ART

test('cron: lunes feriado → sale el martes; si Gmail falla queda la constancia con el intento', async () => {
  const store = fakeStore();
  const calendar = fixedCalendar({ '2026-12-07': 'feriado: prueba' }, '2026-12-08');
  const out = await tenenciasSemanalSiToca({ environment: ENV, http, now: MARTES_10, calendar, store });
  assert.equal(out.ok, false);
  assert.match(out.error, /Gmail sin configurar/);
  const row = store.writes.find((w) => w.key === INFORMES_ENVIO_KEY);
  assert.equal(row.detail.intentos, 1);
  assert.equal(row.detail.intentosSemana, '2026-12-07');
  // El lunes feriado no sale.
  const lunes = await tenenciasSemanalSiToca({ environment: ENV, http, now: Date.parse('2026-12-07T13:00:00Z'), calendar: fixedCalendar({ '2026-12-07': 'feriado: prueba' }, '2026-12-07'), store: fakeStore() });
  assert.equal(lunes.skipped, 'hoy no es día hábil');
});

test('cron: respeta la pausa global, lo apagado y lo ya enviado', async () => {
  const calendar = fixedCalendar({}, '2026-12-07');
  const now = Date.parse('2026-12-07T13:00:00Z');
  assert.equal((await tenenciasSemanalSiToca({ environment: ENV, http, now, calendar, store: fakeStore({ 'automations-pause': { paused: true } }) })).skipped, 'lo automático está en pausa');
  assert.equal((await tenenciasSemanalSiToca({ environment: ENV, http, now, calendar, store: fakeStore({ 'mail-alerts': { 'tenencias-semanal': { activo: false, para: [] } } }) })).skipped, 'apagado');
  assert.equal((await tenenciasSemanalSiToca({ environment: ENV, http, now, calendar, store: fakeStore({ [INFORMES_ENVIO_KEY]: { semana: '2026-12-07' } }) })).skipped, 'ya salió esta semana');
});

test('acción: solo administradores y Gerencia; cargar a mano y la prueba solo administradores', async () => {
  const authenticate = async (req) => req.user;
  const isAdmin = (mail) => mail === 'felipe@grupopoliplast.com.ar';
  const scope = async (mail) => ({ role: mail.startsWith('juan') ? 'gerencia' : 'comercial' });
  const call = (email, body) => tesoreriaInformesAdmin({ user: { id: 'u', email }, body }, ENV, http, { authenticate, isAdmin, scope });
  assert.equal((await call('brenda@grupopoliplast.com.ar', { op: 'read' })).status, 403);
  assert.equal((await call('juan@grupopoliplast.com.ar', { op: 'save-manual', manual: {} })).status, 403);
  assert.equal((await call('juan@grupopoliplast.com.ar', { op: 'test-mail' })).status, 403);
  const read = await call('juan@grupopoliplast.com.ar', { op: 'read' });
  assert.equal(read.status, 200);
  assert.equal(read.body.canEdit, false);
  assert.equal(read.body.tenencias.total.cantidad, 0);
});

test('pantalla: tres pestañas, «sin cargar» y copiar; oculto si el servidor dice 403', async () => {
  const { TesoreriaInformes } = await loadJsxModule('src/TesoreriaInformes.jsx');
  const data = {
    ok: true, today: TODAY, canEdit: true,
    tenencias: informeTenencias({ today: TODAY, cheques: [cheque(1, 1000, '2026-12-01')] }),
    p8: informeP8({ today: TODAY }), mastin: informeMastin({ today: TODAY }),
    manual: cleanManual({}), envio: { activo: true, para: ['felipe@grupopoliplast.com.ar'] }, errores: [],
  };
  const calls = [];
  const fetcher = async (body) => { calls.push(body); return { status: 200, json: async () => (body.op === 'test-mail' ? { ok: true, para: 'felipe@grupopoliplast.com.ar' } : data) }; };
  try {
    const view = render(React.createElement(TesoreriaInformes, { fetcher }));
    await waitFor(() => assert.ok(view.container.querySelector('[role="tablist"]')));
    assert.match(view.container.textContent, /Vencidos/);
    const tabs = view.container.querySelectorAll('[role="tab"]');
    fireEvent.click(tabs[1]);
    assert.match(view.container.textContent, /Parte A · en pesos/);
    assert.match(view.container.textContent, /sin cargar/);
    fireEvent.click(tabs[2]);
    assert.match(view.container.textContent, /Benosilio/);
    const prueba = [...view.container.querySelectorAll('button')].find((b) => b.textContent === 'Mandarme una prueba');
    fireEvent.click(prueba);
    await waitFor(() => assert.ok(calls.some((c) => c.op === 'test-mail')));
    cleanup();
    const hidden = render(React.createElement(TesoreriaInformes, { fetcher: async () => ({ status: 403, json: async () => ({}) }) }));
    await waitFor(() => assert.ok(!hidden.container.querySelector('.tes-informes')));
  } finally { cleanup(); }
});
