import test from 'node:test';
import assert from 'node:assert/strict';
import { filasFichajes, reporteDia, mailDia, resumenMes, reglasLimpias, avisosTexto, reporteSemana, mailSemana, semanaAnterior } from '../src/fichero.mjs';
import { fixedCalendar } from '../lib/working-day.mjs';
import { reporteSiToca } from '../lib/fichero.mjs';

// Lo real del 4/12 (planilla del fichero) más Jeremías el 3/12.
const hoja = [
  ['2026-12-03', '8:01:00', 'U005', 'Jeremias Raris', 'Entrada', '', 'Magdalena 962 (Villa Domínico)', '10', '5'],
  ['2026-12-03', '16:02:55', 'U005', 'Jeremias Raris', 'Salida', '', 'Magdalena 962 (Villa Domínico)', '17', '12'],
  ['2026-12-04', '7:57:46', 'U007', 'Facundo Leonelli', 'Entrada', '', 'Magdalena 962 (Villa Domínico)', '16', '13'],
  ['2026-12-04', '7:58:10', 'U004', 'Juan Ursua', 'Entrada', '', 'Magdalena 962 (Villa Domínico)', '18', '15'],
  ['2026-12-04', '8:00:01', 'U006', 'Neyen Lanata', 'Entrada', '', 'Magdalena 962 (Villa Domínico)', '10', '13'],
  ['2026-12-04', '8:04:31', 'U003', 'Marcos Giaimo', 'Entrada', '', 'Magdalena 962 (Villa Domínico)', '13', '11'],
  ['2026-12-04', '13:11:32', 'U003', 'Marcos Giaimo', 'Salida almuerzo', '', 'Magdalena 962 (Villa Domínico)', '41', '15'],
  ['2026-12-04', '13:11:42', 'U006', 'Neyen Lanata', 'Salida almuerzo', '', 'Magdalena 962 (Villa Domínico)', '37', '13'],
  ['2026-12-04', '13:11:54', 'U007', 'Facundo Leonelli', 'Salida almuerzo', '', 'Magdalena 962 (Villa Domínico)', '31', '14'],
  ['2026-12-04', '13:41:24', 'U003', 'Marcos Giaimo', 'Vuelta almuerzo', '', 'Magdalena 962 (Villa Domínico)', '41', '18'],
  ['2026-12-04', '13:41:46', 'U007', 'Facundo Leonelli', 'Vuelta almuerzo', '', 'Magdalena 962 (Villa Domínico)', '32', '15'],
  ['2026-12-04', '13:51:53', 'U004', 'Juan Ursua', 'Salida almuerzo', '', 'Magdalena 962 (Villa Domínico)', '33', '14'],
  ['2026-12-04', '14:22:16', 'U006', 'Neyen Lanata', 'Vuelta almuerzo', '', 'Magdalena 962 (Villa Domínico)', '10', '14'],
  ['2026-12-04', '14:22:49', 'U004', 'Juan Ursua', 'Vuelta almuerzo', '', 'Magdalena 962 (Villa Domínico)', '16', '13'],
  ['2026-12-04', '16:01:48', 'U007', 'Facundo Leonelli', 'Salida', '', 'Magdalena 962 (Villa Domínico)', '12', '14'],
  ['2026-12-04', '16:04:46', 'U004', 'Juan Ursua', 'Salida', '', 'Magdalena 962 (Villa Domínico)', '14', '26'],
];
const filas = filasFichajes(hoja);

test('reporte del 4/12 con las reglas de Felipe (8 a 16, 30 min de almuerzo, 10 de tolerancia)', () => {
  const r = reporteDia(filas, '2026-12-04', {}, { cerrado: true });
  assert.deepEqual(r.ficharon.map((p) => p.nombre), ['Facundo Leonelli', 'Juan Ursua', 'Neyen Lanata', 'Marcos Giaimo']);
  const neyen = r.ficharon.find((p) => p.nombre === 'Neyen Lanata');
  assert.equal(neyen.almuerzoMin, 71);
  assert.equal(neyen.almuerzoLargo, 41);
  assert.equal(neyen.sinSalida, true);
  const marcos = r.ficharon.find((p) => p.nombre === 'Marcos Giaimo');
  assert.equal(marcos.tarde, 0); // 8:04 está dentro de la tolerancia
  assert.equal(marcos.sinSalida, true);
  const juan = r.ficharon.find((p) => p.nombre === 'Juan Ursua');
  assert.equal(juan.almuerzoLargo, 0); // 31 min
  assert.deepEqual(avisosTexto(juan), []);
  assert.deepEqual(r.noFicharon.map((p) => p.nombre), ['Jeremias Raris']);
  const mail = mailDia(r);
  assert.match(mail.subject, /4 ficharon · 2 con avisos/);
  assert.match(mail.body, /Neyen Lanata: .*almuerzo de 71 min.*no marcó la salida/);
  assert.match(mail.body, /No ficharon hoy .*Jeremias Raris/);
});

test('antes de la hora de salida, nadie figura «sin salida»', () => {
  const r = reporteDia(filas, '2026-12-04', {}, { cerrado: false });
  assert.equal(r.ficharon.some((p) => p.sinSalida), false);
});

test('tarde, se fue antes y horas extra', () => {
  const f = filasFichajes([
    ['2026-11-10', '8:25:00', 'U1', 'Ana', 'Entrada', '', 'X', '1', '1'],
    ['2026-11-10', '17:30:00', 'U1', 'Ana', 'Salida', '', 'X', '1', '1'],
    ['2026-11-11', '8:00:00', 'U1', 'Ana', 'Entrada', '', 'X', '1', '1'],
    ['2026-11-11', '15:20:00', 'U1', 'Ana', 'Salida', '', 'X', '1', '1'],
  ]);
  const [ana] = resumenMes(f, '2026-11', {});
  assert.equal(ana.dias, 2);
  assert.equal(ana.tarde, 1);
  assert.equal(ana.tardeMin, 25);
  assert.equal(ana.extraMin, 90);
  assert.equal(ana.antes, 1);
});

test('reglas limpias: valores raros vuelven a los de fábrica y los mails se filtran', () => {
  const r = reglasLimpias({ entrada: '25:00', almuerzo: '45', tolerancia: -3, mailPara: 'diegoraul@grupopoliplast.com.ar; nada, felipe@grupopoliplast.com.ar' });
  assert.equal(r.entrada, '08:00');
  assert.equal(r.almuerzo, 45);
  assert.equal(r.tolerancia, 10);
  assert.equal(r.mailPara, 'diegoraul@grupopoliplast.com.ar, felipe@grupopoliplast.com.ar');
});

test('el mail sale una sola vez por día, después de la hora y desde info@', async () => {
  const enviados = []; const status = { 'fichero-reglas': { key: 'fichero-reglas', detail: { mailFrecuencia: 'diaria' } } };
  const store = {
    select: async (q) => {
      if (q.startsWith('crm_system_status')) { const key = decodeURIComponent(q.match(/key=eq\.([^&]+)/)[1]); return status[key] ? [status[key]] : []; }
      if (q.startsWith('gmail_accounts')) return q.includes('info%40') ? [{ email: 'info@grupopoliplast.com.ar', refresh_token: 'rt' }] : [];
      if (q.startsWith('equipo_fichajes')) return filas;
      return [];
    },
    upsert: async (_t, rows) => { for (const row of rows) status[row.key] = row; },
  };
  const http = async (url, opts = {}) => {
    if (String(url).includes('oauth2')) return new Response(JSON.stringify({ access_token: 'a' }), { status: 200 });
    enviados.push(JSON.parse(opts.body));
    return new Response(JSON.stringify({ id: '1' }), { status: 200 });
  };
  const env = { GOOGLE_CLIENT_ID: 'c', GOOGLE_CLIENT_SECRET: 's' };
  const temprano = Date.parse('2026-12-04T19:00:00Z'); // 16:00 ART
  assert.equal((await reporteSiToca(env, http, store, temprano)).skipped, 'todavía no');
  const hora = Date.parse('2026-12-04T19:31:00Z'); // 16:31 ART
  const r = await reporteSiToca(env, http, store, hora);
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.para, 'diegoraul@grupopoliplast.com.ar');
  assert.equal(enviados.length, 1);
  const raw = Buffer.from(enviados[0].raw.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
  assert.match(raw, /From: .*info@grupopoliplast\.com\.ar/);
  assert.equal((await reporteSiToca(env, http, store, hora + 300000)).skipped, 'ya salió');
  assert.equal(enviados.length, 1);
});

test('entrada marcada al salir a almorzar = se olvidó a la mañana (no cuenta como tarde)', () => {
  const f = filasFichajes([
    ['2026-11-02', '14:07:00', 'U7', 'Facu', 'Entrada', '', 'X', '1', '1'],
    ['2026-11-02', '14:07:30', 'U7', 'Facu', 'Salida almuerzo', '', 'X', '1', '1'],
    ['2026-11-02', '14:36:00', 'U7', 'Facu', 'Vuelta almuerzo', '', 'X', '1', '1'],
    ['2026-11-02', '16:05:00', 'U7', 'Facu', 'Salida', '', 'X', '1', '1'],
  ]);
  const [p] = resumenMes(f, '2026-11', {});
  assert.equal(p.tarde, 0);
  assert.equal(p.olvidos, 1);
  assert.match(avisosTexto(p.detalle[0]).join(), /recién a las 14:07/);
});

test('10/12 (Felipe): de fábrica el mail es semanal, sale el viernes 16:30 con esa semana (lunes a viernes) y una sola vez', async () => {
  assert.equal(reglasLimpias({}).mailFrecuencia, 'semanal');
  assert.deepEqual(semanaAnterior('2026-12-07'), { desde: '2026-11-30', hasta: '2026-12-06' });
  const enviados = []; const status = {};
  const store = {
    select: async (q) => {
      if (q.startsWith('crm_system_status')) { const key = decodeURIComponent(q.match(/key=eq\.([^&]+)/)[1]); return status[key] ? [status[key]] : []; }
      if (q.startsWith('gmail_accounts')) return q.includes('info%40') ? [{ email: 'info@grupopoliplast.com.ar', refresh_token: 'rt' }] : [];
      if (q.startsWith('equipo_fichajes')) return filas;
      return [];
    },
    upsert: async (_t, rows) => { for (const row of rows) status[row.key] = row; },
  };
  const http = async (url, opts = {}) => {
    if (String(url).includes('oauth2')) return new Response(JSON.stringify({ access_token: 'a' }), { status: 200 });
    enviados.push(JSON.parse(opts.body));
    return new Response(JSON.stringify({ id: '1' }), { status: 200 });
  };
  const calendar = fixedCalendar({ '2026-11-29': 'domingo', '2026-12-05': 'sábado', '2026-12-06': 'domingo' });
  const env = { GOOGLE_CLIENT_ID: 'c', GOOGLE_CLIENT_SECRET: 's' };
  assert.equal((await reporteSiToca(env, http, store, Date.parse('2026-12-03T19:40:00Z'), { calendar })).skipped, 'sale el último día hábil de la semana', 'jueves no');
  assert.equal((await reporteSiToca(env, http, store, Date.parse('2026-12-04T19:00:00Z'), { calendar })).skipped, 'todavía no', 'viernes 16:00 todavía no');
  const r = await reporteSiToca(env, http, store, Date.parse('2026-12-04T19:31:00Z'), { calendar });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.match(r.subject, /semana 30\/11 al 04\/12/);
  assert.equal((await reporteSiToca(env, http, store, Date.parse('2026-12-04T20:31:00Z'), { calendar })).skipped, 'ya salió la de esta semana');
  assert.equal(enviados.length, 1);
  // viernes feriado: sale el jueves
  const conFeriado = fixedCalendar({ '2026-12-11': 'feriado', '2026-12-12': 'sábado', '2026-12-13': 'domingo' });
  const r2 = await reporteSiToca(env, http, store, Date.parse('2026-12-10T19:31:00Z'), { calendar: conFeriado });
  assert.equal(r2.ok, true, JSON.stringify(r2));
  assert.match(r2.subject, /semana 07\/12 al 11\/12/);
});

test('reporte de la semana: faltas solo en días hábiles y sin contar vacaciones', () => {
  const rrhh = { dia: (p, fecha) => (p.nombre === 'Juan Ursua' && fecha === '2026-12-03' ? { marca: 'V', detalle: 'vacaciones', fuera: false } : { marca: '', fuera: false }) };
  const rep = reporteSemana(filas, '2026-11-30', '2026-12-06', {}, { habiles: ['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04'], rrhh });
  assert.ok(rep.personas.length > 0);
  for (const p of rep.personas) for (const f of p.faltas) assert.ok(f <= '2026-12-04');
  const juan = rep.personas.find((p) => p.nombre === 'Juan Ursua');
  if (juan) assert.ok(!juan.faltas.includes('2026-12-03'));
  const { subject, body } = mailSemana(rep);
  assert.match(subject, /^Fichero semana 30\/11 al 06\/12/);
  assert.match(body, /Días hábiles: 5/);
});
