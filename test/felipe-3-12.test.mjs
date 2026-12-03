// 03/12 (Felipe): Full con alertas, Tambores por depósito, Inicio no se fija, Fichero en Equipo.
import test from 'node:test';
import assert from 'node:assert/strict';
import { pinToggle, quickAccessIds, pinsFull } from '../src/quick-access.mjs';
import { fullToRestock, fullAlerts, FULL_ALERT_DAYS } from '../src/ml-full.mjs';
import { buildNotifications } from '../src/notifications.mjs';
import { NOTIFY_GROUPS } from '../src/notification-prefs.mjs';
import { filtrarTM, depositosDe } from '../src/tambores.mjs';
import { filaFichaje, filasFichajes, tableroFichero, minutosDelDia, lunesDe, horaNormal } from '../src/fichero.mjs';
import { FICHERO_RANGE, serviceAccount, syncFichero, puedeVerRrhh } from '../lib/fichero.mjs';
import { PG_CRON_ALLOWED } from '../lib/pg-cron-auth.mjs';
import { readFileSync } from 'node:fs';

test('Inicio no se puede fijar como acceso rápido', () => {
  assert.deepEqual(pinToggle({ pins: [] }, 'dashboard').pins, []);
  assert.deepEqual(pinToggle({ pins: ['dashboard', 'sales'] }, 'tasks').pins, ['sales', 'tasks']);
  assert.deepEqual(quickAccessIds({ pins: ['dashboard', 'sales'], uses: { dashboard: 9 } }, ['dashboard', 'sales']), ['sales']);
  assert.equal(pinsFull({ pins: ['dashboard', 'a', 'b', 'c'] }, 'd'), false);
  assert.equal(pinsFull({ pins: ['a', 'b', 'c', 'd'] }, 'dashboard'), false);
});

const item = (id, stock, extra = {}) => ({ id, seller_id: 1, title: `Pub ${id}`, sku: `SKU-${id}`, status: 'active', logistic_type: 'fulfillment', available_quantity: stock, ...extra });

test('Full: reponer si está en 0 y vende, bajo el mínimo o menos de 15 días', () => {
  const items = [item('A', 0), item('B', 5), item('C', 10), item('D', 200), item('E', 3, { logistic_type: 'xd_drop_off' }), item('F', 0)];
  const economics = [{ id: 'A', units_30d: 10 }, { id: 'B', units_30d: 3 }, { id: 'C', units_30d: 30 }, { id: 'D', units_30d: 30 }, { id: 'E', units_30d: 90 }];
  const filas = fullToRestock({ items, economics, nickname: { 1: 'POLIPLAST SRL' }, minimos: { 'sku-b': 8 } });
  const porId = Object.fromEntries(filas.map((f) => [f.id, f]));
  assert.equal(porId.A.nivel, 'alta');
  assert.match(porId.B.motivo, /mínimo es 8/);
  assert.match(porId.C.motivo, /alcanza 10 días/);
  assert.equal(porId.D, undefined); // 200 días
  assert.equal(porId.E, undefined); // no es Full
  assert.equal(porId.F, undefined); // en 0 pero no vende
  assert.equal(filas[0].id, 'A');
  assert.equal(FULL_ALERT_DAYS, 15);
  const alertas = fullAlerts({ items, economics, nickname: { 1: 'POLIPLAST SRL' }, minimos: {} });
  assert.ok(alertas.every((a) => a.type === 'full-reponer' && a.source === 'mercadolibre' && a.link.tab === 'full'));
});

test('Full: la alerta va a la campanita de quien ve Stock o Mercado Libre', () => {
  const alerts = [{ type: 'full-reponer', entity_id: 'A', severity: 'alta', title: 'Reponer Full: X', first_seen: '2026-12-03' }];
  assert.equal(buildNotifications({ today: '2026-12-03', alerts, allows: (m) => m === 'mercadolibre' })[0].view, 'mercadolibre');
  assert.equal(buildNotifications({ today: '2026-12-03', alerts, allows: (m) => m === 'stock' })[0].view, 'stock');
  assert.equal(buildNotifications({ today: '2026-12-03', alerts, allows: (m) => m === 'tasks' }).length, 0);
  assert.ok(NOTIFY_GROUPS.some(([g]) => g === 'Reponer Full'));
});

test('Tambores: filtra por depósito, texto y «solo lo que hay» sin mostrar otros depósitos', () => {
  const filas = [
    { sku: 'T1', nombre: 'Poliol azul', nombreCatalogo: 'Poliol 618', bajo: false, depositos: [{ deposito: 'Villa Domínico', cantidad: 3, texto: '3' }, { deposito: 'Mar del Plata', cantidad: 0, texto: '0' }] },
    { sku: 'T2', nombre: 'Iso rojo', bajo: true, depositos: [{ deposito: 'Mar del Plata', cantidad: 2, texto: '2' }] },
  ];
  assert.deepEqual(depositosDe(filas), ['Mar del Plata', 'Villa Domínico']);
  const vd = filtrarTM(filas, { deposito: 'Villa Dominico' });
  assert.deepEqual(vd.find((f) => f.sku === 'T1').depositos.map((d) => d.deposito), ['Villa Domínico']);
  assert.deepEqual(filtrarTM(filas, { deposito: 'Mar del Plata', soloHay: true }).map((f) => f.sku), ['T2']);
  assert.deepEqual(filtrarTM(filas, { texto: '618' }).map((f) => f.sku), ['T1']);
  assert.deepEqual(filtrarTM(filas, { soloBajos: true }).map((f) => f.sku), ['T2']);
});

test('Tambores: la pantalla nunca lee costos ni precios', () => {
  const src = readFileSync(new URL('../src/TamboresMaquinas.jsx', import.meta.url), 'utf8').split('\n').filter((l) => !l.trim().startsWith('//')).join('\n');
  assert.doesNotMatch(src, /\b(costo|cost_|price|precio_)/i);
  const datos = readFileSync(new URL('../src/tambores-datos.js', import.meta.url), 'utf8').split('\n').filter((l) => !l.trim().startsWith('//')).join('\n');
  assert.doesNotMatch(datos, /variant_prices|price_lists|\bcost/i);
});

const hoja = [
  ['2026-12-01', '8:05:00', 'U006', 'Neyen Lanata', 'Entrada', '01/12/2026 8:05:00', 'Magdalena 962 (Villa Domínico)', '13', '13'],
  ['2026-12-01', '12:00:00', 'U006', 'Neyen Lanata', 'Salida almuerzo', '', 'Magdalena 962 (Villa Domínico)', '20', '10'],
  ['2026-12-01', '13:00:00', 'U006', 'Neyen Lanata', 'Vuelta almuerzo', '', 'Magdalena 962 (Villa Domínico)', '15', '10'],
  ['2026-12-01', '15:30:00', 'U006', 'Neyen Lanata', 'Salida', '', 'Magdalena 962 (Villa Domínico)', '900', '30'],
  ['2026-12-03', '8:25:00', 'U006', 'Neyen Lanata', 'Entrada', '', 'Sin datos de ubicación', '', ''],
  ['2026-12-02', '8:00:00', 'U007', 'Facundo Leonelli', 'Entrada', '', 'Magdalena 962 (Villa Domínico)', '5', '5'],
  ['2026-12-03', '7:58:00', 'U007', 'Facundo Leonelli', 'entrada', '', 'Magdalena 962 (Villa Domínico)', '5', '5'],
  ['2026-12-03', '12:10:00', 'U007', 'Facundo Leonelli', 'Salida almuerzo', '', 'Magdalena 962 (Villa Domínico)', '5', '5'],
  ['Fecha', 'Hora', 'ID', 'Nombre', 'Tipo'],
  ['2026-12-03', '9:00:00', 'U004', 'Juan Ursua', 'Fichaje raro', '', '', '', ''],
];

test('Fichero: lee las filas de la hoja y descarta encabezados y tipos raros', () => {
  const filas = filasFichajes(hoja);
  assert.equal(filas.length, 8);
  assert.equal(horaNormal('8:05'), '08:05:00');
  const sinUbic = filaFichaje(hoja[4]);
  assert.equal(sinUbic.deposito, '');
  assert.equal(sinUbic.distancia_m, null);
  assert.equal(filaFichaje(hoja[6]).tipo, 'Entrada');
  assert.equal(filaFichaje(hoja[0]).at, '2026-12-01T11:05:00.000Z');
  assert.equal(lunesDe('2026-12-03'), '2026-11-30');
});

test('Fichero: adentro ahora, horas, tarde, salidas antes, lejos y sin salida', () => {
  const filas = filasFichajes(hoja);
  const ahora = Date.parse('2026-12-03T13:00:00-03:00');
  const t = tableroFichero(filas, { hoy: '2026-12-03', ahora });
  const neyen = t.gente.find((g) => g.id === 'U006');
  const facu = t.gente.find((g) => g.id === 'U007');
  assert.equal(neyen.estado, 'adentro');
  assert.equal(facu.estado, 'almuerzo');
  assert.equal(t.adentro, 1);
  assert.equal(t.almuerzo, 1);
  assert.equal(neyen.hoy, 275); // 8:25 → 13:00
  assert.equal(neyen.semana, 275 + 235 + 150); // + lunes (8:05-12 y 13-15:30)
  assert.deepEqual(t.tarde.map((x) => `${x.nombre} ${x.fecha} ${x.minutos}`), ['Neyen Lanata 2026-12-03 25']);
  assert.equal(t.salidas[0].antes, true);
  assert.equal(t.lejos.length, 1);
  assert.equal(t.lejos[0].distancia, 900);
  assert.deepEqual(t.sinSalida.map((x) => x.nombre), ['Facundo Leonelli']);
  assert.equal(minutosDelDia([{ tipo: 'Entrada', at: '2026-12-02T11:00:00Z' }]).faltaSalida, true);
});

test('Fichero (servidor): lee SOLO la hoja Fichajes, nunca Usuarios', async () => {
  assert.equal(FICHERO_RANGE, 'Fichajes!A2:I');
  assert.equal(serviceAccount({}), null);
  assert.deepEqual(serviceAccount({ GOOGLE_SA_JSON: '{"client_email":"x@y.iam","private_key":"k"}' }), { email: 'x@y.iam', key: 'k' });
  const { generateKeyPairSync } = await import('node:crypto');
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 1024 });
  const key = privateKey.export({ type: 'pkcs8', format: 'pem' });
  const urls = [];
  const http = async (url) => {
    urls.push(String(url));
    if (String(url).includes('oauth2')) return new Response(JSON.stringify({ access_token: 't' }), { status: 200 });
    return new Response(JSON.stringify({ values: hoja }), { status: 200 });
  };
  const guardado = [];
  const store = { select: async () => [], upsert: async (tabla, filas) => { guardado.push([tabla, filas]); } };
  const r = await syncFichero({ GOOGLE_SA_EMAIL: 'x@y.iam', GOOGLE_SA_PRIVATE_KEY: key }, http, store, Date.parse('2026-12-03T15:00:00Z'));
  assert.equal(r.ok, true);
  assert.equal(r.filas, 8);
  assert.ok(urls.every((u) => !/usuarios/i.test(decodeURIComponent(u))));
  assert.ok(urls.some((u) => decodeURIComponent(u).includes('Fichajes!A2:I')));
  assert.equal(guardado.find(([t]) => t === 'equipo_fichajes')[1].length, 8);
  assert.ok(guardado.some(([t, f]) => t === 'crm_system_status' && f[0].key === 'fichero' && f[0].ok));
  const sinClave = await syncFichero({}, http, store);
  assert.equal(sinClave.falta, 'credenciales');
});

test('Fichero: lo ven Felipe y los lectores de RRHH; corre por pg_cron; pestaña de Equipo', async () => {
  const store = { select: async () => [{ lectores: ['Diego@grupopoliplast.com.ar'] }] };
  assert.equal(await puedeVerRrhh('felipe@grupopoliplast.com.ar', store), true);
  assert.equal(await puedeVerRrhh('diego@grupopoliplast.com.ar', store), true);
  assert.equal(await puedeVerRrhh('juan@grupopoliplast.com.ar', store), false);
  assert.ok(PG_CRON_ALLOWED.has('fichero'));
  const sidebar = readFileSync(new URL('../src/AppSidebar.jsx', import.meta.url), 'utf8');
  assert.match(sidebar, /fichero: "team"/);
  assert.match(sidebar, /team: \[\["team", "Equipo y cuentas"\], \["fichero", "Fichero"\]\]/);
});
