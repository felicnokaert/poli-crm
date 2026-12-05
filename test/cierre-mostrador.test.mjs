import test from 'node:test';
import assert from 'node:assert/strict';
import { armarRendicion, debeMandar, esCajaMostrador, filasExcel, lineaDeCaja, mailRendicion } from '../src/cierre-mostrador.mjs';
import { excelRendicion, mandarRendicion, rendicionSiToca } from '../lib/cierre-mostrador.mjs';
import { fixedCalendar } from '../lib/working-day.mjs';
import { MAIL_ALERTS, resolveRecipients } from '../src/mail-alerts.mjs';

const CAJAS = [
  { id: 'r-ars', nombre: 'Caja Resinplast MdP (pesos)', tipo: 'caja', moneda: 'ARS', activa: true },
  { id: 'r-usd', nombre: 'Caja Resinplast MdP (dólares)', tipo: 'caja', moneda: 'USD', activa: true },
  { id: 'i-ars', nombre: 'Caja Imperpur MdP', tipo: 'caja', moneda: 'ARS', activa: true },
  { id: 'banco', nombre: 'Banco Galicia', tipo: 'banco', moneda: 'ARS', activa: true },
  { id: 'promo', nombre: 'Cuenta promo', tipo: 'caja', moneda: 'ARS', activa: true },
];
const SALDOS = [
  { caja_id: 'r-ars', apertura: 0, entradas: 100000, salidas: 0, cierre: 100000 },
  { caja_id: 'r-usd', apertura: 0, entradas: 0, salidas: 0, cierre: 0 },
  { caja_id: 'i-ars', apertura: 0, entradas: 30000, salidas: 0, cierre: 30000 },
  { caja_id: 'banco', apertura: 0, entradas: 5, salidas: 0, cierre: 999999 },
];
const CIERRES = [
  { caja_id: 'r-ars', saldo_sistema: 100000, saldo_contado: 100000, diferencia: 0, cerrado_por: 'u1', billetes: { moneda: 'ARS', detalle: { 20000: 5 }, total: 100000 } },
  { caja_id: 'i-ars', saldo_sistema: 30000, saldo_contado: 29000, diferencia: -1000, cerrado_por: 'u1', billetes: { moneda: 'ARS', detalle: { 10000: 2, 2000: 4, 1000: 1 }, total: 29000 } },
];

test('solo las cajas de efectivo del Mostrador entran (Resinplast MdP e Imperpur)', () => {
  assert.equal(lineaDeCaja(CAJAS[0]), 'resinplast');
  assert.equal(lineaDeCaja(CAJAS[2]), 'imperpur');
  assert.equal(esCajaMostrador(CAJAS[3]), false);
  assert.equal(esCajaMostrador(CAJAS[4]), false);
  assert.equal(esCajaMostrador({ ...CAJAS[0], activa: false }), false);
});

test('la rendición suma billetes, sistema por caja y diferencia como el Excel', () => {
  const r = armarRendicion({ fecha: '2026-12-04', cajas: CAJAS, saldos: SALDOS, cierres: CIERRES, nombres: { u1: 'Ezequiel' } });
  assert.equal(r.completa, true);
  assert.equal(r.pesos.totalFisico, 129000);
  assert.equal(r.pesos.resinplast, 100000);
  assert.equal(r.pesos.imperpur, 30000);
  assert.equal(r.pesos.totalSistema, 130000);
  assert.equal(r.pesos.diferencia, -1000);
  assert.deepEqual(r.por, ['Ezequiel']);
  assert.equal(r.dolares, null, 'sin plata en dólares no se muestra');
  const fila = (v) => r.pesos.billetes.find((b) => b.valor === v);
  assert.deepEqual([fila(20000).cantidad, fila(10000).cantidad, fila(2000).cantidad, fila(20).cantidad], [5, 2, 4, 0]);
  assert.deepEqual(r.pesos.billetes.map((b) => b.valor), [20000, 10000, 2000, 1000, 500, 200, 100, 50, 20]);
  const { subject, html } = mailRendicion(r);
  assert.equal(subject, 'Rendición de caja Mostrador MdP · 04/12/2026');
  assert.match(html, /Total físico/);
  assert.match(html, /Caja Imperpur/);
  assert.match(html, /Diferencia físico vs sistema/);
  assert.match(html, /color:#c62828[^>]*>\$ -1\.000,00/);
  assert.match(html, /Cierre de caja nave/);
  assert.match(html, /Ezequiel/);
  const excel = filasExcel(r).map((f) => f.celdas[0]);
  for (const label of ['Fecha', 'Denominación', 'Total físico', 'Caja Resinplast', 'Caja Imperpur', 'Total sistema', 'Diferencia físico vs sistema', 'Cierre de caja nave', 'Cierre caja MP']) assert.ok(excel.includes(label), label);
});

test('sin cierre: va el saldo del sistema, «sin contar» y quién falta', () => {
  const r = armarRendicion({ fecha: '2026-12-04', cajas: CAJAS, saldos: SALDOS, cierres: [] });
  assert.equal(r.completa, false);
  assert.equal(r.pesos.totalFisico, null);
  assert.equal(r.pesos.diferencia, null);
  assert.deepEqual(r.faltan, ['Caja Resinplast MdP (pesos)', 'Caja Imperpur MdP']);
  const { html } = mailRendicion(r, { prueba: true });
  assert.match(html, /sin contar/);
  assert.match(html, /Nadie guardó el cierre/);
  assert.match(mailRendicion(r, { prueba: true }).subject, /^\[PRUEBA\] /);
});

test('dólares van aparte y cuentan para «completa» si tienen plata', () => {
  const saldos = SALDOS.map((s) => (s.caja_id === 'r-usd' ? { ...s, entradas: 50, cierre: 50 } : s));
  const r = armarRendicion({ fecha: '2026-12-04', cajas: CAJAS, saldos, cierres: CIERRES });
  assert.equal(r.completa, false);
  assert.deepEqual(r.faltan, ['Caja Resinplast MdP (dólares)']);
  assert.equal(r.dolares.totalSistema, 50);
  assert.match(mailRendicion(r).html, /Dólares \(aparte\)/);
});

// 17:30 ART = 20:30 UTC
const at = (hhmm, dia = '2026-12-04') => Date.parse(`${dia}T${hhmm}:00Z`) + 3 * 3600000;

test('debeMandar: apenas está completa, o a las 17:30; nunca no hábil, en pausa ni dos veces', () => {
  assert.deepEqual(debeMandar({ completa: true, now: at('10:00') }).mandar, true);
  assert.equal(debeMandar({ completa: false, now: at('17:29') }).mandar, false);
  assert.equal(debeMandar({ completa: false, now: at('17:30') }).mandar, true);
  assert.equal(debeMandar({ completa: true, motivoNoHabil: 'sábado', now: at('18:00') }).mandar, false);
  assert.equal(debeMandar({ completa: true, motivoNoHabil: 'feriado: Inmaculada Concepción', now: at('18:00') }).motivo, 'día no hábil (feriado: Inmaculada Concepción)');
  assert.equal(debeMandar({ completa: true, pausa: true }).mandar, false);
  assert.equal(debeMandar({ completa: true, yaSalio: true }).mandar, false);
  assert.equal(debeMandar({ completa: true, activo: false }).mandar, false);
});

test('el aviso figura en «Avisos por mail» a Juan, David y Karen, prendido', () => {
  const alert = MAIL_ALERTS.find((a) => a.id === 'cierre-mostrador');
  assert.ok(alert);
  const r = resolveRecipients('cierre-mostrador', {});
  assert.equal(r.activo, true);
  assert.deepEqual(r.para, ['juan@grupopoliplast.com.ar', 'david@grupopoliplast.com.ar', 'karen@grupopoliplast.com.ar']);
});

test('el Excel se arma con ExcelJS (sin librerías nuevas)', async () => {
  const r = armarRendicion({ fecha: '2026-12-04', cajas: CAJAS, saldos: SALDOS, cierres: CIERRES });
  const b64 = await excelRendicion(r);
  assert.ok(Buffer.from(b64, 'base64').subarray(0, 2).toString() === 'PK');
});

// Servidor con base y Gmail de mentira (no sale nada de verdad).
const memoryStore = (status = {}) => ({
  status,
  select: async (q) => {
    if (q.startsWith('crm_system_status')) { const key = decodeURIComponent(q.match(/key=eq\.([^&]+)/)[1]); return status[key] ? [status[key]] : []; }
    if (q.startsWith('gmail_accounts')) return q.includes('info%40') ? [{ email: 'info@grupopoliplast.com.ar', refresh_token: 'rt' }] : [];
    return [];
  },
  upsert: async (_t, rows) => { for (const row of rows) status[row.key] = row; },
});
const reader = (cierres = CIERRES) => ({
  get: async (path) => (path.startsWith('cajas') ? CAJAS : cierres),
  rpc: async () => SALDOS,
});
const gmail = () => {
  const sent = [];
  const http = async (url, opts = {}) => {
    if (String(url).includes('oauth2')) return new Response(JSON.stringify({ access_token: 'a' }), { status: 200 });
    if (String(url).includes('gmail')) { sent.push(Buffer.from(JSON.parse(opts.body).raw, 'base64url').toString('utf8')); return new Response(JSON.stringify({ id: '1' }), { status: 200 }); }
    return new Response('{}', { status: 404 });
  };
  return { http, sent };
};
const ENV = { GOOGLE_CLIENT_ID: 'c', GOOGLE_CLIENT_SECRET: 's', SUPABASE_URL: 'https://x', SUPABASE_SERVICE_ROLE_KEY: 'k' };

test('servidor: manda una vez el día hábil con el cierre completo, con Excel adjunto', async () => {
  const store = memoryStore();
  const { http, sent } = gmail();
  const r = await rendicionSiToca(ENV, http, store, at('12:00'), { calendar: fixedCalendar(), reader: reader() });
  assert.equal(r.ok, true);
  assert.equal(sent.length, 1);
  assert.match(sent[0], /To: juan@grupopoliplast.com.ar,david@grupopoliplast.com.ar,karen@grupopoliplast.com.ar/);
  assert.match(sent[0], /filename="Rendicion de caja Mostrador MdP 04-12-2026.xlsx"/);
  const otra = await rendicionSiToca(ENV, http, store, at('17:45'), { calendar: fixedCalendar(), reader: reader() });
  assert.equal(otra.skipped, 'ya salió hoy');
  assert.equal(sent.length, 1);
});

test('servidor: feriado, pausa o incompleto antes de las 17:30 no mandan', async () => {
  const { http, sent } = gmail();
  const feriado = await rendicionSiToca(ENV, http, memoryStore(), at('18:00', '2026-12-08'), { calendar: fixedCalendar({ '2026-12-08': 'feriado: Inmaculada Concepción' }), reader: reader() });
  assert.match(feriado.skipped, /día no hábil/);
  const pausa = await rendicionSiToca(ENV, http, memoryStore({ 'automations-pause': { detail: { paused: true } } }), at('18:00'), { calendar: fixedCalendar(), reader: reader() });
  assert.equal(pausa.skipped, 'lo automático está en pausa');
  const temprano = await rendicionSiToca(ENV, http, memoryStore(), at('11:00'), { calendar: fixedCalendar(), reader: reader([]) });
  assert.equal(temprano.skipped, 'todavía no');
  const apagado = await rendicionSiToca(ENV, http, memoryStore({ 'mail-alerts': { detail: { 'cierre-mostrador': { activo: false, para: ['juan@grupopoliplast.com.ar'] } } } }), at('18:00'), { calendar: fixedCalendar(), reader: reader() });
  assert.equal(apagado.skipped, 'apagado');
  assert.equal(sent.length, 0);
  // A las 17:30 sin cierre sale igual.
  const tarde = await rendicionSiToca(ENV, http, memoryStore(), at('17:31'), { calendar: fixedCalendar(), reader: reader([]) });
  assert.equal(tarde.ok, true);
});

test('prueba: solo a quien la pide, con [PRUEBA], y no marca el día', async () => {
  const store = memoryStore();
  const { http, sent } = gmail();
  const rend = armarRendicion({ fecha: '2026-12-04', cajas: CAJAS, saldos: SALDOS, cierres: CIERRES });
  const r = await mandarRendicion(ENV, http, store, { fecha: '2026-12-04', rend, para: 'felipe@grupopoliplast.com.ar', prueba: true });
  assert.equal(r.ok, true);
  assert.match(sent[0], /To: felipe@grupopoliplast.com.ar\r\n/);
  assert.match(sent[0], /Subject: =\?UTF-8\?B\?/);
  assert.match(r.subject, /^\[PRUEBA\]/);
  assert.equal(store.status['cierre-mostrador-mail'], undefined);
});
