// 04/12 · Gerencia acotada (Felipe: «ponete en el lugar de un gerente»): dólares netos, objetivos que se suman,
// reparto por la ficha del cliente, saldos en dólares sin «a favor».
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  assignmentsMap, attributeRows, boardTotals, clientKeyOf, clientKeysOfAppClient, clientRowsFromSales, complianceLines, compNetUsd,
  dimValues, evenSplit, goalKey, isGerenciaExcluded, sellerBoard, sellerGoals,
} from '../src/gerencia-vendedores.mjs';
import { salesBreakdown, sellerDirectory } from '../src/gerencia-model.mjs';
import { clientBalances } from '../src/client-balances.mjs';
import { cleanGoals } from '../lib/gerencia-config.mjs';
import { loadJsxModule } from './helpers/load-jsx.mjs';

const { sellerOptions, sellerRowsToSave } = await loadJsxModule('src/ClientSellers.jsx');

test('USD neto: nunca suman impuesto interno, envíos, fletes ni intereses', () => {
  for (const nombre of ['IMPUESTO INTERNO', 'Costo de envío', 'FLETE SISTEMA', 'Intereses por mora', 'Recargo financiero', 'Percepción IIBB']) assert.equal(isGerenciaExcluded({ nombre }), true, nombre);
  assert.equal(isGerenciaExcluded({ codigo: '1001-ENVIO', nombre: 'ENVIOS' }), true);
  assert.equal(isGerenciaExcluded({ codigo: 'AJUSTE', nombre: 'AJUSTE' }), true);
  for (const nombre of ['Balde 20 L', 'Mano de obra aplicación', 'Sistema poliuretano 618']) assert.equal(isGerenciaExcluded({ nombre }), false, nombre);
});

test('USD neto: un comprobante en pesos sin renglones va con SU tipo de cambio y sin IVA; ND no suma; NC resta', () => {
  assert.equal(compNetUsd({ tipo: 'FCA', moneda: '12661', neto: 155000, total: 187550, tc: '1550' }), 100);
  assert.equal(compNetUsd({ tipo: 'FCA', moneda: '12756', neto: 80, total: 96.8 }), 80, 'en dólares: el neto tal cual');
  assert.equal(compNetUsd({ tipo: 'NCA', moneda: '12661', neto: 15500, tc: 1550 }), -10);
  assert.equal(compNetUsd({ tipo: 'NDA', moneda: '12661', neto: 5000000, tc: '1550' }), 0, 'intereses o diferencias');
  assert.equal(compNetUsd({ tipo: 'FCA', moneda: '12661', neto: 1000 }), null, 'en pesos sin tipo de cambio no se inventa');
});

test('salesBreakdown (Resumen): el flete no suma y el comprobante sin renglones suma en dólares a su tipo de cambio', () => {
  const out = salesBreakdown({
    comprobantes: [
      { company: 'POLIPLAST', id: '1', tipo: 'FCA', numero: '0006-1', total: 1210, vendedor: '7' },
      { company: 'POLIPLAST', id: '2', tipo: 'FCA', numero: '0006-2', neto: 31000, total: 37510, moneda: '12661', tc: '1550', vendedor: '7' },
    ],
    items: [
      { company: 'POLIPLAST', comprobante_id: '1', nombre: 'Balde', signo: 1, neto: 1000, neto_usd: 10 },
      { company: 'POLIPLAST', comprobante_id: '1', nombre: 'Flete', signo: 1, neto: 100, neto_usd: 1 },
    ],
  });
  assert.equal(Math.round(out.total.usd * 100) / 100, 30);
});

test('atribución: lo facturado por quien no es vendedor (Francisco 18003) o sin vendedor se reparte por el % de la ficha', () => {
  const rows = [
    { company: 'POLIOCHO', vendedor: '18003', cliente_key: 'cuit:30111111111', usd: 1000, comprobantes: 2 },
    { company: 'POLIOCHO', vendedor: 'sin-vendedor', cliente_key: 'cuit:30111111111', usd: 300, comprobantes: 1 },
    { company: 'POLIOCHO', vendedor: '18003', cliente_key: 'cuit:30999999999', usd: 50, comprobantes: 1 },
    { company: 'POLIPLAST', vendedor: '20594', cliente_key: 'cuit:30111111111', usd: 200, comprobantes: 1 },
  ];
  const assignments = assignmentsMap([{ cliente_key: 'cuit:30111111111', vendedor: '20594', pct: 60 }, { cliente_key: 'cuit:30111111111', vendedor: '19719', pct: 40 }]);
  const out = attributeRows(rows, { isSeller: (id) => ['20594', '19719'].includes(id), assignments });
  const sum = (id) => out.filter((row) => row.vendedor === id).reduce((acc, row) => acc + row.usd, 0);
  assert.equal(sum('20594'), 200 + 600 + 180, 'lo propio + 60 % de lo de Francisco y de lo sin vendedor');
  assert.equal(sum('19719'), 400 + 120);
  assert.equal(sum('18003'), 50, 'sin vendedor en la ficha queda como estaba');
  assert.ok(out.filter((row) => row.atribuido).every((row) => ['18003', 'sin-vendedor'].includes(row.desde)));
  assert.equal(attributeRows([{ vendedor: '20594', cliente_key: 'cuit:30111111111', usd: 5 }], { isSeller: () => true, assignments })[0].usd, 5, 'lo de un vendedor no se toca');
  assert.deepEqual(evenSplit(2), [50, 50]);
  assert.deepEqual(evenSplit(3), [33.34, 33.33, 33.33]);
});

test('tabla Por vendedor: por razón social, unidad y familia; «Otros» con sus partes', () => {
  const directory = sellerDirectory({ names: { 20594: 'Juan', 18003: 'Francisco' }, emails: { 20594: 'juan@grupopoliplast.com.ar' } });
  const board = sellerBoard([
    { company: 'POLIPLAST', vendedor: '20594', cliente_key: 'a', unidad: 'Resinplast', familia: 'RESINPLAST', usd: 100, comprobantes: 1 },
    { company: 'POLIOCHO', vendedor: '20594', cliente_key: 'b', unidad: '', familia: '', usd: 50, comprobantes: 1, atribuido: true },
    { company: 'POLIOCHO', vendedor: '18003', cliente_key: 'c', usd: 70, comprobantes: 1 },
  ], directory);
  assert.deepEqual(board.map((row) => row.name), ['Juan', 'Otros']);
  assert.deepEqual(board[0].byCompany, { POLIPLAST: 100, POLIOCHO: 50 });
  assert.equal(board[0].atribuido, 50);
  assert.equal(board[0].clients, 2);
  assert.equal(board[0].byUnidad['Sin clasificar'], 50);
  assert.equal(board[1].parts[0].name, 'Francisco');
  assert.deepEqual(boardTotals(board), { usd: 220, byCompany: { POLIPLAST: 100, POLIOCHO: 120 } });
  assert.deepEqual(dimValues('un', board), [['resinplast', 'Resinplast']]);
});

test('objetivos: se ACUMULAN al ver un trimestre o un año, y se miden por razón social, unidad o familia', () => {
  const juan = 'juan@grupopoliplast.com.ar';
  const meses = {
    '2026-10': { [juan]: 1000, [goalKey(juan, 'rs', 'POLIOCHO')]: 400 },
    '2026-11': { [juan]: 2000, [goalKey(juan, 'rs', 'POLIOCHO')]: 600, [goalKey(juan, 'fa', 'Resinplast')]: 300 },
    '2026-12': { [juan]: 3000 },
  };
  assert.equal(sellerGoals(meses, juan, '2026-11-01', '2026-11-30').total, 2000);
  const q = sellerGoals(meses, juan, '2026-10-01', '2026-12-04');
  assert.equal(q.total, 6000, 'trimestre = suma de los meses');
  assert.deepEqual(q.parts.find((part) => part.dim === 'rs'), { dim: 'rs', value: 'poliocho', goal: 1000 });
  const row = { usd: 4500, byCompany: { POLIOCHO: 800, POLIPLAST: 3700 }, byUnidad: {}, byFamilia: { RESINPLAST: 150 } };
  const lines = complianceLines(row, q);
  assert.deepEqual(lines.map((line) => [line.label, line.pct]), [['Total', 75], ['Poliocho', 80], ['Resinplast', 50]]);
  assert.equal(sellerGoals(meses, 'otro@grupopoliplast.com.ar', '2026-10-01', '2026-12-31').total, null);
  // El servidor acepta las claves nuevas (y sigue rechazando basura).
  assert.deepEqual(cleanGoals({ [goalKey(juan, 'rs', 'POLIOCHO')]: '12.500,50', 'x|rs:poliocho': 5, [`${juan}|zz:a`]: 5 }), { [`${juan}|rs:poliocho`]: 12500.5 });
});

test('clientes: clave por CUIT o por ficha, la misma que arma la base', () => {
  assert.equal(clientKeyOf({ company: 'POLIOCHO', clienteId: '55', cuit: '30-71576484-5' }), 'cuit:30715764845');
  assert.equal(clientKeyOf({ company: 'POLIOCHO', clienteId: '55' }), 'ficha:POLIOCHO:55');
  assert.deepEqual(clientKeysOfAppClient({ cuit: '' , contabilium: { fichas: ['POLIOCHO:55', 'POLIPLAST:9'] } }), ['ficha:POLIOCHO:55', 'ficha:POLIPLAST:9']);
  const rows = clientRowsFromSales({
    comprobantes: [{ company: 'POLIOCHO', id: '1', tipo: 'FCA', cliente_id: '55', cliente: 'ACME', vendedor: '18003' }, { company: 'POLIPLAST', id: '2', tipo: 'FCA', origen: 'MercadoLibre', vendedor: '7' }],
    items: [{ company: 'POLIOCHO', comprobante_id: '1', nombre: 'Sistema', signo: 1, neto_usd: 80 }, { company: 'POLIOCHO', comprobante_id: '1', nombre: 'Flete', signo: 1, neto_usd: 5 }, { company: 'POLIPLAST', comprobante_id: '2', nombre: 'X', signo: 1, neto_usd: 9 }],
  });
  assert.deepEqual(rows.map((row) => [row.cliente_key, row.vendedor, row.usd]), [['ficha:POLIOCHO:55', '18003', 80]], 'sin Mercado Libre ni flete');
});

test('ficha del cliente: vendedores sin Nahuel ni Francisco; % por defecto partes iguales y validados', () => {
  assert.deepEqual(sellerOptions({ 0: 'X', 27102: 'Nahuel', 18003: 'Francisco', 20594: 'Juan', 19719: 'Felipe' }).map(([, name]) => name), ['Felipe', 'Juan']);
  const rows = sellerRowsToSave(['cuit:30111111111'], [{ vendedor: '20594', pct: '' }, { vendedor: '19719', pct: '' }], { cliente: 'ACME', who: 'felipe@grupopoliplast.com.ar' });
  assert.deepEqual(rows.map((row) => [row.vendedor, row.pct]), [['20594', 50], ['19719', 50]]);
  const typed = sellerRowsToSave(['ficha:POLIOCHO:55', 'ficha:POLIPLAST:9'], [{ vendedor: '20594', pct: '70' }, { vendedor: '19719', pct: '30' }]);
  assert.equal(typed.length, 4, 'una fila por cada ficha del cliente');
  assert.deepEqual(typed.slice(0, 2).map((row) => row.pct), [70, 30]);
});

test('saldos en dólares: lo que nos deben, al dólar de cada comprobante, por antigüedad (sin «a favor»)', () => {
  const { totals, clients } = clientBalances([
    { company: 'POLIPLAST', id: '1', tipo: 'FCA', numero: '0006-1', fecha: '2026-11-25', cliente_id: 'a', cliente: 'A', total: 100, saldo: 100, moneda: '12756' },
    { company: 'POLIPLAST', id: '2', tipo: 'FCA', numero: '0006-2', fecha: '2026-09-01', cliente_id: 'a', cliente: 'A', total: 155000, saldo: 155000, moneda: '12661', tc: '1550' },
    { company: 'POLIPLAST', id: '3', tipo: 'NCA', numero: '0006-3', fecha: '2026-11-20', cliente_id: 'b', cliente: 'B', total: -50, saldo: 50, moneda: '12756' },
  ], { today: '2026-12-04' });
  assert.equal(totals.debenUsd.total, 200);
  assert.equal(totals.debenUsd.b30, 100);
  assert.equal(totals.debenUsd.mas, 100);
  assert.equal(clients.find((client) => client.cliente === 'A').debeUsd, 200);
  assert.equal(totals.empresas[0].usd, 200, 'el crédito suelto de B no resta en lo que nos deben');
});

test('migración: sin aplicar, RLS (lee la oficina; escriben administradores y Jefe de ventas) y sin borrar datos', () => {
  const sql = readFileSync(new URL('../supabase/migrations/20261204_gerencia_acotada.sql', import.meta.url), 'utf8');
  assert.match(sql, /alter table public\.cliente_vendedores enable row level security/);
  assert.match(sql, /is_poliplast_oficina/);
  assert.match(sql, /jefe_ventas/);
  assert.match(sql, /gerencia_ventas_clientes/);
  assert.doesNotMatch(sql, /drop table|truncate|delete from/i);
});
