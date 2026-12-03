// 02/12 · Gerencia v3: canal por venta, vendedores configurables, objetivos, cobertura de datos, Recibos directo.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { render, waitFor, cleanup } from '@testing-library/react';
import {
  canalOf, compareCanal, goalFor, goalProgress, groupSellerRows, monthsIn, periodGaps, previousPeriod, salesBreakdown, sellerDirectory, sideStatus,
} from '../src/gerencia-model.mjs';
import { cleanGoals, cleanOverrides, gerenciaConfigAdmin } from '../lib/gerencia-config.mjs';
import { loadRecibosView, vistaCajas, vistaCheques, vistaResumen } from '../src/recibos-direct.mjs';
import { loadJsxModule } from './helpers/load-jsx.mjs';

test('canal de cada venta: Mercado Libre, Shopify (raw.Origen) o directa', () => {
  assert.equal(canalOf({ canal: 'ml' }), 'ml');
  assert.equal(canalOf({ origen: 'Shopify' }), 'shopify');
  assert.equal(canalOf({ origen: '' }), 'directo');
  assert.equal(canalOf({}, { canal: 'ml' }), 'ml');
  const comprobantes = [
    { company: 'POLIPLAST', id: 1, tipo: 'FCA', vendedor: '25011', origen: 'Shopify' },
    { company: 'POLIPLAST', id: 2, tipo: 'FCA', vendedor: '25011' },
    { company: 'POLIPLAST', id: 3, tipo: 'FCB', canal: 'ml' },
  ];
  const items = [
    { company: 'POLIPLAST', comprobante_id: 1, signo: 1, neto: 100, neto_usd: 1, canal: 'directo' },
    { company: 'POLIPLAST', comprobante_id: 2, signo: 1, neto: 300, neto_usd: 3, canal: 'directo' },
    { company: 'POLIPLAST', comprobante_id: 3, signo: 1, neto: 500, neto_usd: 5, canal: 'ml' },
  ];
  const b = salesBreakdown({ comprobantes, items });
  assert.equal(b.byCanal.shopify.usd, 1);
  assert.equal(b.byCanal.directo.usd, 3);
  assert.equal(b.byCanal.ml.usd, 5);
  assert.equal(b.canal.get('POLIPLAST|shopify').label, 'Poliplast · Shopify');
  assert.equal(b.sellers.get('25011').shopify.usd, 1);
  assert.equal(b.sellers.get('ml').ml.usd, 5, 'las facturas de ML no tienen vendedor');
  const rows = [{ id: '25011', name: 'Brenda', usd: 4, ars: 400, comprobantes: 2, clients: 2, units: 0, withoutLines: 0 }];
  const dir = sellerDirectory({ names: { 25011: 'Brenda' }, emails: { 25011: 'brenda@grupopoliplast.com.ar' }, users: [{ email: 'brenda@grupopoliplast.com.ar', full_name: 'Brenda R' }], roles: { 'brenda@grupopoliplast.com.ar': 'comercial' } });
  const grouped = groupSellerRows(rows, dir, b.sellers);
  assert.deepEqual(grouped.map((row) => row.name), ['Brenda', 'Mercado Libre (sin vendedor)']);
  assert.equal(grouped[0].canal.shopify.usd, 1);
  assert.equal(grouped[0].canal.directo.usd, 3);
});

test('vendedores: Nahuel no, Ezequiel sí aunque no tenga cuenta, y lo marcado manda', () => {
  const names = { 19719: 'Felipe', 27102: 'Nahuel', 34829: 'Ezequiel', 18003: 'Francisco', 25011: 'Brenda' };
  const emails = { 19719: 'felipe@grupopoliplast.com.ar', 25011: 'brenda@grupopoliplast.com.ar' };
  const users = [
    { email: 'felipe@grupopoliplast.com.ar', full_name: 'Felipe Cnokaert' },
    { email: 'nahuel@grupopoliplast.com.ar', full_name: '' },
    { email: 'brenda@grupopoliplast.com.ar', full_name: 'Brenda Rodriguez' },
  ];
  const roles = { 'felipe@grupopoliplast.com.ar': 'admin', 'nahuel@grupopoliplast.com.ar': 'administrativo', 'brenda@grupopoliplast.com.ar': 'comercial' };
  const dir = sellerDirectory({ names, emails, users, roles });
  assert.equal(dir.get('27102').isSeller, false, 'Nahuel no es vendedor');
  assert.equal(dir.get('34829').isSeller, true, 'Ezequiel sí');
  assert.equal(dir.get('34829').key, 'cb:34829');
  assert.equal(dir.get('34829').name, 'Ezequiel');
  assert.equal(dir.get('18003').isSeller, false, 'sin cuenta y sin marcar: Otros');
  assert.equal(dir.get('25011').isSeller, true);
  const marked = sellerDirectory({ names, emails, users, roles, overrides: { 19719: false, 18003: true } });
  assert.equal(marked.get('19719').isSeller, false);
  assert.equal(marked.get('18003').isSeller, true);
  const rows = [
    { id: '27102', name: 'Nahuel', usd: 9, ars: 0, comprobantes: 1, clients: 1 },
    { id: '34829', name: 'Ezequiel', usd: 7, ars: 0, comprobantes: 1, clients: 1 },
  ];
  assert.deepEqual(groupSellerRows(rows, dir).map((row) => row.name), ['Ezequiel', 'Otros']);
});

test('objetivos: suma de los meses del período y % de avance', () => {
  const meses = { '2026-11': { 'cb:34829': 1000 }, '2026-12': { 'cb:34829': 2000 } };
  assert.deepEqual(monthsIn('2026-11-15', '2026-12-02'), ['2026-11', '2026-12']);
  assert.equal(goalFor(meses, 'cb:34829', '2026-12-01', '2026-12-02'), 2000);
  assert.equal(goalFor(meses, 'cb:34829', '2026-10-01', '2026-12-31'), 3000);
  assert.equal(goalFor(meses, 'nadie', '2026-12-01', '2026-12-31'), null);
  assert.equal(goalProgress(1500, 2000), 75);
  assert.equal(goalProgress(10, null), null);
  assert.deepEqual(cleanGoals({ 'Juan@grupopoliplast.com.ar': '12.500,50', 'cb:34829': 800, 'hack': 5, 'brenda@grupopoliplast.com.ar': 0 }), { 'juan@grupopoliplast.com.ar': 12500.5, 'cb:34829': 800 });
  assert.deepEqual(cleanOverrides({ 34829: true, x: true, 27102: 'no' }), { 34829: true });
});

test('cobertura: sin datos / no existía / parcial, y la comparación no muestra +7324 %', () => {
  const cov = { POLIPLAST: { comprobantes: '2017-01-03', renglones: '2026-06-17', ml: '2025-11-27' }, COMARG: { comprobantes: '2025-02-12', renglones: '2026-01-12', ml: '2025-12-03' } };
  assert.equal(sideStatus(cov, 'POLIPLAST', 'directo', { from: '2025-11-01', to: '2025-11-30' }).kind, 'sin-datos');
  assert.equal(sideStatus(cov, 'COMARG', 'directo', { from: '2024-11-01', to: '2024-11-30' }).kind, 'no-existia');
  assert.equal(sideStatus(cov, 'POLIPLAST', 'directo', { from: '2026-06-01', to: '2026-06-30' }).kind, 'parcial');
  assert.equal(sideStatus(cov, 'POLIPLAST', 'ml', { from: '2026-06-01', to: '2026-06-30' }), null);
  const a = new Map([['POLIPLAST|directo', { label: 'Poliplast · Directa', usd: 7324, company: 'POLIPLAST', canal: 'directo' }]]);
  const b = new Map();
  const [row] = compareCanal(a, b, cov, { from: '2026-11-01', to: '2026-11-30' }, { from: '2025-11-01', to: '2025-11-30' });
  assert.equal(row.pct, null);
  assert.equal(row.diff, null);
  assert.equal(row.statusB.text, 'sin datos de ese período');
  assert.deepEqual(periodGaps(cov, { from: '2025-11-01', to: '2025-11-30' }).map((gap) => gap.company).sort(), ['COMARG', 'POLIPLAST']);
});

test('Resumen: el período anterior comparable', () => {
  assert.deepEqual(previousPeriod({ type: 'mes', value: '2026-12' }, '2026-12-02'), { from: '2026-11-01', to: '2026-11-02', label: 'nov 2026', partial: true });
  assert.equal(previousPeriod({ type: 'mes', value: '2026-11' }, '2026-12-02').to, '2026-10-31');
  assert.equal(previousPeriod({ type: 'trimestre', value: '2026-T3' }, '2026-12-02').from, '2026-04-01');
  assert.deepEqual(previousPeriod({ type: 'rango', from: '2026-11-10', to: '2026-11-19' }, '2026-12-02'), { from: '2026-10-31', to: '2026-11-09', label: 'el período anterior' });
});

test('servidor: leer la configuración pide Gerencia; vendedores solo admin; objetivos admin o gerencia', async () => {
  const saved = [];
  const http = async (url, init = {}) => {
    const u = decodeURIComponent(String(url));
    if (init.method === 'POST') { saved.push(JSON.parse(init.body)[0]); return new Response('[]', { status: 201 }); }
    if (u.includes('app_user_roles')) return new Response(JSON.stringify([{ email: 'David@grupopoliplast.com.ar', role: 'gerencia' }]), { status: 200 });
    return new Response('[]', { status: 200 });
  };
  const env = { SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'k' };
  const as = (email, role) => ({ authenticate: async () => ({ id: '1', email }), isAdmin: (mail) => mail === 'felipe@grupopoliplast.com.ar', scope: async () => ({ admin: false, role, denied: new Set(), granted: new Set(), known: true }) });
  const denied = await gerenciaConfigAdmin({ body: { op: 'read' } }, env, http, as('brenda@grupopoliplast.com.ar', 'comercial'));
  assert.equal(denied.status, 403);
  const read = await gerenciaConfigAdmin({ body: { op: 'read' } }, env, http, as('david@grupopoliplast.com.ar', 'gerencia'));
  assert.equal(read.status, 200);
  assert.equal(read.body.roles['david@grupopoliplast.com.ar'], 'gerencia');
  assert.equal(read.body.canGoals, true);
  assert.equal(read.body.canSellers, false);
  assert.equal((await gerenciaConfigAdmin({ body: { op: 'save-sellers', overrides: { 1: true } } }, env, http, as('david@grupopoliplast.com.ar', 'gerencia'))).status, 403);
  const goals = await gerenciaConfigAdmin({ body: { op: 'save-goals', month: '2026-12', goals: { 'cb:34829': 5000 } } }, env, http, as('david@grupopoliplast.com.ar', 'gerencia'));
  assert.equal(goals.status, 200);
  assert.equal(saved.at(-1).key, 'objetivos-vendedores');
  assert.deepEqual(saved.at(-1).detail.meses['2026-12'], { 'cb:34829': 5000 });
  const sellers = await gerenciaConfigAdmin({ body: { op: 'save-sellers', overrides: { 27102: false } } }, env, http, as('felipe@grupopoliplast.com.ar', 'admin'));
  assert.equal(sellers.status, 200);
  assert.equal(saved.at(-1).key, 'vendedores-app');
  assert.equal((await gerenciaConfigAdmin({ body: { op: 'save-goals', month: '2026-13', goals: {} } }, env, http, as('felipe@grupopoliplast.com.ar', 'admin'))).status, 400);
});

test('Recibos directo: mismas formas que la API v1 de PoliRecibos', async () => {
  const unidades = [{ id: 'u1', codigo: 'POLIPLAST', nombre: 'Poliplast', tipo: 'emisora' }, { id: 'u2', codigo: 'SERCOB', nombre: 'Sercob', tipo: 'tercero' }];
  const resumen = vistaResumen([
    { unidad_id: 'u1', rubro: 'cobro', clave: 'transferencia', moneda: 'ARS', cantidad: 2, total: 100, total_ars: 100 },
    { unidad_id: 'u1', rubro: 'pendiente', clave: 'sin_confirmar', moneda: 'ARS', cantidad: 1, total: 50, total_ars: 50 },
    { unidad_id: 'u2', rubro: 'cobro', clave: 'efectivo', moneda: 'USD', cantidad: 1, total: 10, total_ars: 15000 },
  ], unidades, { desde: '2026-12-01', hasta: '2026-12-02' });
  const poli = resumen.empresas.find((row) => row.empresa === 'POLIPLAST');
  assert.deepEqual(poli.cobrado, { ars: 100, usd: 0, cantidad: 2 });
  assert.deepEqual(poli.pendientes, { cantidad: 1, ars: 50 });
  assert.equal(resumen.empresas.find((row) => row.empresa === 'SERCOB').tercero, true);
  const cheques = vistaCheques([{ id: 'c', nro: '1', estado: 'en_cartera', fecha_pago: '2026-12-01', importe: '10', pago: { cliente: { razon_social: 'ACME' }, unidad: [{ codigo: 'POLIPLAST' }] } }], '2026-12-02');
  assert.equal(cheques.cheques[0].alerta, 'vencido');
  assert.equal(cheques.cheques[0].cliente, 'ACME');
  assert.equal(cheques.cheques[0].empresa, 'POLIPLAST');
  const cajas = vistaCajas([{ id: 'k', nombre: 'Caja', tipo: 'efectivo', moneda: 'ARS', unidad_id: 'u1', saldo_inicial: 5 }], [{ caja_id: 'k', saldo: '12.345', movimientos: 3, ultimo_movimiento: '2026-12-01' }], unidades);
  assert.deepEqual(cajas.cajas[0], { id: 'k', nombre: 'Caja', tipo: 'efectivo', moneda: 'ARS', empresa: 'POLIPLAST', saldo: 12.35, movimientos: 3, ultimo_movimiento: '2026-12-01' });
  // Sin permiso (recibos_puede() = false) avisa con su código; sin base, también.
  const noPerm = { schema: () => ({}), rpc: async () => ({ data: false, error: null }) };
  await assert.rejects(loadRecibosView(noPerm, 'cajas', {}, '2026-12-02'), (error) => error.code === 'sin_permiso');
  await assert.rejects(loadRecibosView(null, 'cajas', {}, '2026-12-02'), (error) => error.code === 'sin_base');
  // «pendiente» no es un estado de la base: se pide como recibido / extraído / sugerido.
  const calls = [];
  const chain = { select() { return chain; }, neq() { return chain; }, order() { return chain; }, range() { return chain; }, in(column, values) { calls.push([column, values]); return chain; }, eq(column, value) { calls.push([column, value]); return chain; }, then(resolve) { return resolve({ data: [], error: null, count: 0 }); } };
  const ok = { rpc: async () => ({ data: true, error: null }), schema: () => ({ from: () => chain }) };
  const pagos = await loadRecibosView(ok, 'pagos', { estado: 'pendiente', page: 1 }, '2026-12-02');
  assert.deepEqual(calls[0], ['estado', ['recibido', 'extraido', 'sugerido']]);
  assert.equal(pagos.total, 0);
});

test('Comparación (pantalla): la empresa sin datos de ese período dice «sin datos», no USD 0', async () => {
  const { GerenciaComparacion } = await loadJsxModule('src/Gerencia.jsx');
  const { forget } = await import('../src/read-pages.mjs');
  forget('gerencia:');
  const first = { contabilium_comprobantes: '2017-01-03', contabilium_items: '2026-06-17', contabilium_comprobantes_ml: '2025-11-27' };
  const tables = {
    contabilium_comprobantes: [{ company: 'POLIPLAST', id: 1, tipo: 'FCA', numero: '0006-00000001', fecha: '2026-12-01', cliente_id: 10, total: 121, vendedor: '7' }],
    contabilium_items: [{ company: 'POLIPLAST', comprobante_id: 1, codigo: 'BL-10', nombre: 'Balde', signo: 1, cantidad: 1, neto: 100, neto_usd: 10, moneda: 'ARS', canal: 'directo' }],
  };
  const supabase = {
    // 03/12: gerencia_* son de la migración 20261203 (sin aplicar): acá «no existen» y se prueba el respaldo.
    rpc: async (name) => (/^gerencia_/.test(name) ? { data: null, error: { code: 'PGRST202', message: `Could not find the function public.${name}` } } : { data: [], error: null }),
    from(table) {
      let eqCompany = '';
      let limited = false;
      const chain = {
        select() { return chain; }, order() { return chain; }, gte() { return chain; }, lte() { return chain; }, range() { return chain; }, not() { return chain; }, neq() { return chain; }, or() { return chain; }, is() { return chain; }, lt() { return chain; }, like() { return chain; }, in() { return chain; },
        eq(column, value) { if (column === 'company') eqCompany = value; return chain; },
        limit() { limited = true; return chain; },
        maybeSingle() { return Promise.resolve({ data: table === 'crm_system_status' ? { detail: { names: { 7: 'Brenda' }, emails: { 7: 'brenda@grupopoliplast.com.ar' } } } : null, error: null }); },
        then(resolve) {
          if (limited && eqCompany) return resolve({ data: eqCompany === 'POLIPLAST' && first[table] ? [{ fecha: first[table] }] : [], error: null });
          return resolve({ data: tables[table] || [], error: null });
        },
      };
      return chain;
    },
  };
  try {
    render(React.createElement(GerenciaComparacion, { supabase, today: '2026-12-02' }));
    // B = mes anterior: hay datos. Cambio B a un año sin renglones.
    await waitFor(() => assert.ok(document.querySelector('.gerencia-compare')));
    const text = document.querySelector('.gerencia-comparacion').textContent;
    assert.match(text, /Canal/);
    assert.match(text, /Hay datos en dólares desde: Poliplast: dólares desde 17\/06\/26/);
  } finally { cleanup(); }
});
