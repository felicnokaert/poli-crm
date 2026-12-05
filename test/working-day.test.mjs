// 5/12 (Felipe): sábados, domingos y feriados no sale ningún mail ni reporte a la gente.
import test from 'node:test';
import assert from 'node:assert/strict';
import { motivoNoHabil, esDiaHabilCon, proximoDiaHabilCon, workingDays, fechaCorta, fixedCalendar } from '../lib/working-day.mjs';
import { FALLBACK } from '../lib/feriados.mjs';
import { reporteSiToca } from '../lib/fichero.mjs';
import { avisoToca, quincenaDe } from '../src/aviso-deudas.mjs';
import { canSendNow } from '../lib/gmail.mjs';
import { mandarLogistica, enEspera, MAX_ADJUNTO_EN_ESPERA } from '../lib/logistica-mail.mjs';
import { receivePedido } from '../lib/shopify-orders.mjs';
import { avisarDevoluciones } from '../lib/devoluciones-aviso.mjs';
import { createPlan } from '../lib/trello-plan.mjs';
import { PENDING_KEY, afterFlush, enqueueNotice, MAX_TRIES } from '../lib/pending-notices.mjs';
import { flushPendingNotices } from '../lib/pending-notices-flush.mjs';
import { REGLA_DIAS_HABILES } from '../src/mail-alerts.mjs';
import { readFileSync } from 'node:fs';

const DATA = { holidays: FALLBACK[2026], company: [] };
const real = () => workingDays({ holidays: FALLBACK[2026], company: [] });

test('días hábiles: 5/12 sábado, 6/12 domingo, 7/12 puente = hábil, 8/12 feriado, 9/12 hábil, 25/12 Navidad', () => {
  assert.equal(motivoNoHabil('2026-12-05', DATA), 'sábado');
  assert.equal(motivoNoHabil('2026-12-06', DATA), 'domingo');
  assert.equal(motivoNoHabil('2026-12-07', DATA), null); // puente: la empresa trabaja
  assert.match(motivoNoHabil('2026-12-08', DATA), /feriado: Inmaculada/);
  assert.equal(esDiaHabilCon('2026-12-09', DATA), true);
  assert.match(motivoNoHabil('2026-12-25', DATA), /Navidad/);
  assert.equal(motivoNoHabil('2026-11-23', DATA)?.startsWith('feriado'), true); // trasladable
});

test('días de la empresa: cerrado no es hábil, medio día sí', () => {
  const data = { holidays: FALLBACK[2026], company: [{ fecha: '2026-12-30', nombre: 'Fin de año', tipo: 'cerrado' }, { fecha: '2026-12-29', nombre: 'Medio día', tipo: 'medio-dia' }] };
  assert.match(motivoNoHabil('2026-12-30', data), /día cerrado de la empresa: Fin de año/);
  assert.equal(motivoNoHabil('2026-12-29', data), null);
});

test('próximo día hábil: del sábado 5/12 al lunes 7/12; del lunes 7/12 al miércoles 9/12 (el 8 es feriado)', async () => {
  assert.equal(proximoDiaHabilCon('2026-12-05', DATA), '2026-12-07');
  assert.equal(proximoDiaHabilCon('2026-12-07', DATA), '2026-12-09');
  assert.equal(proximoDiaHabilCon('2026-12-07', DATA, { incluir: true }), '2026-12-07');
  assert.equal(proximoDiaHabilCon('2026-12-24', DATA), '2026-12-28');
  const cal = real();
  assert.equal(await cal.proximo('2026-12-05'), '2026-12-07');
  assert.equal((await cal.hoy(Date.parse('2026-12-05T19:30:00Z'))).habil, false);
  assert.equal((await cal.hoy(Date.parse('2026-12-07T13:00:00Z'))).habil, true);
  assert.equal(fechaCorta('2026-12-07'), 'lunes 7/12');
});

test('el calendario lee los días de la empresa de la base una sola vez y sin la fuente de feriados usa el respaldo', async () => {
  let reads = 0;
  const store = { select: async (path) => { reads += 1; return path.includes('company-days') ? [{ detail: { items: [{ fecha: '2026-12-30', nombre: 'Fin de año', tipo: 'cerrado' }] } }] : []; } };
  const cal = workingDays({ store, http: async () => { throw new Error('sin red'); } });
  assert.match(await cal.motivo('2026-12-30'), /Fin de año/);
  assert.match(await cal.motivo('2026-12-08'), /Inmaculada/);
  assert.equal(await cal.motivo('2026-12-09'), null);
  assert.equal(reads, 1);
});

test('Fichero: el sábado 5/12 a las 16:31 NO sale el reporte; el viernes sí llega a mandarse', async () => {
  const enviados = [];
  const store = {
    select: async (path) => (path.includes('fichero-reglas') ? [{ detail: { mailActivo: true, mailPara: 'diegoraul@grupopoliplast.com.ar' } }] : []),
    upsert: async () => null,
  };
  const http = async (url, init) => { enviados.push(url, init); return { ok: true, json: async () => ({}) }; };
  const sabado = await reporteSiToca({}, http, store, Date.parse('2026-12-05T19:31:00Z'), { calendar: real() });
  assert.equal(sabado.skipped, 'día no hábil (sábado)');
  const feriado = await reporteSiToca({}, http, store, Date.parse('2026-12-08T19:31:00Z'), { calendar: real() });
  assert.match(feriado.skipped, /Inmaculada/);
  assert.equal(enviados.length, 0);
  const viernes = await reporteSiToca({}, http, store, Date.parse('2026-12-04T19:31:00Z'), { calendar: real() });
  assert.doesNotMatch(String(viernes.skipped || ''), /no hábil/);
});

test('Aviso de deudas: el 1 o el 16 en día no hábil pasa al próximo hábil, una sola vez por quincena', () => {
  assert.equal(quincenaDe('2026-11-03'), '2026-11-01');
  assert.equal(quincenaDe('2026-11-16'), '2026-11-16');
  // 16/5/2026 es sábado → sale el lunes 18/5.
  const on = { enabled: true };
  assert.equal(avisoToca(on, '2026-05-16', { periodo: '2026-05-16', diaEnvio: '2026-05-18' }).toca, false);
  assert.equal(avisoToca(on, '2026-05-18', { periodo: '2026-05-16', diaEnvio: '2026-05-18' }).toca, true);
  assert.equal(avisoToca({ ...on, lastAuto: { day: '2026-05-18', periodo: '2026-05-16' } }, '2026-05-19', { periodo: '2026-05-16', diaEnvio: '2026-05-18' }).toca, false);
  // Formato viejo (sin periodo): si ya salió en la quincena no repite.
  assert.equal(avisoToca({ ...on, lastAuto: { day: '2026-05-16' } }, '2026-05-18', { periodo: '2026-05-16', diaEnvio: '2026-05-18' }).toca, false);
  // Un día cualquiera de la quincena no manda.
  assert.equal(avisoToca(on, '2026-05-20', { periodo: '2026-05-16', diaEnvio: '2026-05-18' }).toca, false);
  const vercel = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url)));
  assert.equal(vercel.crons.find((cron) => cron.path.endsWith('cron=aviso-deudas')).schedule, '30 12 * * *');
  // Los avisos en espera los manda la corrida horaria de alertas (pg_cron), sin cron propio de Vercel.
  assert.equal(vercel.crons.some((cron) => cron.path.endsWith('cron=avisos-pendientes')), false);
});

test('Gmail (prospectos): un feriado no sale aunque sea martes a las 10', () => {
  const item = { state: 'aprobado', to: 'a@b.com', step: 1 };
  const env = { GOOGLE_CLIENT_ID: 'g', GOOGLE_CLIENT_SECRET: 's' };
  const now = new Date('2026-12-08T13:00:00Z');
  assert.equal(canSendNow({ item, now, env }).ok, true);
  assert.match(canSendNow({ item, now, env, noHabil: 'feriado: Inmaculada' }).reason, /Día no hábil/);
});

test('Logística: en día no hábil responde 200 (la app de conteo no lo manda por su cuenta) y queda en espera', async () => {
  let saved = null;
  const store = { select: async () => (saved ? [{ detail: saved }] : []), upsert: async (_t, rows) => { saved = rows[0].detail; } };
  const out = await mandarLogistica({ subject: 'Reporte 18 h', html: '<p>ok</p>' }, { store, environment: {}, http: async () => { throw new Error('no debería mandar'); }, now: new Date('2026-12-05T21:00:00Z'), calendar: real() });
  assert.equal(out.status, 200);
  assert.equal(out.body.queued, true);
  assert.equal(saved.items.length, 1);
  assert.equal(saved.items[0].tipo, 'logistica');
  const grande = enEspera({ subject: 'x', html: '<p>a</p>', adjunto: { nombre: 'x.xlsx', b64: 'A'.repeat(MAX_ADJUNTO_EN_ESPERA + 1) } });
  assert.equal(grande.adjunto, undefined);
  assert.match(grande.html, /adjunto no se guardó/);
});

test('Shopify: un pedido que entra el sábado no manda mail: queda en espera (y no se repite)', async () => {
  let saved = null;
  const sent = [];
  const store = {
    insert: async () => ({ conflict: false }),
    update: async () => null,
    select: async (path) => (path.includes(PENDING_KEY) && saved ? [{ detail: saved }] : []),
    upsert: async (_t, rows) => { saved = rows[0].detail; },
  };
  const now = Date.parse('2026-12-05T15:00:00Z');
  const pedido = { id: 'gid://shopify/Order/9', name: '#9', created_at: new Date(now - 60000).toISOString(), total: 1, items: [] };
  const http = async (url) => { sent.push(url); return { ok: true, json: async () => ({}) }; };
  const out = await receivePedido(pedido, store, { GOOGLE_CLIENT_ID: 'g', GOOGLE_CLIENT_SECRET: 's' }, http, now, { calendar: real() });
  assert.equal(out.queued, true);
  assert.equal(sent.length, 0);
  await enqueueNotice(store, { id: `shopify-pedido:${pedido.id}`, tipo: 'shopify-pedido', payload: { id: pedido.id } });
  assert.equal(saved.items.length, 1);
});

test('Devoluciones: en día no hábil no manda y no las marca como avisadas', async () => {
  const DEV = { id: 'd1', resultado: 'revisar', resuelto_at: null, prueba: false, activo: true, etiqueta: '1', creado: '2026-12-05T13:00:00Z' };
  let upserts = 0;
  const store = { select: async () => [], upsert: async () => { upserts += 1; } };
  const http = async (url) => (url.includes('etq_devoluciones') ? { ok: true, json: async () => [DEV] } : (() => { throw new Error('no debería mandar'); })());
  const out = await avisarDevoluciones(store, {}, http, Date.parse('2026-12-06T13:00:00Z'), { calendar: real() });
  assert.match(out.skipped, /domingo/);
  assert.equal(upserts, 0);
});

test('Plan del día en Trello: el sábado el cron no arma la tarjeta', async () => {
  const store = { select: async () => { throw new Error('no debería leer alertas'); } };
  const out = await createPlan({ TRELLO_KEY: 'k', TRELLO_TOKEN: 't' }, async () => { throw new Error('no'); }, store, Date.parse('2026-12-05T12:00:00Z'), { calendar: real() });
  assert.match(out.skipped, /sábado/);
});

test('Avisos en espera: salen el próximo día hábil desde las 8 y los que fallan se reintentan hasta 4 veces', async () => {
  assert.deepEqual(afterFlush([{ id: 'a' }, { id: 'b', tries: MAX_TRIES - 1 }, { id: 'c' }], new Map([['a', { ok: true }], ['b', { ok: false, error: 'x' }]])), [{ id: 'c' }]);
  assert.equal(afterFlush([{ id: 'a' }], new Map([['a', { ok: false, error: 'x' }]]))[0].tries, 1);
  let detail = { items: [{ id: 'z', tipo: 'otro', payload: {}, at: '2026-12-05T12:00:00Z', tries: 0 }] };
  const store = { select: async () => [{ detail }], upsert: async (_t, rows) => { detail = rows[0].detail; } };
  const domingo = await flushPendingNotices({ store, now: Date.parse('2026-12-06T12:00:00Z'), calendar: real() });
  assert.match(domingo.skipped, /domingo/);
  const lunesTemprano = await flushPendingNotices({ store, now: Date.parse('2026-12-07T10:30:00Z'), calendar: real() }); // 07:30 ART
  assert.equal(lunesTemprano.skipped, 'antes de las 8');
  const lunes = await flushPendingNotices({ store, now: Date.parse('2026-12-07T11:00:00Z'), calendar: real() }); // 08:00 ART
  assert.equal(lunes.enviados, 1);
  assert.equal(detail.items.length, 0);
});

test('la regla se muestra en Avisos por mail', () => {
  assert.match(REGLA_DIAS_HABILES, /sábados, domingos ni feriados/);
  assert.match(readFileSync(new URL('../src/MailAlerts.jsx', import.meta.url), 'utf8'), /REGLA_DIAS_HABILES/);
  assert.equal((fixedCalendar({ '2026-12-05': 'sábado' })).motivo('2026-12-05') instanceof Promise, true);
});

test('Recibo a un cliente: el feriado no sale, queda en espera y avisa cuándo sale', async () => {
  const { enviarRecibo } = await import('../lib/cobros-server.mjs');
  let saved = null;
  const env = { GOOGLE_CLIENT_ID: 'g', GOOGLE_CLIENT_SECRET: 's', SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'k' };
  const http = async (url, init = {}) => {
    if (String(url).includes('crm_system_status') && init.method === 'POST') { saved = JSON.parse(init.body)[0].detail; return { ok: true, status: 201, json: async () => [], text: async () => '' }; }
    if (String(url).includes('crm_system_status')) return { ok: true, status: 200, json: async () => (saved ? [{ detail: saved }] : []), text: async () => '[]' };
    throw new Error(`no debería mandar: ${url}`);
  };
  const out = await enviarRecibo({ body: { to: ['cliente@mail.com'], subject: 'Recibo', body: 'Hola', paths: ['abc/recibo.pdf'] } }, { email: 'karen@grupopoliplast.com.ar' }, env, http, { calendar: real(), now: Date.parse('2026-12-08T13:00:00Z') });
  assert.equal(out.status, 200);
  assert.equal(out.body.queued, true);
  assert.match(out.body.aviso, /miércoles 9\/12 a las 8/);
  assert.equal(saved.items[0].tipo, 'recibo');
});
