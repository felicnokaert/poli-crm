// Compras 11/12: «Traer todo de Contabilium» por tandas, mantenerlo al día y «Cómo le pagamos» detectado.
import "./setup-dom.mjs"; // arma el DOM (jsdom) también si se corre este archivo solo: node --test <archivo>
import test from 'node:test';
import assert from 'node:assert/strict';
import { comprasDiario, missingText, traerPlan, traerTodo, TRAER_KEY, PROBE_KEY } from '../lib/contabilium-compras.mjs';
import { evidenceFromMirror, evidenceFromOrder, evidenceFromPayment, parseTermsText, payTermsFields, payTermsGuess, payTermsStatus, termsFromNotes } from '../src/supplier-pay-terms.mjs';
import { buildSupplierBook } from '../src/suppliers.mjs';
import React from 'react';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import { loadJsxModule } from './helpers/load-jsx.mjs';

// --- base y Contabilium falsos ---
function fakeDb(status = {}) {
  const tables = { crm_system_status: new Map(Object.entries(status).map(([key, detail]) => [key, { key, detail }])), contabilium_proveedores: new Map(), contabilium_compras: new Map() };
  return {
    tables,
    async select(path) {
      if (path.startsWith('crm_system_status')) { const key = path.match(/key=eq\.([^&]+)/)[1]; const row = tables.crm_system_status.get(key); return row ? [row] : []; }
      if (path.startsWith('contabilium_proveedores')) return path.includes('offset=0') ? [...tables.contabilium_proveedores.values()] : [];
      return [];
    },
    async upsert(table, rows) {
      for (const row of rows) {
        const key = table === 'crm_system_status' ? row.key : table === 'contabilium_proveedores' ? row.key : `${row.company}:${row.kind}:${row.id}`;
        tables[table].set(key, row);
      }
    },
  };
}
const ENV = Object.fromEntries(['POLIPLAST', 'POLIOCHO', 'FOAMFACTORY', 'COMARG'].flatMap((c) => [[`CONTABILIUM_${c}_CLIENT_ID`, 'x'], [`CONTABILIUM_${c}_CLIENT_SECRET`, 'y']]));
const json = (body, status = 200) => ({ ok: status < 400, status, json: async () => body, text: async () => JSON.stringify(body) });
function fakeHttp({ suppliersPerCompany = 3, ocRows = 0, calls = [] } = {}) {
  return async (url) => {
    calls.push(url);
    if (url.endsWith('/token')) return json({ access_token: 't' });
    if (url.includes('/api/proveedores/search')) {
      const page = Number(url.match(/page=(\d+)/)[1]);
      return json({ Items: page === 1 ? Array.from({ length: suppliersPerCompany }, (_, i) => ({ Id: i, RazonSocial: `Prov ${i}`, NroDoc: `3070000000${i}` })) : [] });
    }
    if (url.includes('/api/ordenesdecompra/')) {
      const page = Number(url.match(/page=(\d+)/)[1]);
      const left = Math.max(0, Math.min(50, ocRows - (page - 1) * 50));
      return json({ Items: Array.from({ length: left }, (_, i) => ({ Id: `${page}-${i}`, FechaEmision: '2026-12-01T00:00:00', RazonSocial: 'Prov 1' })) });
    }
    return json({ Message: 'No HTTP resource' }, 404);
  };
}

test('el plan trae proveedores siempre y órdenes/compras solo si la prueba encontró la ruta', () => {
  assert.equal(traerPlan({}).length, 4);
  assert.deepEqual(traerPlan({ oc: '/x' }).map((step) => step.kind).slice(0, 2), ['proveedores', 'oc']);
  assert.match(missingText(null), /Todavía no se probó/);
  assert.match(missingText({ at: '2026-12-11T10:00:00Z', routes: {}, results: [{ kind: 'oc' }, { kind: 'compra' }] }), /no da órdenes de compra ni compras por API/);
  assert.equal(missingText({ at: 'x', routes: { oc: '/a', compra: '/b' } }), '');
});

test('Traer todo: sin rutas de compras trae los proveedores de las 4 empresas y dice qué falta', async () => {
  const db = fakeDb({ [PROBE_KEY]: { at: '2026-12-11T10:00:00Z', routes: {}, results: [{ kind: 'oc', status: 404 }, { kind: 'compra', status: 404 }] } });
  const result = await traerTodo(ENV, fakeHttp(), { db });
  assert.equal(result.done, true);
  assert.equal(result.steps.length, 4);
  assert.ok(result.steps.every((step) => step.kind === 'proveedores' && step.done && step.rows === 3));
  assert.match(result.missing, /Se trajeron solo los proveedores/);
  // El mismo CUIT en las 4 empresas: una fila con las 4.
  const row = db.tables.contabilium_proveedores.get('30700000001');
  assert.deepEqual(row.companies.sort(), ['COMARG', 'FOAMFACTORY', 'POLIOCHO', 'POLIPLAST']);
});

test('Traer todo: si se corta por tiempo, la próxima tanda sigue donde quedó', async () => {
  const db = fakeDb({ [PROBE_KEY]: { at: '2026-12-11T10:00:00Z', routes: { oc: '/api/ordenesdecompra/search?filtro=&fechaDesde={desde}&fechaHasta={hasta}&page=1&pageSize=5' } } });
  let clock = 0;
  const now = () => clock;
  const http = fakeHttp({ ocRows: 120 });
  const timed = async (url) => { clock += 4000; return http(url); };
  const first = await traerTodo(ENV, timed, { db, now, budgetMs: 40000 });
  assert.equal(first.done, false);
  const progressed = first.steps.filter((step) => step.done).length;
  assert.ok(progressed >= 1);
  let last = first;
  for (let round = 0; round < 10 && !last.done; round += 1) last = await traerTodo(ENV, timed, { db, now, budgetMs: 40000 });
  assert.equal(last.done, true);
  const oc = last.steps.find((step) => step.id === 'POLIPLAST:oc');
  assert.equal(oc.rows, 120);
  assert.equal([...db.tables.contabilium_compras.keys()].filter((key) => key.startsWith('POLIPLAST:oc')).length, 120);
  const status = await traerTodo(ENV, async () => { throw new Error('no debería llamar'); }, { db, statusOnly: true });
  assert.equal(status.done, true);
});

test('mantenerlo al día: una empresa por vuelta y una vez por día', async () => {
  const db = fakeDb({ [PROBE_KEY]: { at: 'x', routes: {} } });
  const now = () => Date.parse('2026-12-11T05:00:00Z');
  const calls = [];
  const first = await comprasDiario(ENV, fakeHttp({ calls }), { db, now, deadline: now() + 40000 });
  assert.equal(first.company, 'POLIPLAST');
  assert.ok(first.done.some((text) => /proveedores/.test(text)));
  const second = await comprasDiario(ENV, fakeHttp(), { db, now, deadline: now() + 40000 });
  assert.equal(second.company, 'POLIOCHO');
  for (let i = 0; i < 2; i += 1) await comprasDiario(ENV, fakeHttp(), { db, now, deadline: now() + 40000 });
  assert.deepEqual(await comprasDiario(ENV, fakeHttp(), { db, now, deadline: now() + 40000 }), { skipped: 'al día' });
  assert.deepEqual(await comprasDiario(ENV, fakeHttp(), { db, now, deadline: now() + 5000 }), { skipped: 'sin tiempo' });
  assert.ok(db.tables.crm_system_status.get(TRAER_KEY).detail.daily.COMARG.day);
});

test('condiciones leídas en texto', () => {
  assert.deepEqual(parseTermsText('Condiciones de venta: ANTICIPADO'), { forma: 'anticipado', dias: 0 });
  assert.deepEqual(parseTermsText('Cheque a 30 días'), { forma: 'cheque', dias: 30 });
  assert.deepEqual(parseTermsText('E-cheq 45 dias'), { forma: 'echeq', dias: 45 });
  assert.deepEqual(parseTermsText('Transferencia contado'), { forma: 'transferencia', dias: 0 });
  assert.deepEqual(parseTermsText('Cta. Cte. 15 días'), { forma: 'cuenta_corriente', dias: 15 });
  assert.equal(parseTermsText('Gracias por su compra'), null);
  assert.equal(termsFromNotes('Leída con IA: FC A 1. Condiciones: cheque a 30 días. Total 100.'), 'cheque a 30 días');
});

test('pagos de la app: cheque diferido, pago después de recibir y anticipado', () => {
  const orders = new Map([['o1', { id: 'o1', ordered_at: '2026-11-01' }], ['o2', { id: 'o2', ordered_at: '2026-11-01' }]]);
  const received = new Map([['o1', '2026-11-10']]);
  assert.deepEqual(evidenceFromPayment({ fecha: '2026-11-15', forma: 'echeq_propio', cheque_fecha_cobro: '2026-12-15' }, { orders, received }), { source: 'pagos', forma: 'echeq', dias: 30, day: '2026-11-15' });
  assert.equal(evidenceFromPayment({ fecha: '2026-11-30', forma: 'transferencia', ordenes: ['o1'] }, { orders, received }).dias, 20);
  const early = evidenceFromPayment({ fecha: '2026-11-03', forma: 'transferencia', ordenes: ['o2'] }, { orders, received });
  assert.equal(early.forma, 'anticipado');
  assert.equal(early.dias, 0);
  assert.equal(evidenceFromPayment({ fecha: '2026-11-03', forma: 'transferencia', anulada: true }), null);
  assert.deepEqual(evidenceFromMirror({ fecha: '2026-11-01', condicion: 'Cuenta corriente', vence: '2026-12-01T00:00:00' }).dias, 30);
  assert.equal(evidenceFromOrder({ notes: 'Condiciones: ANTICIPADO', ordered_at: '2026-11-01' }).forma, 'anticipado');
});

test('la propuesta: forma más frecuente, plazo promedio y de dónde sale; nada se pisa', () => {
  const guess = payTermsGuess([
    { source: 'pagos', forma: 'transferencia', dias: 20, day: '2026-11-01' },
    { source: 'pagos', forma: 'transferencia', dias: 40, day: '2026-11-20' },
    { source: 'lectura', forma: 'cheque', dias: 30, day: '2026-10-01', text: 'cheque a 30 días' },
  ]);
  assert.equal(guess.forma, 'transferencia');
  assert.equal(guess.dias, 30);
  assert.equal(guess.text, 'Transferencia a 30 días');
  assert.deepEqual(guess.origin, ['2 pagos cargados en la app', '1 factura o presupuesto leído']);
  assert.deepEqual(payTermsFields(guess), { pago_forma: 'Transferencia', pago_dias: 30 });
  assert.equal(payTermsStatus({}, guess), 'proponer');
  assert.equal(payTermsStatus({ pago_forma: 'Transferencia', pago_dias: 30 }, guess), 'coincide');
  assert.equal(payTermsStatus({ pago_forma: 'Cheque', pago_dias: 60 }, guess), 'difiere');
  assert.equal(payTermsStatus({}, null), 'sin-dato');
  assert.equal(payTermsGuess([]), null);
});

test('la libreta arma «Cómo le pagamos» con pagos, órdenes leídas y Contabilium', () => {
  const orders = [
    { id: 'a', supplier: 'Plaquimet SRL', status: 'recibida', currency: 'USD', ordered_at: '2026-10-01', notes: 'Condiciones: transferencia a 30 días' },
    { id: 'b', supplier: 'Plaquimet SRL', status: 'recibida', currency: 'USD', ordered_at: '2026-11-01' },
  ];
  const events = [{ order_id: 'b', kind: 'recibida', at: '2026-11-05T12:00:00Z' }];
  const payments = [{ proveedor: 'Plaquimet', fecha: '2026-12-05', forma: 'transferencia', ordenes: ['b'] }];
  const mirror = [{ kind: 'compra', proveedor: 'PLAQUIMET S.R.L.', fecha: '2026-09-01', condicion: 'Transferencia 30 dias' }];
  const book = buildSupplierBook({ orders, items: [], events, payments, mirror, today: '2026-12-11' });
  const supplier = book.find((row) => row.key && /plaquimet/.test(row.key));
  assert.equal(supplier.payTerms.forma, 'transferencia');
  assert.equal(supplier.payTerms.samples, 3);
  assert.equal(supplier.payTerms.dias, 30);
  assert.equal(supplier.payTermsStatus, 'proponer');
});

test('el filtro de Proveedores dice qué muestra y «Cómo le pagamos» se confirma sin pisar', async () => {
  const { SHOW_OPTIONS, PayTermsBox } = await loadJsxModule('src/Suppliers.jsx');
  assert.deepEqual(SHOW_OPTIONS.map(([, label]) => label), ['Todos', 'Solo proveedores', 'Solo prospectos', 'Descartados']);
  const saved = [];
  const guess = payTermsGuess([{ source: 'pagos', forma: 'transferencia', dias: 30, day: '2026-11-01' }]);
  const data = { profilesReady: true, save: async (fields) => { saved.push(fields); } };
  const view = render(React.createElement(PayTermsBox, { supplier: { key: 'plaquimet', name: 'Plaquimet', payTerms: guess, payTermsStatus: 'proponer', profile: null }, data, onCorrect: () => {} }));
  assert.ok(view.container.textContent.includes('Transferencia a 30 días'));
  fireEvent.click(screen.getByText('Confirmar'));
  await waitFor(() => assert.equal(saved.length, 1));
  assert.deepEqual(saved[0], { supplier_key: 'plaquimet', name: 'Plaquimet', pago_forma: 'Transferencia', pago_dias: 30 });
  cleanup();
  const differs = render(React.createElement(PayTermsBox, { supplier: { key: 'p', name: 'P', payTerms: guess, payTermsStatus: 'difiere', profile: { pago_forma: 'Cheque', pago_dias: 60 } }, data, onCorrect: () => {} }));
  assert.ok(differs.container.textContent.includes('En la ficha dice «Cheque a 60 días»'));
  assert.ok(!differs.container.querySelector('button.primary').textContent.includes('Confirmar'));
  cleanup();
});
