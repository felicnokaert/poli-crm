// 07/12 · Tesorería → «Proyección de caja a 13 semanas»: lógica pura, lectura del servidor (fetch simulado) y pantalla.
import "./setup-dom.mjs"; // arma el DOM (jsdom) también si se corre este archivo solo: node --test <archivo>
import { test } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { render, waitFor, cleanup, fireEvent } from '@testing-library/react';
import { loadJsxModule } from './helpers/load-jsx.mjs';
import {
  OPCIONES_BASE, PROYECCION_KEY, aciertos, diasDePago, entradasDeClientes, eventosCheques, eventosDiferidos, eventosManuales,
  eventosOrdenes, fotoDe, lunes, proyectarCaja, ritmoGastos, ritmoVentas, semanasDesde, sumarFoto, textoRojo,
  categoriasCubiertas, categoriaDeCompromiso, SIN_CAJA,
} from '../src/caja-proyeccion.mjs';
import { clientBalances } from '../src/client-balances.mjs';
import { cajaProyeccionAdmin, loadProyeccion } from '../lib/caja-proyeccion.mjs';
import { arToday } from '../src/ar-date.mjs';

const jsonResponse = (body, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => body, text: async () => JSON.stringify(body), headers: { get: () => null } });
const TODAY = '2026-12-09'; // miércoles

test('semanas: lunes a domingo, la 1 es la de hoy', () => {
  assert.equal(lunes(TODAY), '2026-12-07');
  assert.equal(lunes('2026-12-07'), '2026-12-07');
  assert.equal(lunes('2026-12-13'), '2026-12-07');
  const semanas = semanasDesde(TODAY);
  assert.equal(semanas.length, 13);
  assert.deepEqual(semanas[0], { n: 1, desde: '2026-12-07', hasta: '2026-12-13' });
  assert.equal(semanas[12].hasta, '2027-03-07');
});

test('días de pago: primera semana y desde que el saldo se relee son exactos; lo demás cuenta como máximo 30', () => {
  const rows = [
    // Cliente A: pagó en la primera semana dos veces.
    { company: 'POLIPLAST', cliente_id: 'A', tipo: 'FCA', numero: '0006-1', fecha: '2026-11-01', synced_at: '2026-11-05T10:00:00Z', saldo: 0 },
    { company: 'POLIPLAST', cliente_id: 'A', tipo: 'FCA', numero: '0006-2', fecha: '2026-11-10', synced_at: '2026-11-12T10:00:00Z', saldo: 0 },
    // Cliente B: visto en 0 recién en la puesta al día del 03/12 (fecha exacta desconocida → 30) y una exacta del 05/12.
    { company: 'POLIPLAST', cliente_id: 'B', tipo: 'COT', numero: '0003-1', fecha: '2026-09-01', synced_at: '2026-12-03T10:00:00Z', saldo: 0 },
    { company: 'POLIPLAST', cliente_id: 'B', tipo: 'FCB', numero: '0006-3', fecha: '2026-11-05', synced_at: '2026-12-05T10:00:00Z', saldo: 0 },
    // No cuentan: notas de crédito, borradores, Mercado Libre, con saldo, un solo comprobante.
    { company: 'POLIPLAST', cliente_id: 'C', tipo: 'NCA', numero: '0006-4', fecha: '2026-11-01', synced_at: '2026-11-02', saldo: 0 },
    { company: 'POLIPLAST', cliente_id: 'C', tipo: 'FCA', numero: '0006-00000000', fecha: '2026-11-01', synced_at: '2026-11-02', saldo: 0 },
    { company: 'POLIPLAST', cliente_id: 'C', tipo: 'FCA', numero: '0006-5', fecha: '2026-11-01', synced_at: '2026-11-02', saldo: 0, origen: 'MercadoLibre' },
    { company: 'POLIPLAST', cliente_id: 'D', tipo: 'FCA', numero: '0006-6', fecha: '2026-11-01', synced_at: '2026-11-02', saldo: 100 },
    { company: 'POLIPLAST', cliente_id: 'E', tipo: 'FCA', numero: '0006-7', fecha: '2026-11-01', synced_at: '2026-11-03', saldo: 0 },
  ];
  const dias = diasDePago(rows);
  assert.equal(dias.porCliente.get('POLIPLAST|A').dias, 3);
  assert.equal(dias.porCliente.get('POLIPLAST|B').dias, 30); // mediana de 30 y 30
  assert.equal(dias.porCliente.has('POLIPLAST|E'), false, 'un solo comprobante no alcanza');
  assert.equal(dias.observaciones, 5);
  assert.equal(dias.exactas, 4);
});

test('cobros de clientes: en su moneda, por el plazo del cliente; atrasado a la semana 2; más de 90 días = dudoso', () => {
  const rows = [
    { company: 'POLIPLAST', id: '1', numero: '0006-1', cliente_id: 'A', cliente: 'ALFA', tipo: 'FCA', fecha: '2026-12-01', total: 1000, saldo: 1000, moneda: '', synced_at: TODAY },
    { company: 'POLIPLAST', id: '2', numero: '0006-2', cliente_id: 'A', cliente: 'ALFA', tipo: 'FCA', fecha: '2026-12-02', total: 50, saldo: 50, moneda: '12756', tc: '1500', synced_at: TODAY },
    { company: 'POLIPLAST', id: '3', numero: '0006-3', cliente_id: 'B', cliente: 'BETA', tipo: 'COT', fecha: '2026-10-20', total: 300, saldo: 300, moneda: '', synced_at: TODAY },
    { company: 'POLIPLAST', id: '4', numero: '0006-4', cliente_id: 'B', cliente: 'BETA', tipo: 'FCA', fecha: '2026-08-01', total: 900, saldo: 900, moneda: '', synced_at: TODAY },
    // Nota de crédito que anula SU factura: esa factura no entra.
    { company: 'POLIPLAST', id: '5', numero: '0006-5', cliente_id: 'C', cliente: 'GAMA', tipo: 'FCA', fecha: '2026-12-01', total: 200, saldo: 200, moneda: '', synced_at: TODAY },
    { company: 'POLIPLAST', id: '6', numero: '0006-6', cliente_id: 'C', cliente: 'GAMA', tipo: 'NCA', fecha: '2026-12-02', total: -200, saldo: 200, moneda: '', asociado: '5', synced_at: TODAY },
  ];
  const dias = { porCliente: new Map([['POLIPLAST|A', { dias: 10, n: 4 }]]) };
  const { eventos, atrasado } = entradasDeClientes(clientBalances(rows, { today: TODAY }).clients, dias, TODAY);
  const alfaArs = eventos.find((e) => e.texto.startsWith('ALFA') && e.moneda === 'ARS');
  assert.equal(alfaArs.fecha, '2026-12-11');
  assert.equal(alfaArs.monto, 1000);
  const alfaUsd = eventos.find((e) => e.texto.startsWith('ALFA') && e.moneda === 'USD');
  assert.equal(alfaUsd.monto, 50, 'los dólares quedan en dólares');
  const beta = eventos.find((e) => e.origen === 'clientes' && e.texto.startsWith('BETA'));
  assert.equal(beta.fecha, '2026-12-16', 'COT atrasada (30 días sin historia) → semana que viene');
  assert.equal(beta.atrasado, true);
  assert.equal(atrasado.ARS, 300);
  const dudoso = eventos.find((e) => e.origen === 'dudoso');
  assert.equal(dudoso.monto, 900);
  assert.ok(!eventos.some((e) => e.texto.startsWith('GAMA')), 'anulada por su nota de crédito');
});

test('cheques, diferidos, órdenes, compromisos y ritmos', () => {
  const ch = eventosCheques([
    { nro: '1', banco: 'Galicia', fecha_pago: '2026-12-20', importe: 1000, estado: 'en_cartera' },
    { nro: '2', banco: 'Nación', fecha_pago: '2026-11-30', importe: 500, estado: 'en_cartera' },
    { nro: '3', fecha_pago: '2026-12-20', importe: 9, estado: 'acreditado' },
  ], TODAY);
  assert.deepEqual(ch.map((e) => [e.fecha, e.monto, e.vencido]), [['2026-12-20', 1000, false], [TODAY, 500, true]]);

  const monedaDe = new Map([['c-ars', 'ARS'], ['c-usd', 'USD']]);
  const dif = eventosDiferidos([
    { caja_id: 'c-usd', fecha: '2026-12-30', importe: -200, concepto: 'pago_proveedor', contraparte: 'MAS TIN' },
    { caja_id: 'otra', fecha: '2026-12-30', importe: -999 },
    { caja_id: 'c-ars', fecha: TODAY, importe: -5 },
  ], monedaDe, TODAY);
  assert.deepEqual(dif.map((e) => [e.moneda, e.monto]), [['USD', 200]]);

  const oc = eventosOrdenes([
    { id: 'o1', number: '12', supplier: 'Proveedor', status: 'pedida', eta: '2026-12-28', currency: 'USD' },
    { id: 'o2', status: 'en_camino', eta: '2026-12-01', currency: 'ARS' },
    { id: 'o3', status: 'pedida', currency: 'ARS' },
    { id: 'o4', status: 'borrador', currency: 'ARS' },
    { id: 'o5', status: 'pedida', is_test: true, currency: 'ARS' },
  ], [{ order_id: 'o1', quantity: 2, unit_cost: 100 }, { order_id: 'o2', quantity: 1, unit_cost: 50 }, { order_id: 'o4', quantity: 1, unit_cost: 9 }, { order_id: 'o5', quantity: 1, unit_cost: 9 }], TODAY);
  assert.deepEqual(oc.eventos.map((e) => [e.fecha, e.monto, e.moneda]), [['2026-12-28', 200, 'USD'], [TODAY, 50, 'ARS']]);
  assert.equal(oc.sinCosto, 1);

  const man = eventosManuales([
    { id: 'c-0001', concepto: 'Cuota préstamo', tipo: 'credito', monto: 100, moneda: 'ARS', fecha: '2026-11-10', repite: 'mensual' },
    { id: 'c-0002', concepto: 'Aguinaldo', tipo: 'sueldos', monto: 50, moneda: 'ARS', fecha: '2026-12-18' },
    { id: 'c-0003', concepto: 'Sin fecha', tipo: 'otro', monto: 7, moneda: 'USD' },
  ], TODAY, '2027-03-07');
  assert.deepEqual(man.filter((e) => e.texto.includes('Cuota')).map((e) => e.fecha), ['2026-12-10', '2027-01-10', '2027-02-10']);
  assert.ok(man.some((e) => e.fecha === TODAY && e.moneda === 'USD'));

  const ventas = ritmoVentas([
    { tipo: 'FCA', numero: '1', fecha: '2026-12-01', total: 800, moneda: '' },
    { tipo: 'COT', numero: '2', fecha: '2026-11-20', total: 800, moneda: '' },
    { tipo: 'NCA', numero: '3', fecha: '2026-11-20', total: -800, moneda: '' },
    { tipo: 'FCA', numero: '4', fecha: '2026-12-01', total: 9999, moneda: '', origen: 'MercadoLibre' },
    { tipo: 'FCE', numero: '5', fecha: '2026-12-01', total: 80, moneda: '12756' },
  ], TODAY);
  assert.deepEqual(ventas, { ARS: 100, USD: 10 });
  const gastos = ritmoGastos([{ fecha: '2026-12-01', moneda: 'ARS', total: 1200 }, { fecha: '2026-12-01', moneda: 'ARS', total: 999, anulado: true }], TODAY);
  assert.deepEqual({ ARS: gastos.ARS, USD: gastos.USD, cantidad: gastos.cantidad }, { ARS: 100, USD: 0, cantidad: 1 });
  assert.deepEqual(gastos.lineas, [{ moneda: 'ARS', grupo: 'sin-caja', categoria: 'varios', monto: 100 }]);
});

test('proyección: monedas separadas, opciones y primera semana en rojo', () => {
  const input = {
    today: TODAY, saldoInicial: { ARS: 1000, USD: 50 },
    eventos: [
      { origen: 'cheques', fecha: TODAY, monto: 200, moneda: 'ARS', texto: 'Cheque' },
      { origen: 'ordenes', fecha: '2026-12-22', monto: 1500, moneda: 'ARS', texto: 'OC' },
      { origen: 'dudoso', fecha: '2026-12-16', monto: 10000, moneda: 'ARS', texto: 'Viejo' },
      { origen: 'diferidos', fecha: '2026-12-15', monto: 20, moneda: 'USD', texto: 'Cheque propio' },
      { origen: 'ordenes', fecha: '2027-06-01', monto: 1, moneda: 'ARS', texto: 'Fuera' },
    ],
    ventasSemana: { ARS: 100, USD: 0 }, gastosSemana: { ARS: 10, USD: 0 }, demoraVentas: 14,
  };
  const base = proyectarCaja(input, OPCIONES_BASE);
  assert.equal(base.ARS.semanas[0].entra, 200);
  assert.equal(base.ARS.semanas[0].saldo, 1190);
  assert.equal(base.ARS.semanas[2].sale, 1510);
  assert.equal(base.ARS.rojo.n, 3);
  assert.equal(textoRojo(base, 'ARS'), 'La semana 3 (del 21/12) queda en rojo por $ 330.');
  assert.equal(base.USD.semanas[1].saldo, 30, 'los dólares no se mezclan con los pesos');
  assert.equal(base.USD.rojo, null);
  assert.equal(base.dudoso.ARS, 10000);
  assert.equal(base.fuera, 1);

  const conTodo = proyectarCaja(input, { ventas: true, gastos: false, dudoso: true });
  assert.equal(conTodo.ARS.semanas[1].entra, 10000, 'dudoso sumado; ventas recién desde la semana 3 (14 días)');
  assert.equal(conTodo.ARS.semanas[2].entra, 100);
  assert.equal(conTodo.ARS.rojo, null);
});

test('foto semanal y «qué tan bien acertamos»', () => {
  const p1 = proyectarCaja({ today: '2026-11-25', saldoInicial: { ARS: 1000, USD: 0 }, eventos: [{ origen: 'cheques', fecha: '2026-11-26', monto: 500, moneda: 'ARS', texto: 'x' }] }, OPCIONES_BASE);
  const foto1 = fotoDe(p1, '2026-11-25');
  assert.equal(foto1.semana, '2026-11-23');
  assert.equal(foto1.finales[0].ARS, 1500);
  const hist1 = sumarFoto([], foto1);
  assert.equal(hist1.length, 1);
  assert.equal(sumarFoto(hist1, fotoDe(p1, '2026-11-27')), null, 'una sola foto por semana');
  const foto2 = { semana: '2026-11-30', dia: '2026-11-30', inicial: { ARS: 1400, USD: 0 }, finales: [] };
  const hist2 = sumarFoto(hist1, foto2);
  const many = Array.from({ length: 30 }, (_, i) => ({ semana: `2026-${String(1 + Math.floor(i / 4)).padStart(2, '0')}-${String(1 + (i % 4) * 7).padStart(2, '0')}`, finales: [] }));
  assert.equal(sumarFoto(many, foto2).length, 26);

  const result = aciertos(hist2, { semana: '2026-12-07', dia: TODAY, inicial: { ARS: 1300, USD: 0 } });
  assert.equal(result.filas.length, 2);
  const una = result.filas.find((f) => f.semanas === 1);
  assert.deepEqual(una.ARS, { proyectado: 1500, real: 1400, dif: -100 });
  assert.equal(result.resumen[0].semanas, 1);
  assert.equal(result.resumen[0].ARS, 100);
  assert.deepEqual(aciertos([], null), { filas: [], resumen: [] });
});

test('gastos por caja y categoría; lo que ya es compromiso o lo calcula RRHH no se cuenta dos veces', () => {
  const manuales = [
    { concepto: 'Alquiler depósito VD', tipo: 'alquiler', monto: 100, moneda: 'ARS', fecha: '2026-12-10', repite: 'mensual', caja: 'c1' },
    { concepto: 'Edenor', tipo: 'otro', monto: 5, moneda: 'ARS', fecha: '2026-12-20' },
    { concepto: 'Sueldos noviembre', tipo: 'sueldos', monto: 999, moneda: 'ARS', fecha: '2026-12-01' },
    { concepto: 'Cuota', tipo: 'credito', monto: 7, moneda: 'ARS', categoria: 'impuestos' },
  ];
  assert.equal(categoriaDeCompromiso({ concepto: 'Edenor', tipo: 'otro' }), 'luz');
  assert.equal(categoriaDeCompromiso({ concepto: 'Préstamo', tipo: 'credito' }), '');
  const cubiertas = categoriasCubiertas(manuales, { sueldosAuto: true });
  assert.deepEqual([...cubiertas.keys()].sort(), ['alquiler', 'impuestos', 'luz', 'sueldos']);
  assert.match(cubiertas.get('alquiler').motivo, /Alquiler depósito VD/);
  const gastos = ritmoGastos([
    { fecha: '2026-12-01', moneda: 'ARS', total: 1200, categoria: 'alquiler', caja: 'Caja Poliplast' },
    { fecha: '2026-12-01', moneda: 'ARS', total: 840, categoria: 'combustible', caja: 'Caja Poliplast' },
    { fecha: '2026-12-01', moneda: 'ARS', total: 840, categoria: 'comida', caja: 'Caja desconocida' },
    { fecha: '2026-12-01', moneda: 'ARS', total: 8400, categoria: 'sueldos' },
  ], TODAY, 84, { grupoDeNombre: new Map([['caja poliplast', 'empresas']]), excluir: cubiertas });
  assert.equal(gastos.ARS, 140, 'solo combustible y comida (alquiler y sueldos ya entran por otro lado)');
  assert.deepEqual(gastos.lineas.map((l) => [l.grupo, l.categoria, l.monto]), [['empresas', 'combustible', 70], [SIN_CAJA, 'comida', 70]]);
  assert.deepEqual(gastos.excluidos.map((e) => [e.id, e.ARS]).sort(), [['alquiler', 100], ['sueldos', 700]]);
  // Compromisos: salen de su caja; los de tipo sueldos no se cuentan si RRHH los calcula.
  const ev = eventosManuales(manuales, TODAY, '2027-03-07', { grupoDeCaja: new Map([['c1', 'empresas']]), excluirTipos: new Set(['sueldos']) });
  assert.ok(ev.every((e) => !e.texto.includes('Sueldos')));
  assert.ok(ev.filter((e) => e.texto.includes('Alquiler')).every((e) => e.grupo === 'empresas' && e.caja === 'c1'));
});

test('proyección por caja: saldo de esa caja y solo lo que entra o sale por ella', () => {
  const input = {
    today: TODAY, saldoInicial: { ARS: 1000, USD: 0 }, saldoPorGrupo: { empresas: { ARS: 600, USD: 0 }, bancos: { ARS: 400, USD: 0 } },
    eventos: [
      { origen: 'manual', fecha: TODAY, monto: 100, moneda: 'ARS', texto: 'Alquiler', grupo: 'empresas' },
      { origen: 'clientes', fecha: TODAY, monto: 50, moneda: 'ARS', texto: 'ALFA' },
      { origen: 'sueldos', fecha: '2027-01-04', monto: 300, moneda: 'ARS', texto: 'Sueldos de diciembre 2026 · Grande SA (3 personas)' },
    ],
    gastosSemana: [{ moneda: 'ARS', grupo: 'empresas', categoria: 'combustible', monto: 10 }, { moneda: 'ARS', grupo: SIN_CAJA, categoria: 'comida', monto: 5 }],
  };
  const todas = proyectarCaja(input, OPCIONES_BASE);
  assert.equal(todas.ARS.inicial, 1000);
  assert.equal(todas.ARS.semanas[0].sale, 115);
  assert.ok(todas.ARS.semanas[4].lineas.some((l) => l.origen === 'sueldos'), 'los sueldos salen el primer día hábil');
  const empresas = proyectarCaja(input, { ...OPCIONES_BASE, grupo: 'empresas' });
  assert.equal(empresas.ARS.inicial, 600);
  assert.equal(empresas.ARS.semanas[0].sale, 110);
  assert.equal(empresas.ARS.semanas[0].entra, 0);
  const sinCaja = proyectarCaja(input, { ...OPCIONES_BASE, grupo: SIN_CAJA });
  assert.equal(sinCaja.ARS.inicial, 0);
  assert.equal(sinCaja.ARS.semanas[0].entra, 50);
  assert.equal(sinCaja.ARS.semanas[0].sale, 5);
  assert.equal(sinCaja.ARS.sale, 5 * 13 + 300);
});

// --- Servidor ---

function fakeHttp(routes, writes = []) {
  return async (url, init = {}) => {
    if (init.method === 'POST') { writes.push({ url, body: JSON.parse(init.body) }); return jsonResponse([]); }
    for (const [pattern, body] of routes) if (url.includes(pattern)) return jsonResponse(typeof body === 'function' ? body(url) : body);
    return jsonResponse([]);
  };
}
const environment = { SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'k' };
const ROUTES = [
  ['/cajas?', [{ id: 'c1', nombre: 'Caja Poliplast', tipo: 'efectivo', moneda: 'ARS', unidad_id: 'u1', saldo_inicial: 0, activa: true }, { id: 'c2', nombre: 'Banco USD', tipo: 'banco', moneda: 'USD', unidad_id: 'u1', saldo_inicial: 0, activa: true }]],
  ['/saldos_cajas?', [{ caja_id: 'c1', saldo: 5000 }, { caja_id: 'c2', saldo: 100 }]],
  ['/unidades_negocio?', [{ id: 'u1', codigo: 'POLIPLAST' }]],
  ['/movimientos_caja?', [{ caja_id: 'c1', fecha: '2026-12-20', importe: -10, concepto: 'pago_proveedor' }]],
  ['/cheques?', [{ nro: '9', banco: 'Galicia', fecha_pago: '2000-01-01', importe: 700, estado: 'en_cartera' }]],
  ['/purchase_orders?', []],
  ['saldo=eq.0', []],
  ['contabilium_comprobantes?select=company,id', [{ company: 'POLIPLAST', id: '1', numero: '0006-1', cliente_id: 'A', cliente: 'ALFA', tipo: 'FCA', fecha: '2026-12-01', total: 1000, saldo: 1000, moneda: '' }]],
];

test('servidor: arma saldo inicial y eventos; tolera lecturas que fallan', async () => {
  const http = fakeHttp([['/gastos?', () => { throw new Error('sin tabla'); }], ...ROUTES]);
  const data = await loadProyeccion({ select: async (path) => (await http(`${environment.SUPABASE_URL}/rest/v1/${path}`)).json(), upsert: async () => {} }, environment, http, { today: TODAY });
  assert.deepEqual(data.saldoInicial, { ARS: 5000, USD: 100 });
  assert.ok(data.eventos.some((e) => e.origen === 'cheques' && e.monto === 700 && e.fecha === TODAY));
  assert.ok(data.eventos.some((e) => e.origen === 'clientes' && e.texto.startsWith('ALFA')));
  assert.ok(data.eventos.some((e) => e.origen === 'diferidos' && e.monto === 10 && e.moneda === 'ARS'));
  assert.ok(data.errores.some((e) => e.startsWith('gastos')));
  assert.ok(data.avisos.some((a) => a.includes('compromisos')));
});

test('servidor: los sueldos de RRHH entran como total por empresa y sacan el compromiso «Sueldos» y la categoría', async () => {
  const sueldos = [
    ['rrhh_sueldos_config?', [{ id: 'principal', datos: { escala: [{ categoria: 'B', remunerativo: 1000, noRemunerativo: 0 }], cargasPct: 20 } }]],
    ['rrhh_sueldo_legajo?', ['1', '2', '3'].map((id) => ({ legajo_id: id, categoria: 'B' }))],
    ['rrhh_legajos?', ['1', '2', '3'].map((id) => ({ id, razon_social: 'Grande SA', estado: 'activo' }))],
    ['crm_system_status?select=detail&key=eq.tesoreria-compromisos', [{ detail: { items: [{ id: 'c-sueldo', concepto: 'Sueldos', tipo: 'sueldos', monto: 99999, moneda: 'ARS', fecha: '2027-01-05' }] } }]],
    ['/gastos?', [{ fecha: TODAY, moneda: 'ARS', total: 8400, categoria: 'sueldos' }, { fecha: TODAY, moneda: 'ARS', total: 840, categoria: 'combustible', caja: 'Caja Poliplast' }]],
  ];
  const http = fakeHttp([...sueldos, ...ROUTES]);
  const data = await loadProyeccion({ select: async (path) => (await http(`${environment.SUPABASE_URL}/rest/v1/${path}`)).json(), upsert: async () => {} }, environment, http, { today: TODAY });
  const ev = data.eventos.filter((e) => e.origen === 'sueldos');
  assert.ok(ev.length >= 3);
  assert.ok(ev.every((e) => /Grande SA \(3 personas\)|Aguinaldo/.test(e.texto)));
  assert.ok(!data.eventos.some((e) => e.origen === 'manual' && e.monto === 99999), 'el compromiso «Sueldos» no se cuenta dos veces');
  assert.ok(data.avisos.some((a) => a.includes('«Sueldos»')));
  assert.deepEqual(data.gastosSemana.map((l) => [l.grupo, l.categoria]), [['empresas', 'combustible']]);
  assert.equal(data.gastosExcluidos[0].id, 'sueldos');
  assert.equal(data.sueldos.configurada, true);
  assert.deepEqual(data.saldoPorGrupo.empresas, { ARS: 5000, USD: 0 });
  assert.ok(!JSON.stringify(data).includes('legajo_id'), 'nada por persona llega a Gerencia');
});

test('servidor: solo administradores y Gerencia; la foto la guarda un administrador una vez por semana', async () => {
  const isAdmin = (mail) => mail === 'felipe@grupopoliplast.com.ar';
  const nobody = await cajaProyeccionAdmin({ body: { op: 'read' } }, environment, fakeHttp([]), { authenticate: async () => ({ id: 'u', email: 'brenda@grupopoliplast.com.ar' }), isAdmin, scope: async () => ({ role: 'comercial' }) });
  assert.equal(nobody.status, 403);

  const writesG = [];
  const gerencia = await cajaProyeccionAdmin({ body: { op: 'read' } }, environment, fakeHttp(ROUTES, writesG), { authenticate: async () => ({ id: 'u', email: 'david@grupopoliplast.com.ar' }), isAdmin, scope: async () => ({ role: 'gerencia' }) });
  assert.equal(gerencia.status, 200);
  assert.equal(writesG.length, 0, 'Gerencia no guarda la foto');

  const writes = [];
  const admin = { authenticate: async () => ({ id: 'u', email: 'felipe@grupopoliplast.com.ar' }), isAdmin };
  const ok = await cajaProyeccionAdmin({ body: { op: 'read' } }, environment, fakeHttp(ROUTES, writes), admin);
  assert.equal(ok.status, 200);
  assert.equal(ok.body.guardada, true);
  assert.equal(writes[0].body[0].key, PROYECCION_KEY);
  assert.equal(writes[0].body[0].detail.semanas.length, 1);

  const ya = [['crm_system_status?select=detail&key=eq.caja-proyeccion', [{ detail: { semanas: [{ semana: lunes(arToday()), dia: arToday(), inicial: { ARS: 1, USD: 0 }, finales: [] }] } }]], ...ROUTES];
  const writes2 = [];
  const again = await cajaProyeccionAdmin({ body: { op: 'read' } }, environment, fakeHttp(ya, writes2), admin);
  assert.equal(again.body.guardada, false);
  assert.equal(writes2.length, 0);
});

// --- Pantalla ---

const { CajaProyeccion } = await loadJsxModule('src/CajaProyeccion.jsx');

test('pantalla: tabla por moneda, aviso de la primera semana en rojo, opciones y oculto para el resto', async () => {
  const today = arToday();
  const READ = {
    ok: true, today, saldoInicial: { ARS: 1000, USD: 50 },
    eventos: [{ origen: 'ordenes', fecha: today, monto: 3000, moneda: 'ARS', texto: 'OC 12 · Proveedor' }, { origen: 'dudoso', fecha: today, monto: 5000, moneda: 'ARS', texto: 'Viejo' }],
    ventasSemana: { ARS: 0, USD: 0 }, gastosSemana: { ARS: 0, USD: 0 }, demoraVentas: 30, dias: { conHistoria: 3 }, atrasado: { ARS: 0, USD: 0 },
    avisos: ['No hay compromisos cargados a mano.'], historial: [], errores: [],
  };
  const view = render(React.createElement(CajaProyeccion, { fetcher: async () => jsonResponse(READ) }));
  await waitFor(() => assert.ok(view.container.querySelector('.caja-rojo')));
  assert.match(view.container.querySelector('.caja-rojo').textContent, /La semana 1 .* queda en rojo por \$ 2\.000/);
  assert.equal(view.container.querySelectorAll('.caja-table tbody tr').length, 13);
  assert.ok(view.container.querySelector('.caja-aciertos').textContent.includes('Todavía no hay con qué comparar'));
  assert.ok(view.container.querySelector('.caja-aciertos').textContent.includes('Cómo nos fue con lo que proyectamos'));
  assert.ok(view.container.querySelector('.caja-proy-grupo select'));
  // Contar la deuda dudosa saca el rojo.
  const dudoso = [...view.container.querySelectorAll('.caja-proy-opts input')][2];
  fireEvent.click(dudoso);
  await waitFor(() => assert.ok(!view.container.querySelector('.caja-rojo')));
  // Dólares por separado.
  const usd = [...view.container.querySelectorAll('.segmented button')].find((b) => b.textContent.startsWith('Dólares'));
  fireEvent.click(usd);
  await waitFor(() => assert.ok(view.container.querySelector('.caja-resumen').textContent.includes('USD 50')));
  cleanup();

  const hidden = render(React.createElement(CajaProyeccion, { fetcher: async () => jsonResponse({ error: 'no' }, 403) }));
  await waitFor(() => assert.ok(!hidden.container.querySelector('.caja-proy')));
  cleanup();
});
