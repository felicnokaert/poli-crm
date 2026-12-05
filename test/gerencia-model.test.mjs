// 02/12 · Gerencia v2: períodos, vendedores que son usuarios, saldos por antigüedad, tesorería, equipo y reporte.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  compareMaps, defaultPick, despachosStats, groupSellerRows, pctChange, periodOptions, preparadoresStats, recibosStats,
  reporteGeneral, resolvePeriod, salesBreakdown, saldosResumen, sellerUsers, tablaStock, tesoreria,
} from '../src/gerencia-model.mjs';

const TODAY = '2026-12-02';

test('períodos: mes, trimestre, semestre, año y rango (sin pasarse de hoy)', () => {
  const meses = periodOptions('mes', TODAY);
  assert.equal(meses.length, 24);
  assert.deepEqual(meses[0], { value: '2026-12', label: 'dic 2026', from: '2026-12-01', to: TODAY });
  assert.deepEqual(meses[1], { value: '2026-11', label: 'nov 2026', from: '2026-11-01', to: '2026-11-30' });
  assert.equal(meses[12].value, '2025-12');
  assert.equal(periodOptions('mes', '2026-01-15')[1].value, '2025-12');
  assert.deepEqual(periodOptions('trimestre', TODAY)[0], { value: '2026-T4', label: '4.º trim. 2026', from: '2026-10-01', to: TODAY });
  assert.equal(periodOptions('trimestre', '2026-02-10')[1].value, '2025-T4');
  assert.deepEqual(periodOptions('semestre', TODAY)[1], { value: '2026-S1', label: '1.er sem. 2026', from: '2026-01-01', to: '2026-06-30' });
  assert.deepEqual(periodOptions('anio', TODAY)[1], { value: '2025', label: '2025', from: '2025-01-01', to: '2025-12-31' });
  assert.deepEqual(resolvePeriod({ type: 'rango', from: '2026-11-20', to: '2026-11-05' }, TODAY), { from: '2026-11-05', to: '2026-11-20', label: '05/11/26 al 20/11/26' });
  assert.equal(resolvePeriod({ type: 'rango', from: '', to: '' }, TODAY), null);
  assert.equal(resolvePeriod(defaultPick('mes', TODAY, 1), TODAY).from, '2026-11-01');
});

test('comparación: diferencia y % (sin B no hay %), «Otros» al final', () => {
  assert.equal(pctChange(120, 100), 20);
  assert.equal(pctChange(80, 100), -20);
  assert.equal(pctChange(5, 0), null);
  const a = new Map([['x', { label: 'X', usd: 50 }], ['otros', { label: 'Otros', usd: 999, last: true }]]);
  const b = new Map([['x', { label: 'X', usd: 100 }], ['y', { label: 'Y', usd: 10 }]]);
  const rows = compareMaps(a, b);
  assert.deepEqual(rows.map((row) => row.key), ['x', 'y', 'otros']);
  assert.deepEqual(rows[0], { key: 'x', label: 'X', a: 50, b: 100, diff: -50, pct: -50, last: false });
  assert.equal(compareMaps(a, b, { top: 1 }).length, 1);
});

test('ventas por empresa/canal y por producto: sin impuesto interno ni borradores; NC resta', () => {
  const comprobantes = [
    { company: 'POLIPLAST', id: 1, tipo: 'FCA', numero: '0006-1' },
    { company: 'POLIPLAST', id: 2, tipo: 'NCA', numero: '0006-2' },
    { company: 'POLIOCHO', id: 3, tipo: 'COT', numero: '0003-3', total: 500 },
    { company: 'POLIPLAST', id: 4, tipo: 'FCA', numero: '0006-00000000' },
  ];
  const items = [
    { company: 'POLIPLAST', comprobante_id: 1, codigo: 'A', nombre: 'Prod A', signo: 1, neto: 1000, neto_usd: 10, canal: 'ml' },
    { company: 'POLIPLAST', comprobante_id: 1, codigo: 'IMP.INT', nombre: 'IMPUESTO INTERNO', signo: 1, neto: 99, neto_usd: 1, canal: 'ml' },
    { company: 'POLIPLAST', comprobante_id: 2, codigo: 'A', nombre: 'Prod A', signo: -1, neto: 200, neto_usd: 2, canal: 'ml' },
    { company: 'POLIPLAST', comprobante_id: 4, codigo: 'A', nombre: 'Prod A', signo: 1, neto: 5000, neto_usd: 50, canal: 'ml' },
  ];
  const { canal, product, total } = salesBreakdown({ comprobantes, items });
  assert.equal(canal.get('POLIPLAST|ml').usd, 8);
  assert.equal(canal.get('POLIPLAST|ml').label, 'Poliplast · Mercado Libre');
  assert.equal(canal.get('POLIOCHO|sin-detalle').ars, 500);
  assert.equal(product.get('A').usd, 8);
  assert.equal(total.usd, 8);
});

test('vendedores: solo los usuarios de la app con su nombre; el resto «Otros»', () => {
  const names = { 1: 'Felipe', 2: 'Juan', 3: 'Ezequiel', 4: 'Nahuel' };
  const emails = { 1: 'felipe@grupopoliplast.com.ar', 2: 'juan@grupopoliplast.com.ar' };
  const users = [{ email: 'felipe@grupopoliplast.com.ar', full_name: 'Felipe Cnokaert' }, { email: 'juan@grupopoliplast.com.ar', full_name: 'JUAN CNOKAERT' }, { email: 'nahuel@grupopoliplast.com.ar', full_name: '' }, { email: 'expedicion@grupopoliplast.com.ar', full_name: 'Expedición' }];
  const map = sellerUsers({ names, emails, users });
  assert.deepEqual([...map.keys()].sort(), ['1', '2', '4']);
  assert.equal(map.get('2').name, 'Juan');
  assert.equal(map.get('4').email, 'nahuel@grupopoliplast.com.ar', 'Nahuel se reconoce por el mail aunque no tenga el número cargado');
  // Sin la lista de usuarios: solo quien tiene mail cargado.
  assert.deepEqual([...sellerUsers({ names, emails, users: [] }).keys()].sort(), ['1', '2']);
  const rows = [
    { id: '2', name: 'Vendedor 2', usd: 10, ars: 100, comprobantes: 2, clients: 1, units: 1, withoutLines: 0 },
    { id: '3', name: 'Ezequiel', usd: 50, ars: 500, comprobantes: 5, clients: 3, units: 1, withoutLines: 0 },
    { id: 'sin-vendedor', name: 'Sin vendedor', usd: 1, ars: 10, comprobantes: 1, clients: 1, units: 1, withoutLines: 0 },
  ];
  const grouped = groupSellerRows(rows, map);
  assert.deepEqual(grouped.map((row) => row.name), ['Juan', 'Otros']);
  assert.equal(grouped[1].usd, 51);
  assert.deepEqual(grouped[1].others, ['Ezequiel', 'Sin vendedor']);
});

test('saldos: nos deben por antigüedad (con COT), a favor aparte, sin mezclar monedas', () => {
  const rows = [
    { company: 'POLIPLAST', cliente: 'A', cliente_id: 1, tipo: 'FCA', fecha: '2026-11-25', total: 100, saldo: 100, moneda: '1' },
    { company: 'POLIPLAST', cliente: 'A', cliente_id: 1, tipo: 'FCA', fecha: '2026-10-20', total: 50, saldo: 50, moneda: '1' },
    { company: 'POLIOCHO', cliente: 'B', cliente_id: 2, tipo: 'COT', fecha: '2026-08-01', total: 30, saldo: 30, moneda: '1' },
    { company: 'POLIPLAST', cliente: 'C', cliente_id: 3, tipo: 'FCA', fecha: '2026-11-30', total: 10, saldo: 10, moneda: '12756' },
    { company: 'POLIPLAST', cliente: 'D', cliente_id: 4, tipo: 'NCA', fecha: '2026-11-01', total: -40, saldo: -40, moneda: '1' },
    { company: 'POLIPLAST', cliente: 'E', cliente_id: 5, tipo: 'NCA', fecha: '2026-11-01', total: -40, saldo: 40, moneda: '1' },
    { company: 'POLIPLAST', cliente: 'F', cliente_id: 6, tipo: 'FCA', fecha: '2026-11-01', total: 70, saldo: -5, moneda: '1' },
    { company: 'POLIPLAST', cliente: 'G', cliente_id: 7, tipo: 'FCA', numero: '0006-00000000', fecha: '2026-11-01', total: 70, saldo: 70, moneda: '1' },
  ];
  const s = saldosResumen(rows, TODAY);
  assert.deepEqual(s.deben.ARS, { total: 180, b30: 100, b60: 50, mas: 30, clientes: 2, comprobantes: 3 });
  assert.equal(s.deben.USD.total, 10);
  assert.equal(s.favor.ARS.total, 45, 'NC sin usar (saldo positivo, 40) + pago de más (5); la NC vieja con saldo negativo ya está aplicada y no cuenta');
  assert.equal(s.deudores[0].cliente, 'C', 'los dólares pesan como dólares al ordenar');
  assert.equal(s.deudores.find((row) => row.cliente === 'A').days, 43);
  assert.equal(s.empresas.find((row) => row.company === 'POLIOCHO').cotARS, 30);
});

test('tesorería: empresas sin terceros, MASTIN todo junto con la cuenta promo adentro, SERCOB aparte', () => {
  const cajas = [
    { id: 1, empresa: 'POLIPLAST', nombre: 'Galicia', tipo: 'banco', moneda: 'ARS', saldo: 1000, ultimo_movimiento: '2026-12-01' },
    { id: 2, empresa: 'POLIPLAST', nombre: 'Caja USD', tipo: 'efectivo', moneda: 'USD', saldo: 50, ultimo_movimiento: '2026-11-28' },
    { id: 3, empresa: 'MASTIN', nombre: 'MASTIN Galicia', tipo: 'banco', moneda: 'ARS', saldo: 300, ultimo_movimiento: '2026-11-30' },
    { id: 4, empresa: 'MASTIN', nombre: 'MASTIN Santander', tipo: 'banco', moneda: 'ARS', saldo: 200, ultimo_movimiento: '2026-12-02' },
    { id: 5, empresa: 'SERCOB', nombre: 'SERCOB', tipo: 'banco', moneda: 'ARS', saldo: 70 },
    { id: 6, empresa: 'POLIOCHO', nombre: 'Cuenta promo', tipo: 'efectivo', moneda: 'ARS', saldo: 40 },
  ];
  const t = tesoreria(cajas);
  assert.deepEqual(t.total, { ARS: 1000, USD: 50 }, 'la promo es plata para MAS TIN: no suma en lo nuestro');
  assert.deepEqual(t.mastin.total, { ARS: 540, USD: 0 }, 'MAS TIN incluye la promo');
  assert.equal(t.mastin.ultimo, '2026-12-02');
  assert.equal(t.sercob.total.ARS, 70);
  assert.equal(t.promo.total.ARS, 40);
  assert.deepEqual(t.empresas.map((row) => row.empresa), ['POLIPLAST']);
});

test('equipo: efectividad de preparadores, despachos por operario y cobros por persona', () => {
  const scans = [
    { por: 'Marcos', estado: 'preparado', lineas: [{ qty: 2 }] },
    { por: 'Marcos', estado: 'preparado', lineas: [{ qty: 1 }] },
    { por: 'marcos', estado: 'cancelado', lineas: [{ qty: 9 }] },
    { por: 'Neyen', estado: 'preparado', lineas: [] },
  ];
  const reclamos = [{ preparo: 'Marcos', responsable: 'preparador' }, { preparo: 'Neyen', responsable: 'vendedor' }];
  const rows = preparadoresStats(scans, reclamos);
  assert.deepEqual(rows[0], { nombre: 'Marcos', envios: 2, unidades: 3, reclamos: 1, efectividad: 50 });
  assert.equal(rows[1].efectividad, 100);
  const despachos = despachosStats([
    { tipo: 'estado', a_estado: 'despachado', operador: 'Braian' },
    { tipo: 'estado', a_estado: 'entregado', operador: '', user_email: 'expedicion@grupopoliplast.com.ar' },
    { tipo: 'estado', a_estado: 'cargado', operador: 'Braian' },
  ]);
  assert.deepEqual(despachos.map((row) => [row.nombre, row.despachados, row.entregados]), [['Braian', 1, 0], ['Expedicion', 0, 1]]);
  const recibos = recibosStats([{ subido_por: 'nahuel@grupopoliplast.com.ar', confirmado_por: 'u1' }, { subido_por: 'nahuel@grupopoliplast.com.ar' }], [{ user_id: 'u1', nombre: 'Nahuel' }]);
  assert.deepEqual(recibos, [{ nombre: 'Nahuel', cargados: 2, confirmados: 1 }]);
});

test('tabla de tambores y máquinas: contado por depósito, Contabilium, costo, precio y mínimo', () => {
  const grupos = {
    tambores: [{ sku: 'pol-220', nombre: 'Poliol', presentacion: '220 kg', depositos: [{ deposito: 'Villa Domínico', cantidad: 440, unidad: 'kg' }, { deposito: 'Mar del Plata', cantidad: 220, unidad: 'kg' }], total: 660, minimo: 1000, bajo: true, contado: true }],
    maquinas: [{ sku: 'PM-1', nombre: 'Máquina', depositos: [], total: 0, minimo: null, bajo: false }],
  };
  const rows = tablaStock(grupos, { cb: new Map([['POL-220', { total: 700 }]]), prices: new Map([['POL-220', { cost: { usd: 3 }, minorista: { usd: 5 }, contabilium: { ars: 7000 } }]]) });
  assert.equal(rows[0].vd.cantidad, 440);
  assert.equal(rows[0].mdq.cantidad, 220);
  assert.equal(rows[0].contabilium, 700);
  assert.equal(rows[0].costoUsd, 3);
  assert.equal(rows[0].precioUsd, 5);
  assert.equal(rows[0].bajo, true);
  assert.equal(rows[1].grupo, 'Máquina');
  assert.equal(rows[1].vd, null);
});

test('reporte general: CSV con BOM, punto y coma, cajas y saldos', () => {
  const csv = reporteGeneral({ cajas: [{ empresa: 'POLIPLAST', nombre: 'Galicia; CC', tipo: 'banco', moneda: 'ARS', saldo: 1234.5, ultimo_movimiento: '2026-12-01' }], saldos: saldosResumen([], TODAY), today: TODAY });
  assert.ok(csv.startsWith('﻿'));
  assert.match(csv, /POLIPLAST;"Galicia; CC";banco;ARS;1234,5;2026-12-01/);
  assert.match(csv, /SALDOS DE CLIENTES/);
  assert.match(reporteGeneral({ cajas: [], today: TODAY }), /Todavía no hay cajas cargadas en Cobros/);
});

test('4/12: tarjeta de antigüedad muestra grande la moneda que tiene saldo', async () => {
  const { agingKpiValue } = await import('../src/gerencia-model.mjs');
  assert.deepEqual(agingKpiValue(0, 4280000), { main: ['ARS', 4280000], sub: null, has: true });
  assert.deepEqual(agingKpiValue(1200, 0), { main: ['USD', 1200], sub: null, has: true });
  assert.deepEqual(agingKpiValue(1200, 5000), { main: ['USD', 1200], sub: ['ARS', 5000], has: true });
  assert.equal(agingKpiValue(0, 0).has, false);
});
