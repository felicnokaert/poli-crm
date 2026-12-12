// 03/12 · Gerencia v4: velocidad (filas agrupadas de la base), vendedores (Francisco a «Otros»), «No es producto»,
// histórico de renglones y los chips de Reclamos.
import "./setup-dom.mjs"; // arma el DOM (jsdom) también si se corre este archivo solo: node --test <archivo>
import { test } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { render, cleanup, fireEvent } from '@testing-library/react';
import { loadJsxModule } from './helpers/load-jsx.mjs';
import { DEFAULT_SELLER_OVERRIDES, ML_SELLER, groupSellerRows, monthSeries, salesBreakdown, salesRowsFromBreakdown, sellerDirectory, sellersFromSalesRows, summarizeSalesRows } from '../src/gerencia-model.mjs';
import { NON_PRODUCT_CODES, isNonProduct, isNotSale, nonProductKind, nonProductList } from '../src/non-product.mjs';
import { contabiliumHistoryCron, historyProgress, nextHistoryCompany } from '../lib/contabilium-items.mjs';

const comp = (over) => ({ company: 'POLIPLAST', tipo: 'FCA', numero: '0006-00000010', fecha: '2026-11-10', total: 1210, vendedor: '25011', cliente_id: 'c1', ...over });
const line = (over) => ({ company: 'POLIPLAST', fecha: '2026-11-10', codigo: 'BL-20', nombre: 'Balde', signo: 1, neto: 1000, neto_usd: 1, moneda: 'ARS', tc: 1, canal: 'directo', ...over });

test('Francisco (18003) no se cuenta como vendedor: va a «Otros» con la aclaración', () => {
  assert.equal(DEFAULT_SELLER_OVERRIDES[18003], false);
  const directory = sellerDirectory({ names: { 18003: 'Francisco', 25011: 'Brenda' }, emails: { 18003: 'francisco@grupopoliplast.com.ar', 25011: 'brenda@grupopoliplast.com.ar' }, users: [{ email: 'francisco@grupopoliplast.com.ar', full_name: 'Francisco' }, { email: 'brenda@grupopoliplast.com.ar', full_name: 'Brenda' }] });
  assert.equal(directory.get('18003').isSeller, false);
  const rows = [{ id: '18003', name: 'Francisco', usd: 100, ars: 0, comprobantes: 2 }, { id: '25011', name: 'Brenda', usd: 50, ars: 0, comprobantes: 1 }];
  const grouped = groupSellerRows(rows, directory);
  const otros = grouped.find((row) => row.id === 'otros');
  assert.equal(otros.usd, 100);
  assert.match(otros.parts[0].why, /a confirmar/);
  assert.ok(grouped.some((row) => row.name === 'Brenda' && row.usd === 50));
});

test('una factura de Mercado Libre hecha por Brenda cuenta como canal ML, no como venta de Brenda', () => {
  const sales = { comprobantes: [comp({ id: '1', origen: 'MercadoLibre' }), comp({ id: '2' })], items: [line({ comprobante_id: '1', neto_usd: 10 }), line({ comprobante_id: '2', neto_usd: 5 })] };
  const breakdown = salesBreakdown(sales);
  assert.equal(breakdown.sellers.get(ML_SELLER).ml.usd, 10);
  assert.equal(breakdown.sellers.get('25011').directo.usd, 5);
  assert.equal(breakdown.sellers.get('25011').ml.usd, 0);
});

test('las filas agrupadas de la base arman lo mismo que el cálculo en el navegador (Por vendedor y Resumen)', () => {
  const sales = {
    comprobantes: [comp({ id: '1' }), comp({ id: '2', numero: '0003-00000002', vendedor: '19719' }), comp({ id: '3', tipo: 'NCA', vendedor: '19719' }), comp({ id: '4', canal: 'ml', vendedor: '' }), comp({ id: '5', tipo: 'COT', vendedor: '' })],
    items: [line({ comprobante_id: '1', neto_usd: 10 }), line({ comprobante_id: '1', codigo: 'AJUSTE', nombre: 'AJUSTE', neto_usd: 999 }), line({ comprobante_id: '2', neto_usd: 7 }), line({ comprobante_id: '3', signo: -1, neto_usd: 2 }), line({ comprobante_id: '4', canal: 'ml', neto_usd: 4 })],
  };
  const breakdown = salesBreakdown(sales);
  const rows = salesRowsFromBreakdown(breakdown);
  const fast = sellersFromSalesRows(rows, [{ vendedor: '19719', clientes: 1 }], { 19719: 'Felipe', 25011: 'Brenda' });
  for (const [id, canales] of breakdown.sellers) for (const c of ['directo', 'shopify', 'ml']) assert.equal(Math.round(fast.sellers.get(id)[c].usd * 100), Math.round(canales[c].usd * 100), `${id} ${c}`);
  assert.equal(fast.total.usd, Math.round(breakdown.total.usd * 100) / 100);
  assert.equal(fast.rows.find((row) => row.id === '19719').clients, 1);
  assert.ok(!fast.rows.some((row) => row.id === ML_SELLER), 'Mercado Libre no es un vendedor');
  const pv = [...fast.pv.get('19719').values()].map((entry) => entry.pv).sort();
  assert.deepEqual(pv, ['0003', '0006']);
  const summary = summarizeSalesRows(rows);
  assert.equal(Math.round(summary.usd * 100), Math.round(breakdown.total.usd * 100));
  assert.equal(summary.byCanal.ml.usd, 4);
});

test('serie de 12 meses: completa con 0 los meses sin ventas y el último es el actual', () => {
  const series = monthSeries([{ mes: '2026-12', canal: 'directo', usd: 5 }, { mes: '2026-01', canal: 'ml', usd: 3 }], '2026-12', 12);
  assert.equal(series.length, 12);
  assert.equal(series[0].mes, '2026-01');
  assert.equal(series[0].usd, 3);
  assert.equal(series[11].usd, 5);
  assert.equal(series.filter((point) => point.usd === 0).length, 10);
});

test('No es producto: ajustes e impuesto no son venta; envíos, fletes y mano de obra son servicio; lo marcado también', () => {
  assert.equal(nonProductKind({ codigo: 'AJUSTE' }), 'ajuste');
  assert.ok(isNotSale({ nombre: 'IMPUESTO INTERNO' }));
  assert.equal(nonProductKind({ codigo: 'X1', nombre: 'Costo de envío CABA' }), 'servicio');
  assert.equal(nonProductKind({ codigo: 'MO-PISO', nombre: 'algo' }), 'servicio');
  assert.equal(nonProductKind({ codigo: 'BL-20', nombre: 'Balde 20 L' }), '');
  assert.ok(isNonProduct({ codigo: 'zz-9' }, new Set(['ZZ-9'])));
  assert.ok(!isNotSale({ codigo: 'FLETE' }), 'un flete se cobró: suma en ventas');
});

test('lista central de «No es producto» (Stock → Clasificar): fijos y marcados, sin repetir', () => {
  const config = new Map([['FLETE-2', { tipo: 'no_producto' }], ['BL-20', { tipo: 'producto' }], ['FLETE', { tipo: 'no_producto' }]]);
  const list = nonProductList(config);
  assert.equal(list.filter((row) => row.origen === 'fijo').length, NON_PRODUCT_CODES.size);
  assert.deepEqual(list.filter((row) => row.origen === 'marcado').map((row) => row.sku), ['FLETE-2']);
  assert.ok(!list.some((row) => row.sku === 'BL-20'));
});

test('histórico de renglones: rota por empresa, mide el avance y respeta el interruptor', async () => {
  assert.equal(nextHistoryCompany({ empresas: {} }), 'POLIPLAST');
  const progress = historyProgress({ empresas: { POLIPLAST: { total: 100, hechos: 40 }, COMARG: { total: 100, hechos: 100 } } });
  assert.equal(progress.pct, 70);
  assert.equal(progress.measured, 2);
  const http = async (url, init = {}) => {
    if (String(url).includes('crm_system_status') && (!init.method || init.method === 'GET')) return new Response(JSON.stringify([{ detail: { enabled: false } }]), { status: 200 });
    throw new Error(`no debería pedir ${url}`);
  };
  const env = { CRON_SECRET: 's', SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'k' };
  const denied = await contabiliumHistoryCron({ headers: { authorization: 'Bearer otra' } }, env, http);
  assert.equal(denied.status, 401);
  const off = await contabiliumHistoryCron({ headers: { authorization: 'Bearer s' } }, env, http);
  assert.equal(off.body.skipped, 'apagado');
});

test('Reclamos (6/12, casos y por publicación unificados): los chips de «De quién fue», causa y publicación filtran los casos', async () => {
  const { default: Reclamos } = await loadJsxModule('src/logistica/Reclamos.jsx');
  const linea = (item_id, titulo, sku) => [{ qty: 1, item_id, titulo, sku }];
  const datos = [
    { claim_id: '1', fecha: '2026-11-10', cuenta: 'POLIPLAST SRL', categoria: 'preparacion', motivo_codigo: 'PDD', lineas: linea('MLA1', 'Balde', 'BL') },
    { claim_id: '2', fecha: '2026-11-11', cuenta: 'POLIPLAST SRL', categoria: 'envio', motivo_codigo: 'PNR', lineas: linea('MLA2', 'Espuma', 'PU') },
    { claim_id: '3', fecha: '2026-11-12', cuenta: 'FOAMFACTORY', categoria: 'preparacion', motivo_codigo: 'PDD', lineas: linea('MLA1', 'Balde', 'BL') },
  ];
  try {
    render(React.createElement(Reclamos, { datos }));
    const todos = [...document.querySelectorAll('.segmented button')].find((b) => b.textContent === 'Todos');
    fireEvent.click(todos);
    assert.equal(document.querySelectorAll('.rec-card').length, 3);
    const chips = [...document.querySelectorAll('button.rec-filtro[aria-pressed]')];
    assert.ok(chips.length >= 2, 'los chips son botones');
    fireEvent.click(chips[0]);
    assert.equal(chips[0].getAttribute('aria-pressed'), 'true');
    assert.ok(document.querySelectorAll('.rec-card').length <= 3);
    fireEvent.click(chips[0]);
    assert.equal(chips[0].getAttribute('aria-pressed'), 'false');
    // Publicación con más casos (Balde, 2): filtra y muestra el resumen.
    const masCasos = document.querySelector('.rec-mas-casos button');
    assert.ok(masCasos, 'aparecen las publicaciones con más casos');
    fireEvent.click(masCasos);
    assert.equal(document.querySelectorAll('.rec-card').length, 2);
    assert.ok(document.querySelector('.rec-filtro-activo'));
  } finally { cleanup(); }
  // La cuenta elegida arriba en Mercado Libre filtra por apodo.
  try {
    render(React.createElement(Reclamos, { datos, seller: '1669508845', cuentas: { 1669508845: 'FOAMFACTORY' } }));
    fireEvent.click([...document.querySelectorAll('.segmented button')].find((b) => b.textContent === 'Todos'));
    assert.equal(document.querySelectorAll('.rec-card').length, 1);
  } finally { cleanup(); }
});

test('Ventas → Por vendedor con la función de la base (04/12): no baja comprobantes ni renglones, Francisco va a «Otros» y Mercado Libre aparte', async () => {
  const { GerenciaVendedores } = await loadJsxModule('src/Gerencia.jsx');
  const { forget } = await import('../src/read-pages.mjs');
  const { resetGerenciaRpc } = await import('../src/gerencia-data.js').catch(() => ({}));
  forget('gerencia:'); resetGerenciaRpc?.();
  try { sessionStorage.clear(); } catch { /* */ }
  const asked = [];
  const supabase = {
    rpc: async (name) => {
      asked.push(`rpc:${name}`);
      if (name === 'gerencia_ventas') return { data: [
        { company: 'POLIPLAST', pv: '0010', vendedor: 'ml', canal: 'ml', comprobantes: 9, usd: 300, ars: 450000, sin_detalle: 0 },
      ], error: null };
      if (name === 'gerencia_ventas_clientes') return { data: [
        { company: 'POLIPLAST', vendedor: '25011', cliente_key: 'cuit:30111111111', cliente: 'A', unidad: 'Resinplast', familia: 'RESINPLAST', comprobantes: 2, usd: 100 },
        { company: 'POLIOCHO', vendedor: '25011', cliente_key: 'cuit:30222222222', cliente: 'B', unidad: '', familia: '', comprobantes: 1, usd: 20 },
        { company: 'POLIPLAST', vendedor: '18003', cliente_key: 'cuit:30333333333', cliente: 'C', unidad: '', familia: '', comprobantes: 3, usd: 500 },
      ], error: null };
      return { data: [{ email: 'brenda@grupopoliplast.com.ar', full_name: 'Brenda' }], error: null };
    },
    from(table) {
      const chain = { select: (cols) => { asked.push(`${table}:${cols}`); return chain; }, eq: () => chain, order: () => chain, gte: () => chain, lte: () => chain, range: () => chain, like: () => chain, limit: () => chain, in: () => chain,
        maybeSingle: () => Promise.resolve({ data: table === 'crm_system_status' ? { detail: { names: { 25011: 'Brenda', 18003: 'Francisco' }, emails: { 25011: 'brenda@grupopoliplast.com.ar' } } } : null, error: null }),
        then: (resolve) => resolve({ data: [], error: null }) };
      return chain;
    },
  };
  try {
    render(React.createElement(GerenciaVendedores, { supabase, today: '2026-11-20' }));
    const { waitFor } = await import('@testing-library/react');
    await waitFor(() => assert.ok(document.querySelector('.gerencia-table')));
    assert.ok(!asked.some((entry) => /^contabilium_(items|comprobantes)/.test(entry)), `no baja renglones ni comprobantes: ${asked.join(' · ')}`);
    const names = [...document.querySelectorAll('.gerencia-table tbody tr td:first-child strong')].map((node) => node.textContent);
    assert.deepEqual(names, ['Brenda', 'Otros']);
    const text = document.querySelector('.gerencia-table tbody').textContent;
    assert.match(text, /USD\s*120/);
    assert.match(document.querySelector('.gerencia-vendedores').textContent, /Mercado Libre aparte: USD\s*300/);
  } finally { cleanup(); }
});

test('Comparación desde la base: mismo canal, empresa y producto que el cálculo en el navegador', async () => {
  const { breakdownFromRows } = await import('../src/gerencia-model.mjs');
  const sales = {
    comprobantes: [comp({ id: '1' }), comp({ id: '2', company: 'POLIOCHO', origen: 'Shopify' }), comp({ id: '3', tipo: 'COT' })],
    items: [line({ comprobante_id: '1', neto_usd: 10, codigo: 'BL-20', nombre: 'Balde' }), line({ comprobante_id: '1', codigo: 'FLETE', nombre: 'Flete', neto_usd: 3 }), line({ company: 'POLIOCHO', comprobante_id: '2', neto_usd: 6, codigo: 'BL-20', nombre: 'Balde' })],
  };
  const js = salesBreakdown(sales);
  // Como las devuelve gerencia_ventas: lo que no tiene renglones viene en su propia fila (sin_detalle).
  const rows = [
    // 04/12: el flete ya no suma en Gerencia (misma regla que comisiones).
    { company: 'POLIPLAST', pv: '0006', vendedor: '25011', canal: 'directo', comprobantes: 1, usd: 10, ars: 1000, sin_detalle: 0 },
    { company: 'POLIOCHO', pv: '0006', vendedor: '25011', canal: 'shopify', comprobantes: 1, usd: 6, ars: 1000, sin_detalle: 0 },
    { company: 'POLIPLAST', pv: '0006', vendedor: '25011', canal: 'directo', comprobantes: 1, usd: 0, ars: 1210, sin_detalle: 1 },
  ];
  const products = [...js.product].map(([key, value]) => ({ codigo: key, nombre: 'Balde', usd: value.usd, ars: value.ars }));
  const db = breakdownFromRows(rows, products);
  assert.deepEqual([...db.canal.keys()].sort(), [...js.canal.keys()].sort());
  for (const [key, value] of js.canal) { assert.equal(Math.round(db.canal.get(key).usd * 100), Math.round(value.usd * 100), key); assert.equal(Math.round(db.canal.get(key).ars), Math.round(value.ars), `${key} pesos`); }
  assert.equal(db.product.get('BL-20').usd, 16, 'el flete no es producto');
  assert.equal(db.byCanal.shopify.usd, 6);
});
