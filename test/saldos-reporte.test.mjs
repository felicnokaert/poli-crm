// 04/12 · Reporte de saldos de Contabilium contra la app, y proveedores en dólares. Casos armados con la forma de los
// reportes reales del 04/12 (nombres inventados; MAS TIN y los bancos con su nombre porque son proveedores conocidos).
import test from 'node:test';
import assert from 'node:assert/strict';
import { clientBalances } from '../src/client-balances.mjs';
import { compareClientes, corteResumen, csvTable, esNotaDeAjuste, notasDeAjuste, pareceEnPesos, parseReportRows, proveedoresView, reportMeta, xlsxTable } from '../src/saldos-reporte.mjs';
import { DEFAULT_QUESTIONS, cleanAnswer, cleanQuestion, mergeQuestions, withAnswer } from '../src/admin-questions.mjs';
import { adminQuestionsAdmin } from '../lib/admin-questions.mjs';
import { pendingPath } from '../lib/contabilium-saldos.mjs';

const USD = '12756'; const ARS = '12661';
const row = (extra) => ({ company: 'POLIPLAST', synced_at: '2026-12-04T10:00:00Z', asociado: '0', ...extra });

test('el nombre del archivo dice tipo, empresa y fecha', () => {
  assert.deepEqual(reportMeta('_tmp_Saldos_Clientes_13619_20261204.xlsx'), { tipo: 'clientes', company: 'POLIPLAST', fecha: '2026-12-04' });
  assert.deepEqual(reportMeta('9df5124e-_tmp_Saldos_Proveedores_86486_20261204.xlsx'), { tipo: 'proveedores', company: 'COMARG', fecha: '2026-12-04' });
  assert.equal(reportMeta('Saldos_Clientes_15080_20261204.csv').company, 'FOAMFACTORY');
  assert.equal(reportMeta('Saldos_Proveedores_57900_20261204.xlsx').company, 'POLIOCHO');
  assert.deepEqual(reportMeta('cualquier.xlsx'), { tipo: '', company: '', fecha: '' });
});

test('lee el .xlsx de Contabilium (etiquetas con prefijo x:) y saca las filas', () => {
  const shared = '<x:sst><x:si><x:t>Razon Social</x:t></x:si><x:si><x:t>Tags</x:t></x:si><x:si><x:t>Tipo Documento</x:t></x:si><x:si><x:t>Nro Documento</x:t></x:si><x:si><x:t>Condicion IVA</x:t></x:si><x:si><x:t>Saldo</x:t></x:si><x:si><x:t>Moneda</x:t></x:si><x:si><x:t> PEREZ &amp; CIA</x:t></x:si><x:si><x:t>CUIT</x:t></x:si><x:si><x:t>30-11111111-8</x:t></x:si><x:si><x:t>RI</x:t></x:si><x:si><x:t>U$S</x:t></x:si></x:sst>';
  const sheet = '<x:worksheet><x:sheetData><x:row r="1"><x:c r="A1" t="s"><x:v>0</x:v></x:c><x:c r="B1" t="s"><x:v>1</x:v></x:c><x:c r="C1" t="s"><x:v>2</x:v></x:c><x:c r="D1" t="s"><x:v>3</x:v></x:c><x:c r="E1" t="s"><x:v>4</x:v></x:c><x:c r="F1" t="s"><x:v>5</x:v></x:c><x:c r="G1" t="s"><x:v>6</x:v></x:c></x:row>'
    + '<x:row r="2"><x:c r="A2" t="s"><x:v>7</x:v></x:c><x:c r="C2" t="s"><x:v>8</x:v></x:c><x:c r="D2" t="s"><x:v>9</x:v></x:c><x:c r="E2" t="s"><x:v>10</x:v></x:c><x:c r="F2" t="n"><x:v>-29.5</x:v></x:c><x:c r="G2" t="s"><x:v>11</x:v></x:c></x:row></x:sheetData></x:worksheet>';
  const table = xlsxTable(sheet, shared);
  assert.equal(table[1][1], '', 'la columna vacía (Tags) queda en su lugar');
  const { rows, error } = parseReportRows(table);
  assert.equal(error, '');
  assert.deepEqual(rows, [{ razonSocial: 'PEREZ & CIA', tags: '', tipoDoc: 'CUIT', nroDoc: '30111111118', condIva: 'RI', saldo: -29.5, moneda: 'USD' }]);
});

test('CSV con punto y coma e importes «1.234,56»', () => {
  const { rows } = parseReportRows(csvTable('Razon Social;Nro Documento;Saldo;Moneda\n"ACME; SA";30111111118;1.234,56;U$S\n'));
  assert.equal(rows[0].razonSocial, 'ACME; SA');
  assert.equal(rows[0].saldo, 1234.56);
  assert.match(parseReportRows([['a', 'b']]).error, /Razón Social/);
});

test('la app NO ignora los pesos: un cliente solo en pesos coincide con el reporte (al dólar de cada comprobante)', () => {
  const app = [row({ id: '1', cliente_id: '10', cliente: 'CLIENTE PESOS SRL', tipo: 'FCA', numero: '0008-1', fecha: '2026-11-19', total: 157300, saldo: 157300, moneda: ARS, tc: '1515' })];
  const report = [{ razonSocial: 'CLIENTE PESOS SRL', nroDoc: '30111111118', saldo: 103.83, moneda: 'USD' }];
  const { list, totals } = compareClientes({ report, appRows: app, company: 'POLIPLAST', fecha: '2026-12-04', cuits: new Map([['POLIPLAST|10', '30-11111111-8']]) });
  assert.equal(totals.coinciden, 1);
  assert.deepEqual(list[0].causas, ['coincide']);
});

test('causas: comprobantes del día, corte, nota de crédito de ajuste, cobro a cuenta y saldo a favor', () => {
  const app = [
    // Del día: el reporte (bajado el mismo día) no la trae.
    row({ id: '1', cliente_id: '1', cliente: 'DEL DIA', tipo: 'COT', numero: '0006-1', fecha: '2026-12-04', total: 612000, saldo: 612000, moneda: ARS, tc: '1640' }),
    // Corte: una deuda de 2025 que la app compensa y Contabilium todavía muestra.
    row({ id: '2', cliente_id: '2', cliente: 'VIEJO', tipo: 'FCA', numero: '0011-1', fecha: '2025-11-19', total: 54.68, saldo: 54.68, moneda: USD, tc: '1425' }),
    row({ id: '3', cliente_id: '2', cliente: 'VIEJO', tipo: 'FCA', numero: '0011-2', fecha: '2026-04-20', total: 514.21, saldo: 514.21, moneda: USD, tc: '1390' }),
    // Nota de crédito de ajuste en pesos con dólar viejo (Gaglio): Contabilium da 0.
    row({ id: '4', cliente_id: '4', cliente: 'AJUSTE', tipo: 'NCT', numero: '0006-164', fecha: '2026-01-01', total: -1629159.08, saldo: 1629159.08, moneda: ARS, tc: '139.94' }),
    // Cobro a cuenta: factura con todo su saldo; Contabilium da menos.
    row({ id: '5', cliente_id: '5', cliente: 'A CUENTA', tipo: 'COT', numero: '0013-1', fecha: '2026-10-26', total: 14558.38, saldo: 14558.38, moneda: USD, tc: '1560' }),
  ];
  const report = [
    { razonSocial: 'VIEJO', nroDoc: '', saldo: 568.89, moneda: 'USD' },
    { razonSocial: 'AJUSTE', nroDoc: '', saldo: -0.01, moneda: 'USD' },
    { razonSocial: 'A CUENTA', nroDoc: '', saldo: 13058.38, moneda: 'USD' },
    { razonSocial: 'ANTICIPO', nroDoc: '', saldo: -1333.33, moneda: 'USD' },
  ];
  const { list } = compareClientes({ report, appRows: app, company: 'POLIPLAST', fecha: '2026-12-04' });
  const by = (nombre) => list.find((item) => item.nombre === nombre);
  assert.deepEqual(by('DEL DIA').causas, ['del-dia']);
  assert.deepEqual(by('VIEJO').causas, ['corte']);
  assert.deepEqual(by('AJUSTE').causas, ['nota-ajuste']);
  assert.deepEqual(by('A CUENTA').causas, ['a-cuenta']);
  assert.equal(by('A CUENTA').resto, -1500);
  assert.deepEqual(by('ANTICIPO').causas, ['a-favor']);
});

test('nota de crédito de ajuste = en pesos, desde 2025, con dólar menor a 500', () => {
  assert.equal(esNotaDeAjuste({ kind: 'creditos', currency: 'ARS', tc: '139.94', fecha: '2026-01-01' }), true);
  assert.equal(esNotaDeAjuste({ kind: 'creditos', currency: 'ARS', tc: '1620', fecha: '2026-01-01' }), false);
  assert.equal(esNotaDeAjuste({ kind: 'creditos', currency: 'USD', tc: '139', fecha: '2026-01-01' }), false);
  const list = notasDeAjuste([
    row({ cliente: 'AJUSTE', tipo: 'NCT', numero: '0006-164', fecha: '2026-01-01', saldo: 1629159.08, moneda: ARS, tc: '139.94' }),
    row({ cliente: 'CENTAVOS', tipo: 'NCT', numero: '0009-4', fecha: '2025-07-01', saldo: 1.01, moneda: ARS, tc: '101' }),
  ]);
  assert.equal(list.length, 1, 'los centavos no se preguntan');
  assert.equal(list[0].usd, 11641.84);
});

test('corte: antes y después por empresa', () => {
  const rows = [
    row({ id: '2', cliente_id: '2', cliente: 'VIEJO', tipo: 'FCA', numero: '0011-1', fecha: '2025-11-19', total: 54.68, saldo: 54.68, moneda: USD, tc: '1425' }),
    row({ id: '3', cliente_id: '2', cliente: 'VIEJO', tipo: 'FCA', numero: '0011-2', fecha: '2026-04-20', total: 514.21, saldo: 514.21, moneda: USD, tc: '1390' }),
  ];
  const [poli] = corteResumen(rows, { today: '2026-12-04' });
  assert.equal(poli.clientesAjustados, 1);
  assert.equal(poli.sinCorteUsd, 568.89);
  assert.equal(poli.conCorteUsd, 514.21);
  assert.equal(poli.masViejo, '2025-11-19');
  assert.equal(clientBalances(rows, { corte: false }).clients[0].usdEq, 568.89, 'corte:false = la cuenta sin el corte');
});

test('proveedores: lo que «parece pesos» va al dólar del día y queda estimado', () => {
  assert.match(pareceEnPesos({ razonSocial: 'BANCO GALICIA', nroDoc: '30500001735', saldo: 440884.18, moneda: 'USD' }), /pesos/);
  assert.match(pareceEnPesos({ razonSocial: 'MAS TIN SOCIEDAD ANONIMA', nroDoc: '30549216109', saldo: 1000, moneda: 'USD' }), /MAS TIN/);
  assert.match(pareceEnPesos({ razonSocial: 'PROVEEDOR LOCAL SA', tipoDoc: 'CUIT', nroDoc: '30111111118', saldo: 947801.67, moneda: 'USD' }), /50\.000/);
  assert.equal(pareceEnPesos({ razonSocial: 'WOLF GROUP IBERICO SAU', tipoDoc: 'DNI', nroDoc: '55555555', saldo: 56036.8, moneda: 'USD' }), '', 'del exterior: queda en dólares');
  const view = proveedoresView([
    { razonSocial: 'MERCADOLIBRE S.R.L.', nroDoc: '30703088534', saldo: 1640000, moneda: 'USD' },
    { razonSocial: 'IMPORTADOR', nroDoc: '30111111118', tipoDoc: 'CUIT', saldo: 2000, moneda: 'USD' },
  ], { dolar: 1640 });
  assert.equal(view.list.find((item) => item.razonSocial === 'MERCADOLIBRE S.R.L.').usd, 1000);
  assert.equal(view.totals.estimados, 1);
  assert.equal(view.totals.debemos, 3000);
  assert.equal(proveedoresView([{ razonSocial: 'BANCO X', saldo: 100, moneda: 'USD' }]).list[0].usd, null, 'sin dólar no se inventa');
});

test('preguntas para administración: las de partida, responder y el orden', () => {
  assert.deepEqual(DEFAULT_QUESTIONS.map((question) => question.id), ['corte-2026', 'nct-ajuste', 'cobros-parciales']);
  assert.match(cleanAnswer({}, {}).error, /respuesta/);
  const { answer } = cleanAnswer({ texto: '  Sí, está bien  ', fecha: '2025-12-31' }, { email: 'JM@grupopoliplast.com.ar' }, new Date('2026-12-04T12:00:00Z'));
  assert.deepEqual(answer, { texto: 'Sí, está bien', fecha: '2025-12-31', by: 'jm@grupopoliplast.com.ar', at: '2026-12-04T12:00:00.000Z' });
  const merged = mergeQuestions(withAnswer({}, 'corte-2026', answer));
  assert.equal(merged.at(-1).id, 'corte-2026', 'las respondidas van al final');
  assert.equal(merged.at(-1).respuesta.texto, 'Sí, está bien');
  assert.match(cleanQuestion({ titulo: 'x', pregunta: '' }).error, /título/);
});

function fakeStore(initial = null) {
  const state = { detail: initial };
  return { state, select: async () => (state.detail ? [{ detail: state.detail }] : []), upsert: async (_table, rows) => { state.detail = rows[0].detail; } };
}

test('servidor: administración responde; solo administradores agregan preguntas; el resto no entra', async () => {
  const store = fakeStore();
  const env = { SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'k' };
  const http = async (url, options = {}) => {
    if (options.method === 'POST' || options.method === 'PATCH') { const body = JSON.parse(options.body); store.state.detail = (Array.isArray(body) ? body[0] : body).detail; return new Response('[]', { status: 201 }); }
    return new Response(JSON.stringify(store.state.detail ? [{ detail: store.state.detail }] : []), { status: 200 });
  };
  const call = (email, body, scopeModules = []) => adminQuestionsAdmin({ body }, env, http, {
    authenticate: async () => ({ id: 'u', email }),
    isAdmin: (mail) => mail === 'felipe@grupopoliplast.com.ar',
    scope: async () => ({ admin: false, known: true, role: scopeModules.includes('facturacion') ? 'administrativo' : 'comercial', denied: new Set(), granted: new Set(scopeModules) }),
  });
  assert.equal((await call('vendedor@grupopoliplast.com.ar', { op: 'list' })).status, 403);
  const jm = await call('jm@grupopoliplast.com.ar', { op: 'answer', id: 'nct-ajuste', texto: 'Están aplicadas a facturas de 2021.' }, ['facturacion']);
  assert.equal(jm.status, 200);
  assert.equal(jm.body.questions.find((question) => question.id === 'nct-ajuste').respuesta.by, 'jm@grupopoliplast.com.ar');
  assert.equal((await call('jm@grupopoliplast.com.ar', { op: 'ask', titulo: 'Nueva', pregunta: '¿Algo más?' }, ['facturacion'])).status, 403);
  const felipe = await call('felipe@grupopoliplast.com.ar', { op: 'list' });
  assert.equal(felipe.status, 200);
  assert.equal(felipe.body.admin, true);
  assert.equal(felipe.body.questions.find((question) => question.id === 'nct-ajuste').respuesta.texto, 'Están aplicadas a facturas de 2021.', 'Felipe ve la respuesta');
});

test('releer solo los comprobantes de un cliente', () => {
  const path = pendingPath(60, 'POLIPLAST', ['56326834', 'x', '']);
  assert.match(path, /company=eq\.POLIPLAST/);
  assert.match(path, /cliente_id=in\.\(56326834\)/);
  assert.doesNotMatch(pendingPath(40), /cliente_id/);
});
