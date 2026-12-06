// 03/12 (Felipe): Full con alertas, Tambores por depósito, Inicio no se fija, Fichero en Equipo.
import test from 'node:test';
import assert from 'node:assert/strict';
import { pinToggle, quickAccessIds, pinsFull } from '../src/quick-access.mjs';
import { fullToRestock, fullAlerts, FULL_ALERT_DAYS, fullPlan, diasSinVenta, vendidas7, fullHistoryRows, semanasTexto } from '../src/ml-full.mjs';
import { buildNotifications } from '../src/notifications.mjs';
import { NOTIFY_GROUPS } from '../src/notification-prefs.mjs';
import { filtrarTM, depositosDe } from '../src/tambores.mjs';
import { filaFichaje, filasFichajes, tableroFichero, minutosDelDia, lunesDe, horaNormal, lugarTexto, REGLAS_FICHERO } from '../src/fichero.mjs';
import { FICHERO_RANGE, serviceAccount, syncFichero, puedeVerFichero, rangoFichajes, leerFichajes } from '../lib/fichero.mjs';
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

test('Tambores (6/12): Expedición ve la tabla de Gerencia sin leer costos, precios ni mínimo', () => {
  const quitarComentarios = (t) => t.split('\n').filter((l) => !l.trim().startsWith('//')).join('\n');
  const data = quitarComentarios(readFileSync(new URL('../src/gerencia-data.js', import.meta.url), 'utf8'));
  const ini = data.indexOf('export async function loadTablaStock');
  const fin = data.indexOf('product_costs', ini);
  const corte = data.indexOf('if (sinPlata)', ini);
  assert.ok(ini > 0 && corte > ini && corte < fin, 'con sinPlata sale antes de leer costos, precios y dólar');
  assert.doesNotMatch(data.slice(corte, data.indexOf('const chunks', corte)), /product_costs|variant_prices|price_lists|v_costo_sku|contabilium-stock/);
  const datos = quitarComentarios(readFileSync(new URL('../src/tambores-datos.js', import.meta.url), 'utf8'));
  assert.doesNotMatch(datos, /variant_prices|price_lists|\bcost/i);
  const pantalla = quitarComentarios(readFileSync(new URL('../src/GerenciaStock.jsx', import.meta.url), 'utf8'));
  assert.ok(pantalla.includes('{!sinPlata ? <th scope="col" className="num">Costo</th> : null}'), 'sin columna Costo');
  assert.ok(pantalla.includes('{!sinPlata ? <><th scope="col" className="num">Precio</th><th scope="col" className="num">Mínimo</th></> : null}'), 'sin columnas Precio y Mínimo');
  assert.match(pantalla, /sinPlata \? null : <label/, 'sin el filtro «bajo el mínimo»');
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

test('Fichero: solo Felipe y a quien se lo tilden (no los lectores de RRHH); corre por pg_cron; pestaña de RRHH', async () => {
  // 03/12 (Felipe: «que lo tengan habilitado Felipe y Diego nomás; que esté en RRHH»).
  const rows = { 'diegoraul@grupopoliplast.com.ar': [{ module: 'rrhh.fichero', allowed: true }], 'viejo@grupopoliplast.com.ar': [{ module: 'fichero', allowed: true }], 'quitado@grupopoliplast.com.ar': [{ module: 'fichero', allowed: true }, { module: 'rrhh.fichero', allowed: false }] };
  const store = { select: async (path) => rows[decodeURIComponent(/email=eq\.([^&]+)/.exec(path)?.[1] || '')] || [] };
  assert.equal(await puedeVerFichero('felipe@grupopoliplast.com.ar', store), true);
  assert.equal(await puedeVerFichero('diegoraul@grupopoliplast.com.ar', store), true);
  assert.equal(await puedeVerFichero('viejo@grupopoliplast.com.ar', store), true, 'tilde viejo hasta aplicar la migración');
  assert.equal(await puedeVerFichero('quitado@grupopoliplast.com.ar', store), false, 'manda el tilde nuevo');
  assert.equal(await puedeVerFichero('karen@grupopoliplast.com.ar', store), false, 'lectora de RRHH sin tilde');
  assert.ok(PG_CRON_ALLOWED.has('fichero'));
  const sidebar = readFileSync(new URL('../src/AppSidebar.jsx', import.meta.url), 'utf8');
  assert.doesNotMatch(sidebar, /\["fichero", "Fichero"\]/);
  const tabs = readFileSync(new URL('../src/screen-tabs.mjs', import.meta.url), 'utf8');
  assert.match(tabs, /t\('fichero', 'Fichero'\)\]/);
  const migration = readFileSync(new URL('../supabase/migrations/20261203_rrhh_fichero_pestana.sql', import.meta.url), 'utf8');
  assert.doesNotMatch(migration.replace(/--.*$/gm, ''), /puede_ver_rrhh/);
  assert.match(migration, /'rrhh\.fichero'/);
});

test('Full (Yuliani): semanas que alcanza, cuánto reponer y cada cuánto, alertas', () => {
  const items = [
    item('A', 0, { sold_quantity: 100 }),
    item('B', 10, { sold_quantity: 50 }),
    item('C', 200, { sold_quantity: 80 }),
    item('D', 40, { sold_quantity: 7 }),
    item('E', 30, { sold_quantity: 60 }),
  ];
  const economics = [{ id: 'A', units_30d: 30 }, { id: 'B', units_30d: 30 }, { id: 'C', units_30d: 30 }, { id: 'D', units_30d: 0 }, { id: 'E', units_30d: 30 }];
  const history = [
    { day: '2026-10-01', id: 'D', sold_total: 7 }, { day: '2026-11-20', id: 'D', sold_total: 7 },
    { day: '2026-11-25', id: 'E', sold_total: 59 },
  ];
  const plan = fullPlan({ items, economics, nickname: { 1: 'POLIPLAST SRL' }, history, hoy: '2026-12-03' });
  const f = Object.fromEntries(plan.filas.map((x) => [x.id, x]));
  assert.equal(f.A.porSemana, 7);
  assert.deepEqual(f.A.alertas, ['sin-stock']);
  assert.equal(f.A.reponer, 49); // 7 × (3 + 4)
  assert.equal(f.B.semanas, 1.4);
  assert.ok(f.B.alertas.includes('se-acaba'));
  assert.equal(f.B.reponer, 39);
  assert.equal(f.B.porEnvio, 28);
  assert.equal(f.C.reponer, 0);
  assert.equal(f.C.enSemanas, 25.6);
  assert.ok(f.C.alertas.includes('mucho'));
  assert.ok(f.D.alertas.includes('sin-ventas'));
  assert.equal(f.D.diasSin, 63);
  assert.ok(f.D.alertas.includes('mucho')); // 40 u. sin ventas
  assert.ok(f.E.alertas.includes('vende-menos')); // 1 en 7 días contra 7 por semana
  assert.equal(plan.filas[0].id, 'A');
  assert.equal(plan.resumen.reponer, 2);
  assert.equal(plan.resumen.unidadesReponer, 88);
  const a60 = fullPlan({ items, economics, history, hoy: '2026-12-03', reglas: { sinVentas: 60 } });
  assert.ok(a60.filas.find((x) => x.id === 'D').alertas.includes('sin-ventas'));
  const a90 = fullPlan({ items, economics, history, hoy: '2026-12-03', reglas: { sinVentas: 90 } });
  assert.ok(!a90.filas.find((x) => x.id === 'D').alertas.includes('sin-ventas'));
  const conMin = fullPlan({ items, economics, minimos: { 'sku-c': 250 }, hoy: '2026-12-03' });
  assert.equal(conMin.filas.find((x) => x.id === 'C').reponer, 50);
  assert.equal(semanasTexto(f.B), '1,4 sem.');
  assert.equal(semanasTexto(f.A), 'sin stock');
});

test('Full: foto diaria (días sin venta, vendidas en 7 días, filas a guardar)', () => {
  assert.deepEqual(diasSinVenta([{ day: '2026-11-01', sold_total: 5 }, { day: '2026-11-20', sold_total: 5 }], 5, '2026-12-03'), { dias: 32, desdeRegistro: true });
  assert.deepEqual(diasSinVenta([{ day: '2026-11-01', sold_total: 4 }, { day: '2026-11-20', sold_total: 5 }], 5, '2026-12-03'), { dias: 13, desdeRegistro: false });
  assert.equal(diasSinVenta([], 5, '2026-12-03'), null);
  assert.equal(vendidas7([{ day: '2026-11-30', sold_total: 9 }], 10, '2026-12-03'), null);
  assert.equal(vendidas7([{ day: '2026-11-20', sold_total: 2 }, { day: '2026-11-26', sold_total: 6 }], 10, '2026-12-03'), 4);
  assert.deepEqual(fullHistoryRows([item('A', 3, { sold_quantity: 9 }), item('B', 1, { logistic_type: 'cross_docking' }), item('C', 2, { status: 'closed' })], '2026-12-03'), [{ day: '2026-12-03', id: 'A', seller_id: '1', stock: 3, sold_total: 9 }]);
});

test('Fichero: 500 m del depósito = «en el depósito»; más lejos avisa la distancia', () => {
  assert.equal(REGLAS_FICHERO.distancia, 500);
  assert.equal(lugarTexto({ deposito: 'Magdalena 962', distancia_m: 480, precision_m: 10 }), 'en el depósito · Magdalena 962');
  assert.equal(lugarTexto({ deposito: 'Magdalena 962', distancia_m: 1450, precision_m: 20 }), 'a 1.450 m de Magdalena 962');
  assert.equal(lugarTexto({ deposito: '' }), 'sin ubicación');
});

test('Fichero: la hoja se busca por id (aunque le cambien el nombre) y nunca la de Usuarios', async () => {
  const meta = (sheets) => async () => new Response(JSON.stringify({ sheets: sheets.map(([sheetId, title]) => ({ properties: { sheetId, title } })) }), { status: 200 });
  assert.equal(await rangoFichajes('t', meta([[1, 'Usuarios'], [907255390, 'Registro de fichajes']])), "'Registro de fichajes'!A2:I");
  assert.equal(await rangoFichajes('t', meta([[907255390, 'Usuarios']])), FICHERO_RANGE);
  assert.equal(await rangoFichajes('t', async () => new Response('', { status: 500 })), FICHERO_RANGE);
  await assert.rejects(leerFichajes('t', async () => new Response('{}'), 'x', 'Usuarios!A1:Z'));
});
