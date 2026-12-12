// 07/12 · Tesorería → «Qué hacer con la plata»: lectores del mercado (CAFCI, BCRA, dólar), plata sin usar, compromisos,
// la acción del servidor y el bloque de la pantalla. Todo con fetch simulado (la sesión no llega a las APIs reales).
import "./setup-dom.mjs"; // arma el DOM (jsdom) también si se corre este archivo solo: node --test <archivo>
import { test } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { render, waitFor, cleanup, fireEvent } from '@testing-library/react';
import { loadJsxModule } from './helpers/load-jsx.mjs';
import {
  parseCafciFicha, pickCafciFunds, parseArgDatosFci, parseBcra, parseMep, parsePlazoFijoBancos, withHistory, mergeSnapshot, refreshMercado, isoDate, MERCADO_KEY,
} from '../lib/mercado-financiero.mjs';
import {
  cleanCompromisos, compromisosDe, plataSinUsar, proximaFecha, hayQuePreguntar, mercadoFilas, recomendacionesDe, hablaDeInversiones, inversionesSection, parseMonto,
} from '../src/tesoreria-inversiones.mjs';
import { disponibleDe, tesoreriaInversionesAdmin } from '../lib/tesoreria-inversiones.mjs';
import { MESA_AREAS, AREA_ROLE, parseArea } from '../src/mesa-chica.mjs';
import { AREA_SECTIONS } from '../src/mesa-chica-board.mjs';
import { PG_CRON_ALLOWED } from '../lib/pg-cron-auth.mjs';
import { INTEGRATIONS } from '../src/integrations-status.mjs';

const jsonResponse = (body, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => body, text: async () => JSON.stringify(body), headers: { get: () => null } });

test('lectores: CAFCI (lista y ficha), argentinadatos, BCRA, MEP y plazo fijo por banco', () => {
  const lista = { data: [
    { id: 10, nombre: 'FIMA Premium', clase_fondos: [{ id: 101, nombre: 'FIMA Premium - Clase B' }, { id: 100, nombre: 'FIMA Premium - Clase A' }] },
    { id: 11, nombre: 'Super Ahorro $', clase_fondos: [{ id: 111, nombre: 'Clase A' }] },
    { id: 12, nombre: 'Otro fondo cualquiera', clase_fondos: [{ id: 121 }] },
  ] };
  const picked = pickCafciFunds(lista);
  assert.deepEqual(picked.map((row) => [row.key, row.fondoId, row.claseId]), [['fima-premium', 10, 100], ['super-ahorro', 11, 111]]);

  const ficha = { success: true, data: { info: { diaria: { actual: { fecha: '04/12/2026', vcp: '45,1234' }, rendimientos: { day: { rendimiento: '0,08', tna: '29,5' }, month: { rendimiento: '2,3' } } } } } };
  assert.deepEqual(parseCafciFicha(ficha), { fecha: '2026-12-04', vcp: 45.1234, tnaDia: 29.5, var30: 2.3 });
  assert.equal(parseCafciFicha({ data: {} }), null, 'sin fecha ni cuotaparte no inventa');

  const ultimo = [{ fondo: 'FIMA Premium - Clase A', fecha: '2026-12-04', vcp: 101.0 }, { fondo: 'Pionero Pesos Plus', fecha: '2026-12-04', vcp: 5 }];
  const penultimo = [{ fondo: 'FIMA Premium - Clase A', fecha: '2026-12-03', vcp: 100.9 }];
  const ad = parseArgDatosFci(ultimo, penultimo);
  assert.equal(ad.length, 1, 'Pionero Pesos Plus no es Pionero Pesos');
  assert.equal(ad[0].key, 'fima-premium');
  assert.ok(Math.abs(ad[0].tnaDia - ((101 / 100.9 - 1) * 365 * 100)) < 1e-9);

  const bcra = parseBcra({ status: 200, results: [
    { idVariable: 6, descripcion: 'Tasa de interés BADLAR de bancos públicos', fecha: '2026-12-03', valor: 30.1 },
    { idVariable: 7, descripcion: 'BADLAR en pesos de bancos privados (en % e.a.)', fecha: '2026-12-03', valor: 31.25 },
    { idVariable: 12, descripcion: 'Tasas de interés por depósitos a 30 días de plazo en entidades financieras (en % n.a.)', fecha: '2026-12-03', valor: 28.9 },
    { idVariable: 27, descripcion: 'Inflación mensual (variación en %)', fecha: '2026-10-31', valor: 2.1 },
  ] });
  assert.deepEqual(bcra.map((row) => [row.key, row.valor]), [['plazo-fijo-30', 28.9], ['badlar', 31.25], ['inflacion-mensual', 2.1]]);

  assert.deepEqual(parseMep({ moneda: 'USD', casa: 'bolsa', compra: 1480, venta: 1495.5, fechaActualizacion: '2026-12-04T17:00:00.000Z' }), { compra: 1480, venta: 1495.5, fecha: '2026-12-04' });
  assert.equal(parseMep([{ casa: 'bolsa', venta: 1400, fecha: '2026-12-03' }, { casa: 'bolsa', venta: 1450, fecha: '2026-12-04' }]).venta, 1450);
  assert.equal(parseMep({}), null);
  assert.deepEqual(parsePlazoFijoBancos([{ entidad: 'BANCO A', tnaClientes: 0.29 }, { entidad: 'BANCO B', tnaClientes: 31 }, { entidad: '', tnaClientes: 9 }]).map((row) => row.tna), [31, 29]);
  assert.equal(isoDate('2026/12/04'), '2026-12-04');
});

test('historial: TNA del día y variación de 30 días calculadas de la cuotaparte', () => {
  const fund = withHistory({ key: 'x', fecha: '2026-12-04', vcp: 103 }, [{ fecha: '2026-11-04', vcp: 100 }, { fecha: '2026-12-03', vcp: 102.9 }]);
  assert.equal(fund.var30, 3);
  assert.ok(fund.tna30 > 36 && fund.tna30 < 37);
  assert.ok(fund.tnaDia > 0);
});

test('si una fuente falla queda lo último bueno, marcado viejo, y se anota el error', async () => {
  const previous = { fondos: [{ key: 'fima-premium', nombre: 'FIMA Premium', banco: 'Galicia', fecha: '2026-12-03', vcp: 100, tnaDia: 30 }], tasas: [{ key: 'badlar', nombre: 'BADLAR', valor: 31, fecha: '2026-12-02' }], dolar: { mep: { venta: 1400, fecha: '2026-12-03' } }, historia: {} };
  const merged = mergeSnapshot(previous, { fondos: [], tasas: null, mep: null, bna: 1500 }, { errores: [{ fuente: 'BCRA', error: 'HTTP 500' }], now: Date.parse('2026-12-04T15:00:00Z') });
  assert.equal(merged.fondos[0].viejo, true);
  assert.equal(merged.tasas[0].viejo, true);
  assert.equal(merged.dolar.mep.viejo, true);
  assert.equal(merged.dolar.bna.venta, 1500);
  assert.equal(merged.errores[0].fuente, 'BCRA');

  // Todo cae (sin red): el cron guarda igual lo viejo y devuelve los problemas.
  const saved = [];
  const store = {
    select: async () => [{ detail: previous }],
    upsert: async (table, rows) => { saved.push({ table, rows }); },
  };
  const result = await refreshMercado({}, async () => { throw new Error('sin red'); }, { store, now: Date.parse('2026-12-04T15:00:00Z') });
  assert.equal(result.ok, false);
  assert.ok(result.errors.length >= 4);
  assert.equal(saved[0].rows[0].key, MERCADO_KEY);
  assert.equal(saved[0].rows[0].detail.fondos[0].viejo, true);
});

test('refreshMercado con respuestas simuladas: CAFCI, BCRA, MEP y BNA', async () => {
  const http = async (url) => {
    if (url.startsWith('https://api.cafci.org.ar/fondo?')) return jsonResponse({ data: [{ id: 1, nombre: 'FIMA Premium', clase_fondos: [{ id: 2, nombre: 'Clase A' }] }] });
    if (url.includes('/fondo/1/clase/2/ficha')) return jsonResponse({ data: { info: { diaria: { actual: { fecha: '04/12/2026', vcp: 50 } } } } });
    if (url.includes('argentinadatos.com/v1/finanzas/fci/mercadoDinero/ultimo')) return jsonResponse([{ fondo: 'Super Ahorro $ - Clase A', fecha: '2026-12-04', vcp: 10.01 }]);
    if (url.includes('argentinadatos.com/v1/finanzas/fci/mercadoDinero/penultimo')) return jsonResponse([{ fondo: 'Super Ahorro $ - Clase A', fecha: '2026-12-03', vcp: 10 }]);
    if (url.includes('argentinadatos.com/v1/finanzas/fci/rentaFija')) return jsonResponse([]);
    if (url.includes('api.bcra.gob.ar/estadisticas/v4.0')) return jsonResponse({ results: [{ descripcion: 'BADLAR bancos privados', fecha: '2026-12-03', valor: 31 }] });
    if (url.includes('dolarapi.com')) return jsonResponse({ compra: 1480, venta: 1495, fechaActualizacion: '2026-12-04T15:00:00Z' });
    if (url.includes('tasas/plazoFijo')) return jsonResponse([{ entidad: 'BANCO X', tnaClientes: 0.3 }]);
    if (url.includes('bna.com.ar')) return { ok: true, status: 200, text: async () => '<div id="billetes"><table><tr><td class="fechaCot">4/12/2026</td></tr><tr><td>Dolar U.S.A</td><td>1450,00</td><td>1500,00</td></tr></table></div>' };
    return jsonResponse({}, 404);
  };
  const saved = [];
  const store = { select: async () => [], upsert: async (table, rows) => { saved.push(rows[0]); } };
  const result = await refreshMercado({}, http, { store, now: Date.parse('2026-12-04T15:00:00Z') });
  assert.equal(result.ok, true);
  assert.equal(result.fondos, 2, 'FIMA de CAFCI y Super Ahorro del respaldo');
  const detail = saved[0].detail;
  assert.equal(detail.dolar.mep.verificado, false);
  assert.match(detail.dolar.mep.fuente, /sin verificar/);
  assert.equal(detail.dolar.bna.venta, 1500);
  assert.equal(detail.tasas[0].key, 'badlar');
  assert.equal(detail.historia['fima-premium'].length, 1);
  const filas = mercadoFilas(detail);
  assert.ok(filas.some((row) => /Super Ahorro/.test(row.nombre) && /TNA/.test(row.valor)));
});

test('compromisos y plata sin usar: órdenes, cheques diferidos, MAS TIN y lo cargado a mano', () => {
  const today = '2026-12-05';
  const manuales = cleanCompromisos([
    { concepto: 'Cuota préstamo Galicia', tipo: 'credito', monto: '1.000.000', moneda: 'ARS', fecha: '2026-11-10', repite: 'mensual' },
    { concepto: 'Aguinaldo', tipo: 'sueldos', monto: 500000, moneda: 'ARS', fecha: '2026-12-18' },
    { concepto: 'Impuesto de marzo', tipo: 'impuestos', monto: 9, moneda: 'ARS', fecha: '2027-03-01' },
    { concepto: '', monto: 5 },
  ]);
  assert.equal(manuales.length, 3);
  assert.equal(proximaFecha(manuales[0], today), '2026-12-10');
  const c = compromisosDe({
    today,
    ordenes: [
      { id: 'o1', status: 'pedida', paid: false, currency: 'USD', eta: '2026-12-20' },
      { id: 'o2', status: 'en_camino', paid: false, currency: 'USD', eta: null },
      { id: 'o3', status: 'borrador', paid: false, currency: 'USD' },
      { id: 'o4', status: 'pedida', paid: false, currency: 'USD', is_test: true },
    ],
    items: [{ order_id: 'o1', quantity: 10, unit_cost: 50 }, { order_id: 'o3', quantity: 99, unit_cost: 99 }],
    comprometidoCajas: { ARS: -200000, USD: 0 },
    mastin: { sinLiquidar: 2, sinLiquidarMonto: 300000 },
    manuales,
  });
  assert.equal(c.total.USD, 500);
  assert.equal(c.total.ARS, 1000000 + 500000 + 200000 + 300000, 'el impuesto de marzo queda afuera de los 30 días');
  assert.match(c.avisos[0], /1 orden de compra sin pagar no tiene costo/);
  const sinUsar = plataSinUsar({ ARS: 3000000, USD: 400 }, c);
  assert.deepEqual(sinUsar, { ARS: 1000000, USD: -100 });
  assert.equal(hayQuePreguntar({ sinUsar, manualesAt: '', today }), true);
  assert.equal(hayQuePreguntar({ sinUsar, manualesAt: '2026-12-01T10:00:00Z', today }), false);
  assert.equal(hayQuePreguntar({ sinUsar: { ARS: -1, USD: 0 }, manualesAt: '', today }), false, 'si falta plata no hay nada que invertir');
  assert.equal(parseMonto('1.250.000,50'), 1250000.5);
  const text = inversionesSection({ disponible: { ARS: 3000000, USD: 400 }, compromisos: c, sinUsar, manualesAt: '', today });
  assert.match(text, /PREGUNTAR antes de recomendar/);
  assert.match(text, /Cuota de crédito: Cuota préstamo Galicia/);
});

test('disponible: solo cajas propias (sin cuenta promo, SERCOB ni MAS TIN) y lo comprometido por moneda', () => {
  const out = disponibleDe([
    { nombre: 'Caja POLIPLAST', tipo: 'caja', moneda: 'ARS', empresa: 'POLIPLAST', saldo: 1000, comprometido: -300 },
    { nombre: 'Banco Galicia', tipo: 'banco', moneda: 'USD', saldo: 50 },
    { nombre: 'Cuenta promo', tipo: 'caja', moneda: 'ARS', saldo: 999 },
    { nombre: 'SERCOB', tipo: 'caja', moneda: 'ARS', empresa: 'SERCOB', saldo: 777 },
  ]);
  assert.deepEqual(out.disponible, { ARS: 1000, USD: 50 });
  assert.deepEqual(out.comprometido, { ARS: -300, USD: 0 });
});

test('recomendaciones: solo de Administración y finanzas con tema inversiones, más nuevas primero, máximo 3', () => {
  const items = [
    { id: '1', agente: 'tesorero', tipo: 'propuesta', estado: 'en_estudio', datos: { tema: 'inversiones' }, creado: '2026-12-01' },
    { id: '2', agente: 'tesorero', tipo: 'propuesta', estado: 'pendiente', datos: { tema: 'inversiones' }, creado: '2026-12-04' },
    { id: '3', agente: 'tesorero', tipo: 'propuesta', estado: 'pendiente', datos: {}, creado: '2026-12-05' },
    { id: '4', agente: 'ventas', tipo: 'propuesta', estado: 'pendiente', datos: { tema: 'inversiones' }, creado: '2026-12-05' },
    { id: '5', agente: 'tesorero', tipo: 'propuesta', estado: 'aprobado', datos: { tema: 'inversiones' }, creado: '2026-12-05' },
    { id: '6', agente: 'tesorero', tipo: 'propuesta', estado: 'pendiente', datos: { tema: 'inversiones' }, creado: '2026-11-01' },
    { id: '7', agente: 'tesorero', tipo: 'propuesta', estado: 'pendiente', datos: { tema: 'inversiones' }, creado: '2026-11-02' },
    { id: 'q', agente: 'tesorero', tipo: 'pregunta', estado: 'pendiente', datos: { tema: 'inversiones' }, creado: '2026-12-02' },
  ];
  const out = recomendacionesDe(items);
  assert.deepEqual(out.propuestas.map((row) => row.id), ['2', '1', '7']);
  assert.equal(out.pregunta.id, 'q');
  assert.ok(hablaDeInversiones('Pasar $ 5 M a un FCI money market T+0'));
  assert.ok(!hablaDeInversiones('Cobrar la deuda vieja de MAS TIN'));
});

test('la mesa: Administración y finanzas sigue con 10 especialistas, suma Inversiones y Mercado, y pregunta primero', () => {
  assert.equal(MESA_AREAS.tesorero.length, 10);
  const ids = MESA_AREAS.tesorero.map((row) => row.id);
  assert.ok(ids.includes('inversiones') && ids.includes('mercado'));
  const all = MESA_AREAS.tesorero.map((row) => `${row.name} ${row.method}`).join(' ');
  assert.match(all, /Contador/);
  assert.match(all, /COT es una VENTA sin factura/);
  assert.match(AREA_ROLE.tesorero, /¿esta plata va a algún pago\? ¿hay un crédito\?/);
  assert.match(AREA_ROLE.tesorero, /cripto/);
  assert.match(AREA_ROLE.tesorero, /no un asesoramiento profesional/);
  assert.ok(AREA_SECTIONS.tesorero.includes('inversiones'));
  const parsed = parseArea(JSON.stringify({ resumen: 'r', propuestas: [{ titulo: 'Pasar el excedente a money market', detalle: 'd', tema: 'inversiones' }, { titulo: 'Conciliar el banco', detalle: 'd' }], pregunta: '¿Hay cuota del crédito este mes?', pregunta_tema: 'inversiones' }));
  assert.equal(parsed.propuestas[0].tema, 'inversiones');
  assert.equal(parsed.propuestas[1].tema, undefined);
  assert.equal(parsed.preguntaTema, 'inversiones');
  assert.ok(PG_CRON_ALLOWED.has('mercado-financiero'));
  assert.ok(INTEGRATIONS.some((row) => row.key === 'integration:mercado-financiero'));
});

test('acción del servidor: solo administradores y Gerencia; Gerencia no carga compromisos; resolver valida', async () => {
  const environment = { SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'k' };
  const isAdmin = (mail) => mail === 'felipe@grupopoliplast.com.ar';
  const nobody = await tesoreriaInversionesAdmin({ body: { op: 'read' } }, environment, async () => jsonResponse([]), { authenticate: async () => ({ id: 'u', email: 'brenda@grupopoliplast.com.ar' }), isAdmin, scope: async () => ({ role: 'comercial' }) });
  assert.equal(nobody.status, 403);
  const gerencia = { authenticate: async () => ({ id: 'u', email: 'david@grupopoliplast.com.ar' }), isAdmin, scope: async () => ({ role: 'gerencia' }) };
  const save = await tesoreriaInversionesAdmin({ body: { op: 'save-compromisos', items: [] } }, environment, async () => jsonResponse([]), gerencia);
  assert.equal(save.status, 403);
  const empty = await tesoreriaInversionesAdmin({ body: { op: 'resolve', id: 'abc', estado: 'respondido', respuesta: '' } }, environment, async () => jsonResponse([]), gerencia);
  assert.equal(empty.status, 400);
  // Una propuesta que no es de inversiones no se toca desde acá.
  const http = async () => jsonResponse([{ id: 'abc', agente: 'ventas', tipo: 'propuesta', datos: {} }]);
  const other = await tesoreriaInversionesAdmin({ body: { op: 'resolve', id: 'abc', estado: 'aprobado' } }, environment, http, gerencia);
  assert.equal(other.status, 404);
  // Administrador guarda compromisos validados.
  const writes = [];
  const adminHttp = async (url, init = {}) => { if (init.method === 'POST') writes.push(JSON.parse(init.body)); return jsonResponse([]); };
  const ok = await tesoreriaInversionesAdmin({ body: { op: 'save-compromisos', items: [{ concepto: 'Cuota', monto: '100', moneda: 'USD' }, { concepto: 'x' }] } }, environment, adminHttp, { authenticate: async () => ({ id: 'u', email: 'felipe@grupopoliplast.com.ar' }), isAdmin });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.items.length, 1);
  assert.equal(writes[0][0].key, 'tesoreria-compromisos');
});

// --- Pantalla ---

const { TesoreriaInversiones } = await loadJsxModule('src/TesoreriaInversiones.jsx');

const READ = {
  ok: true, today: '2026-12-05', canEdit: true, canResolve: true,
  disponible: { ARS: 3000000, USD: 400 }, sinUsar: { ARS: 1000000, USD: -100 },
  compromisos: { dias: 30, total: { ARS: 2000000, USD: 500 }, lineas: [{ origen: 'manual', id: 'c-1', texto: 'Cuota de crédito: Cuota préstamo Galicia', monto: 1000000, moneda: 'ARS', fecha: '2026-12-10' }], avisos: [] },
  manuales: [{ id: 'c-1', concepto: 'Cuota préstamo Galicia', tipo: 'credito', monto: 1000000, moneda: 'ARS', fecha: '2026-11-10', repite: 'mensual' }], manualesAt: '2026-12-04T10:00:00Z',
  mercado: { dia: '2026-12-04', fondos: [{ key: 'fima-premium', nombre: 'FIMA Premium', banco: 'Galicia', tipo: 'Money market (T+0)', fecha: '2026-12-04', tnaDia: 29.5, tna30: 30.1, fuente: 'CAFCI' }], tasas: [{ key: 'badlar', nombre: 'BADLAR bancos privados', unidad: '% anual', valor: 31.25, fecha: '2026-12-03', fuente: 'BCRA' }], dolar: { mep: { venta: 1495, fecha: '2026-12-04', fuente: 'dolarapi.com (fuente pública, sin verificar)' } }, sinFuente: ['Caución bursátil (tasa del día en el ALyC)'] },
  propuestas: [{ id: 'p1', agente: 'tesorero', tipo: 'propuesta', estado: 'en_estudio', titulo: 'Pasar $ 1 M a FIMA Premium (T+0)', detalle: 'Rinde 30 % TNA; se rescata en el día.', creado: '2026-12-05T12:00:00Z' }],
  pregunta: { id: 'q1', agente: 'tesorero', tipo: 'pregunta', estado: 'pendiente', titulo: '¿Esta plata va a algún pago?', creado: '2026-12-05T11:00:00Z' },
  errores: [],
};

test('pantalla: mercado, plata sin usar, recomendaciones con Aprobar/Descartar/Responder y compromisos a mano', async () => {
  const calls = [];
  const fetcher = async (body) => { calls.push(body); return jsonResponse(body.op === 'read' ? READ : { ok: true }); };
  try {
    render(React.createElement(TesoreriaInversiones, { fetcher }));
    await waitFor(() => assert.ok(document.querySelector('.tes-inv-mercado table')));
    const text = document.querySelector('.tes-inv').textContent;
    assert.match(text, /Qué hacer con la plata/);
    assert.match(text, /no un asesoramiento profesional/);
    assert.match(text, /Plata sin usar estimada/);
    assert.match(text, /FIMA Premium \(Galicia\)/);
    assert.match(text, /30,1 % TNA \(30 días\)/);
    assert.match(text, /BADLAR/);
    assert.match(text, /Dólar MEP/);
    assert.match(text, /sin verificar/);
    assert.match(text, /Caución bursátil/);
    assert.match(text, /¿Esta plata va a algún pago\?/);
    assert.match(text, /En estudio/);
    assert.match(text, /Compromisos que la app no ve/);
    assert.ok(document.querySelector('.tes-inv-sinusar .gerencia-down'), 'los dólares en negativo se marcan');
    const aprobar = [...document.querySelectorAll('.tes-inv button')].find((button) => button.textContent === 'Aprobar');
    fireEvent.click(aprobar);
    await waitFor(() => assert.ok(calls.some((row) => row.op === 'resolve' && row.id === 'p1' && row.estado === 'aprobado')));
    const responder = [...document.querySelectorAll('.tes-inv-list')][0].querySelector('button');
    fireEvent.click(responder);
    const area = await waitFor(() => { const node = document.querySelector('#resp-q1'); assert.ok(node); return node; });
    fireEvent.change(area, { target: { value: 'Sí: el 10 vence la cuota del Galicia.' } });
    fireEvent.click([...document.querySelectorAll('.tes-inv-answer button')][0]);
    await waitFor(() => assert.ok(calls.some((row) => row.op === 'resolve' && row.id === 'q1' && row.estado === 'respondido' && /cuota/.test(row.respuesta))));
    const form = document.querySelector('.tes-inv-form');
    const inputs = form.querySelectorAll('input');
    fireEvent.change(inputs[0], { target: { value: 'Sueldos de diciembre' } });
    fireEvent.change(inputs[1], { target: { value: '2.500.000' } });
    fireEvent.submit(form);
    await waitFor(() => assert.ok(calls.some((row) => row.op === 'save-compromisos' && row.items.length === 2 && row.items[1].monto === 2500000)));
  } finally { cleanup(); }
});

test('pantalla: sin permiso (403) el bloque no aparece; Gerencia ve sin poder cargar', async () => {
  try {
    const view = render(React.createElement(TesoreriaInversiones, { fetcher: async () => jsonResponse({ error: 'Solo administradores y Gerencia.' }, 403) }));
    await waitFor(() => assert.ok(!view.container.querySelector('.tes-inv')));
  } finally { cleanup(); }
  try {
    render(React.createElement(TesoreriaInversiones, { fetcher: async () => jsonResponse({ ...READ, canEdit: false }) }));
    await waitFor(() => assert.ok(document.querySelector('.tes-inv-mercado')));
    assert.ok(!document.querySelector('.tes-inv-form'));
    assert.match(document.querySelector('.tes-inv').textContent, /Los carga un administrador/);
  } finally { cleanup(); }
});
