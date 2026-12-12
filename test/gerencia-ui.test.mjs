// 02/12 · Gerencia (pantalla): pestañas y partes; cada parte se dibuja recién al abrirla.
import "./setup-dom.mjs"; // arma el DOM (jsdom) también si se corre este archivo solo: node --test <archivo>
import { test } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { render, waitFor, cleanup, fireEvent, screen } from '@testing-library/react';
import { loadJsxModule } from './helpers/load-jsx.mjs';
import { gerenciaTabsFor } from '../src/gerencia-tabs.mjs';

const { Gerencia, GerenciaVendedores, GerenciaResumen } = await loadJsxModule('src/Gerencia.jsx');
const { forget } = await import('../src/read-pages.mjs');

test('Gerencia: solo dibuja la parte abierta y cambia de pestaña y de parte', async () => {
  try { sessionStorage.clear(); } catch { /* sin almacenamiento */ }
  const drawn = [];
  const renderers = Object.fromEntries(['resumen', 'vendedores', 'comparacion', 'ranking', 'saldos', 'tesoreria', 'terceros', 'tambores', 'canales', 'ganancia-ml', 'equipo', 'reclamos']
    .map((id) => [id, () => { drawn.push(id); return React.createElement('p', { 'data-part': id }, `parte ${id}`); }]));
  try {
    render(React.createElement(Gerencia, { tabs: gerenciaTabsFor({ role: 'gerencia' }), renderers }));
    assert.ok(document.querySelector('[data-part="resumen"]'));
    assert.deepEqual([...new Set(drawn)], ['resumen']);
    fireEvent.click(screen.getByRole('tab', { name: 'Ventas' }));
    assert.ok(document.querySelector('[data-part="vendedores"]'));
    fireEvent.click(screen.getByRole('tab', { name: 'Ranking de productos' }));
    assert.ok(document.querySelector('[data-part="ranking"]'));
    assert.ok(!drawn.includes('saldos') && !drawn.includes('reclamos'), 'lo que no se abrió no se dibuja');
    assert.equal(sessionStorage.getItem('poliplast-gerencia-tab'), 'ventas/ranking');
  } finally { cleanup(); }
});

test('Gerencia: sin Comparación, Reclamos ni Comisiones; sin pestañas muestra el aviso', () => {
  try {
    sessionStorage.clear();
    render(React.createElement(Gerencia, { tabs: gerenciaTabsFor({ role: 'gerencia' }), renderers: {} }));
    const tabs = [...document.querySelectorAll('.gerencia-tabs [role="tab"]')].map((node) => node.textContent);
    assert.ok(!tabs.includes('Reclamos') && !tabs.includes('Comisiones') && !tabs.includes('Ganancia'), tabs.join(','));
    fireEvent.click(screen.getByRole('tab', { name: 'Ventas' }));
    assert.ok(!screen.queryByRole('tab', { name: 'Comparación' }));
    cleanup();
    render(React.createElement(Gerencia, { tabs: [], renderers: {} }));
    assert.match(document.body.textContent, /Pedíselas a Felipe/);
  } finally { cleanup(); }
});

function fakeSupabase(tables, rpcRows = []) {
  return {
    // 03/12: las funciones gerencia_* son de la migración 20261203 (sin aplicar): acá «no existen» y se prueba el respaldo.
    rpc: async (name) => (/^gerencia_/.test(name) ? { data: null, error: { code: 'PGRST202', message: `Could not find the function public.${name}` } } : { data: rpcRows, error: null }),
    from(table) {
      const chain = {
        select() { return chain; }, order() { return chain; }, gte() { return chain; }, lte() { return chain; }, eq() { return chain; }, range() { return chain; }, not() { return chain; }, neq() { return chain; }, or() { return chain; }, is() { return chain; }, lt() { return chain; }, like() { return chain; }, in() { return chain; }, limit() { return chain; },
        maybeSingle() { return Promise.resolve({ data: table === 'crm_system_status' ? { detail: { names: { 7: 'Brenda', 9: 'Ezequiel' }, emails: { 7: 'brenda@grupopoliplast.com.ar' } } } : null, error: null }); },
        then(resolve) { return resolve({ data: tables[table] || [], error: null }); },
      };
      return chain;
    },
  };
}

test('Ventas por vendedor (04/12): dólares por razón social, sin canal ni pesos, y lo de Francisco repartido por la ficha del cliente', async () => {
  try {
    forget('gerencia:');
    const today = '2026-12-02';
    const supabase = fakeSupabase({
      contabilium_comprobantes: [
        { company: 'POLIPLAST', id: 1, tipo: 'FCA', numero: '0006-00000001', fecha: today, cliente_id: 10, total: 121, vendedor: '7' },
        { company: 'POLIOCHO', id: 2, tipo: 'FCA', numero: '0003-00000002', fecha: today, cliente_id: 20, total: 242, vendedor: '18003' },
        { company: 'POLIPLAST', id: 3, tipo: 'FCA', numero: '0006-00000003', fecha: today, cliente_id: 12, total: 121, vendedor: '9' },
      ],
      contabilium_items: [
        { company: 'POLIPLAST', comprobante_id: 1, signo: 1, cantidad: 1, neto: 100, neto_usd: 100, moneda: 'ARS', canal: 'directo', nombre: 'Balde' },
        { company: 'POLIPLAST', comprobante_id: 1, signo: 1, cantidad: 1, neto: 10, neto_usd: 10, moneda: 'ARS', canal: 'directo', nombre: 'Costo de envío' },
        { company: 'POLIOCHO', comprobante_id: 2, signo: 1, cantidad: 2, neto: 200, neto_usd: 200, moneda: 'ARS', canal: 'directo', nombre: 'Sistema' },
        { company: 'POLIPLAST', comprobante_id: 3, signo: 1, cantidad: 1, neto: 50, neto_usd: 50, moneda: 'ARS', canal: 'ml', nombre: 'Algo' },
      ],
      cliente_vendedores: [{ cliente_key: 'ficha:POLIOCHO:20', vendedor: '7', pct: 100 }],
    });
    render(React.createElement(GerenciaVendedores, { supabase, today }));
    await waitFor(() => assert.ok(document.querySelector('.gerencia-table')));
    const table = document.querySelector('.gerencia-table');
    const names = [...table.querySelectorAll('tbody tr td:first-child strong')].map((node) => node.textContent);
    assert.deepEqual(names, ['Brenda'], 'lo de Francisco pasó a Brenda; el envío y Mercado Libre no suman');
    const heads = [...table.querySelectorAll('thead th')].map((node) => node.textContent);
    assert.ok(heads.includes('Poliocho') && heads.includes('Poliplast'), heads.join(','));
    assert.ok(heads.includes('Cumplimiento del objetivo'));
    assert.ok(!heads.includes('Canal') && !heads.includes('Pesos'), 'sin canal ni pesos');
    assert.match(table.textContent, /USD 300/);
    assert.match(table.textContent, /incluye USD 200,00 de clientes suyos facturados por otro|incluye USD 200/);
    assert.ok(!/Quién es vendedor/.test(document.body.textContent));
  } finally { cleanup(); }
});

test('Resumen v5 (6/12): números grandes, lo vencido y quién debe; sin stock mínimo ni notas de relleno', async () => {
  try {
    forget('gerencia:');
    const supabase = fakeSupabase({
      contabilium_comprobantes: [
        { company: 'POLIPLAST', id: 5, tipo: 'FCA', numero: '0006-00000005', fecha: '2026-09-01', cliente: 'ACME', cliente_id: 1, total: 1000, saldo: 1000, moneda: '12756' },
        { company: 'POLIPLAST', id: 6, tipo: 'FCA', numero: '0006-00000006', fecha: '2026-09-02', cliente: 'ACME', cliente_id: 1, total: 200000, saldo: 200000, moneda: '12661', tc: '1000' },
        { company: 'POLIPLAST', id: 7, tipo: 'FCA', numero: '0006-00000007', fecha: '2026-11-28', cliente: 'BETA', cliente_id: 2, total: 500, saldo: 500, moneda: '12756' },
      ],
      ml_reclamos: [{ claim_id: '1', fecha: '2026-12-01T10:00:00Z' }],
    });
    render(React.createElement(GerenciaResumen, { supabase, today: '2026-12-02', show: { tesoreria: false } }));
    await waitFor(() => assert.match(document.querySelector('.grs-debtors')?.textContent || '', /ACME/));
    const text = document.querySelector('.gerencia-resumen').textContent;
    assert.match(text, /Nos deben vencido/);
    assert.match(text, /USD 1\.200/, 'vencido = lo de más de 30 días (1.000 + 200.000 ÷ 1000)');
    assert.match(text, /de USD 1\.700(,00)? en total/, 'BETA debe pero no está vencido');
    assert.ok(!/BETA/.test(document.querySelector('.grs-debtors').textContent), 'BETA no está vencido');
    assert.ok(!/Reclamos|A favor|\$ 200\.000/.test(text), 'sin reclamos, sin «a favor» y sin pesos');
    assert.ok(!/stock mínimo|Histórico de productos|Todo en dólares|cajas de Cobros/.test(text), '6/12: sin stock mínimo ni notas de relleno');
    assert.ok(document.querySelector('.grs-info summary'), '«USD sin IVA ⓘ» chico que explica al tocar');
    assert.ok(!/Qué atender hoy|Resumen de la semana|Caja en 13 semanas/.test(text));
  } finally { cleanup(); }
});

test('Resumen v5: la caja a 13 semanas avisa la semana en rojo; si el servidor dice que no, no aparece', async () => {
  try {
    forget('gerencia:');
    const supabase = fakeSupabase({});
    const ok = async () => ({ status: 200, json: async () => ({ today: '2026-12-02', saldoInicial: { ARS: -5000, USD: 100 } }) });
    render(React.createElement(GerenciaResumen, { supabase, today: '2026-12-02', show: { ventas: false, saldos: false }, cajaFetcher: ok }));
    await waitFor(() => assert.match(document.querySelector('.gerencia-resumen').textContent, /Semana 1 .* en rojo/));
    cleanup();
    const no = async () => ({ status: 403, json: async () => ({}) });
    render(React.createElement(GerenciaResumen, { supabase, today: '2026-12-02', show: { ventas: false, saldos: false }, cajaFetcher: no }));
    await waitFor(() => assert.ok(!document.querySelector('[aria-busy="true"]') || true));
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.ok(!/Caja en 13 semanas/.test(document.querySelector('.gerencia-resumen').textContent));
  } finally { cleanup(); }
});
