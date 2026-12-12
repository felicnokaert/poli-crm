// 05/12 · Gerencia → Administración → Tesorería (pantalla): disponible hoy, cajas por grupo con su moneda y «Para revisar hoy».
import "./setup-dom.mjs"; // arma el DOM (jsdom) también si se corre este archivo solo: node --test <archivo>
import { test } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { render, waitFor, cleanup, fireEvent } from '@testing-library/react';
import { loadJsxModule } from './helpers/load-jsx.mjs';

const { GerenciaTesoreria } = await loadJsxModule('src/GerenciaAdmin.jsx');

function fakeSupabase(recibos = {}, publicTables = {}) {
  const chainFor = (rows) => {
    const chain = {};
    for (const name of ['select', 'order', 'gte', 'lte', 'eq', 'neq', 'in', 'is', 'like', 'limit', 'range', 'not', 'or', 'lt']) chain[name] = () => chain;
    chain.then = (resolve) => resolve({ data: rows || [], error: null });
    return chain;
  };
  return {
    rpc: async () => ({ data: true, error: null }),
    from: (table) => chainFor(publicTables[table]),
    schema: () => ({ from: (table) => chainFor(recibos[table]), rpc: async () => ({ data: [], error: null }) }),
  };
}

const UNIDADES = [{ id: 'u1', codigo: 'POLIPLAST' }, { id: 'u2', codigo: 'MASTIN' }];

// 11/12: Tesorería en secciones; MAS TIN y SERCOB van en su pestaña.
const verTerceros = () => fireEvent.click([...document.querySelectorAll('.tes-secciones button')].find((b) => /MAS TIN y SERCOB/.test(b.textContent)));

test('Tesorería sin cajas: muestra las fijas por crear, bancos próximamente y nada de PoliRecibos', async () => {
  try {
    render(React.createElement(GerenciaTesoreria, { supabase: fakeSupabase({ unidades_negocio: UNIDADES }), today: '2026-12-05', onOpenCobros: () => {} }));
    await waitFor(() => assert.ok(document.querySelector('.tes-hoy')));
    const text = document.body.textContent;
    assert.match(text, /Disponible hoy/);
    assert.match(text, /Caja Resinplast MdP \(dólares\)/);
    assert.match(text, /todavía no está creada/);
    assert.match(text, /Bancos: próximamente en modo lectura \(extracto\)/);
    assert.ok(!/PoliRecibos/.test(text));
    verTerceros();
    const terceros = document.body.textContent;
    assert.match(terceros, /Cuenta promo/);
    assert.match(terceros, /MAS TIN/);
    assert.match(terceros, /SERCOB/);
    assert.match(terceros, /Cuentas de terceros/);
    await waitFor(() => assert.match(document.querySelector('.tes-revisar').textContent, /Falta crear 3 cajas/));
  } finally { cleanup(); }
});

test('Tesorería con cajas: cada saldo en su moneda, movimientos al tocar y «Ver» lleva a Cobros', async () => {
  const opened = [];
  const recibos = {
    unidades_negocio: UNIDADES,
    cajas: [
      { id: 'c1', nombre: 'Caja Resinplast MdP (dólares)', tipo: 'caja', moneda: 'USD', unidad_id: 'u1', saldo_inicial: 0, activa: true },
      { id: 'c2', nombre: 'MAS TIN', tipo: 'caja', moneda: 'ARS', unidad_id: 'u2', saldo_inicial: 0, activa: true },
    ],
    saldos_cajas: [{ caja_id: 'c1', saldo: 120, movimientos: 1, ultimo_movimiento: '2026-12-04' }, { caja_id: 'c2', saldo: 5000, movimientos: 0 }],
    movimientos_caja: [{ id: 'm1', caja_id: 'c1', fecha: '2026-12-04', importe: 120, concepto: 'cobro', contraparte: 'Cliente X' }],
    cheques: [{ id: 'q1', estado: 'en_cartera', fecha_pago: '2026-12-01', importe: 900, pago: null }],
  };
  try {
    render(React.createElement(GerenciaTesoreria, { supabase: fakeSupabase(recibos), today: '2026-12-05', onOpenCobros: (tab) => opened.push(tab) }));
    await waitFor(() => assert.ok(document.querySelector('.tes-table')));
    const hoy = document.querySelector('.tes-hoy').textContent;
    assert.match(hoy, /USD\s?120/, 'los dólares quedan en dólares');
    assert.ok(!/5\.000/.test(hoy), 'MAS TIN no entra en disponible');
    const mov = await waitFor(() => { const b = [...document.querySelectorAll('.tes-table .link-button')][0]; assert.ok(b); return b; });
    fireEvent.click(mov);
    assert.match(document.querySelector('.tes-movs').textContent, /Cliente X/);
    await waitFor(() => assert.match(document.querySelector('.tes-revisar').textContent, /ya venció/));
    fireEvent.click(document.querySelector('.tes-revisar .link-button'));
    assert.deepEqual(opened, ['cheques']);
  } finally { cleanup(); }
});

test('07/12 SERCOB es cuenta de tercero: cobrado − comisión − efectivo traído = nos debe', async () => {
  const recibos = {
    unidades_negocio: UNIDADES,
    pagos: [{ id: 'p1', estado: 'confirmado', fecha_operacion: '2026-12-01', importe: 1000000, moneda: 'ARS', sercob_estado: null, sercob_pagado: 400000 }],
    terceros_comisiones: [{ tercero: 'SERCOB', pct: 5, desde: '2026-01-01' }],
  };
  try {
    render(React.createElement(GerenciaTesoreria, { supabase: fakeSupabase(recibos), today: '2026-12-07' }));
    await waitFor(() => assert.ok(document.querySelector('.tes-secciones')));
    verTerceros();
    await waitFor(() => assert.match(document.querySelector('.tes-terceros').textContent, /SERCOB nos debe/));
    const cuenta = document.querySelector('.tes-tercero-cuenta').textContent;
    assert.match(cuenta, /Cobrado por SERCOB\$\s?1\.000\.000/);
    assert.match(cuenta, /5 % hoy/);
    assert.match(cuenta, /Neto que tiene que traer\$\s?950\.000/);
    assert.match(cuenta, /SERCOB nos debe\$\s?550\.000/);
    assert.ok(!/SERCOB/.test(document.querySelector('.tes-hoy').textContent.replace('Sin MAS TIN (incluye la cuenta promo) ni SERCOB', '')));
  } finally { cleanup(); }
});

test('05/12 Tesorería: MAS TIN (incluye promo) es una sola cuenta y la promo se ve adentro al tocar', async () => {
  const recibos = {
    unidades_negocio: [...UNIDADES, { id: 'u3', codigo: 'POLIOCHO' }],
    cajas: [
      { id: 'c1', nombre: 'Galicia', tipo: 'banco', moneda: 'ARS', unidad_id: 'u1', saldo_inicial: 0, activa: true },
      { id: 'c2', nombre: 'Cuenta promo', tipo: 'caja', moneda: 'ARS', unidad_id: 'u3', saldo_inicial: 0, activa: true },
    ],
    saldos_cajas: [{ caja_id: 'c1', saldo: 1000, movimientos: 0 }, { caja_id: 'c2', saldo: 4321, movimientos: 0 }],
  };
  try {
    render(React.createElement(GerenciaTesoreria, { supabase: fakeSupabase(recibos), today: '2026-12-05' }));
    await waitFor(() => assert.ok(document.querySelector('.tes-secciones')));
    await waitFor(() => assert.ok(document.querySelector('.tes-grupo')));
    assert.ok(![...document.querySelectorAll('.tes-grupo h3')].some((h) => /Cuenta promo/.test(h.textContent)), 'ya no hay un grupo «Cuenta promo» aparte');
    verTerceros();
    await waitFor(() => assert.ok(document.querySelector('.tes-terceros .tes-promo')));
    const terceros = document.querySelector('.tes-terceros').textContent;
    assert.match(terceros, /MAS TIN \(incluye promo\)/);
    assert.match(document.querySelector('.tes-promo summary').textContent, /cuenta promo.*4\.321/);
    assert.ok(!/4\.321/.test(document.querySelector('.tes-hoy').textContent), 'la promo no suma en lo disponible');
  } finally { cleanup(); }
});
