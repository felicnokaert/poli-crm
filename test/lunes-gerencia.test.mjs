// 7/12 · Pedidos de Felipe sobre el tablero de Gerencia: árbol razón social → unidad (ventas y objetivos), rubro de los
// productos del ranking, filtros de «Nos deben», preparadores sin Diego y la escala de colores del cumplimiento.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { companyUnitTree, complianceLines, dimValues, goalKey, goalTone, goalTree, ruValue, sellerBoard, sellerGoals, soldFor } from '../src/gerencia-vendedores.mjs';
import { catalogIndex, classify, findInCatalog, learnRubroNames, looseSku, baseSku, NO_RUBRO, withContabiliumRubros } from '../src/product-ranking.mjs';
import { filterDebtors, unitShares, SIN_UNIDAD } from '../src/debt-filters.mjs';
import { preparadoresStats } from '../src/gerencia-model.mjs';
import { noEsPreparador, nombreOperario } from '../src/logistica/operarios.mjs';
import { cleanGoals } from '../lib/gerencia-config.mjs';

const directory = new Map([['1', { key: 'ana@x.com', name: 'Ana', isSeller: true }]]);
const rows = [
  { company: 'POLIOCHO', vendedor: '1', cliente_key: 'cuit:1', unidad: 'Grupo Poliplast', familia: 'POLIURETANOS', usd: 100 },
  { company: 'POLIOCHO', vendedor: '1', cliente_key: 'cuit:1', unidad: 'PURMAC', familia: 'PURMAC', usd: 40 },
  { company: 'POLIPLAST', vendedor: '1', cliente_key: 'cuit:2', unidad: 'Grupo Poliplast', familia: 'Baldes', usd: 60 },
  { company: 'POLIPLAST', vendedor: '1', cliente_key: 'cuit:2', unidad: '', familia: '', usd: 5 },
];

test('Por vendedor: árbol razón social → sus unidades (la misma unidad en dos razones queda en cada una)', () => {
  const [ana] = sellerBoard(rows, directory);
  assert.deepEqual(ana.byCompanyUnidad, { POLIOCHO: { 'Grupo Poliplast': 100, PURMAC: 40 }, POLIPLAST: { 'Grupo Poliplast': 60, 'Sin clasificar': 5 } });
  const tree = companyUnitTree(ana.byCompanyUnidad);
  assert.deepEqual(tree.map((b) => [b.label, b.usd, b.units.map((u) => u.label)]), [
    ['Poliocho', 140, ['Grupo Poliplast', 'PURMAC']],
    ['Poliplast', 65, ['Grupo Poliplast', 'Sin clasificar']],
  ]);
});

test('Objetivos: «Medir por» unidad dentro de cada razón social, se guarda y se mide aparte', () => {
  const board = sellerBoard(rows, directory);
  const tree = goalTree(board);
  assert.deepEqual(tree.map((b) => [b.label, b.units.map(([id]) => id)]), [['Poliocho', ['poliocho.grupo poliplast', 'poliocho.purmac']], ['Poliplast', ['poliplast.grupo poliplast']]]);
  assert.equal(dimValues('ru', board).length, 3);
  const key = goalKey('ana@x.com', 'ru', ruValue('POLIOCHO', 'PURMAC'));
  assert.equal(key, 'ana@x.com|ru:poliocho.purmac');
  assert.deepEqual(cleanGoals({ [key]: '50' }), { [key]: 50 }, 'el servidor acepta la clave nueva');
  const goals = sellerGoals({ '2026-12': { [key]: 50 } }, 'ana@x.com', '2026-12-01', '2026-12-31');
  assert.equal(soldFor(board[0], 'ru', 'poliocho.purmac'), 40);
  assert.equal(soldFor(board[0], 'ru', 'poliplast.purmac'), 0);
  const [line] = complianceLines(board[0], goals);
  assert.deepEqual([line.label, line.pct], ['Poliocho · Purmac', 80]);
});

test('Cumplimiento: una sola escala de color por % alcanzado', () => {
  assert.deepEqual([10, 49, 50, 79, 80, 99, 100, 140].map(goalTone), ['is-low', 'is-low', 'is-mid', 'is-mid', 'is-near', 'is-near', 'is-done', 'is-done']);
});

test('Ranking: el rubro se encuentra sin guiones, por el ID de Contabilium aprendido, por el prefijo y por el nombre', () => {
  const catalog = [
    { sku: 'ISO-PM-TAM', name: 'ISO PM tambor', family: 'POLIURETANOS', subfamily: 'Rígidos' },
    { sku: '770-IR', name: '770 IR', family: 'POLIURETANOS', subfamily: 'Rígidos' },
    { sku: 'FUSION-AP', name: 'Pistola Fusion AP', family: 'PURMAC', subfamily: 'Fusion' },
    { sku: 'IF-1517', name: '1517 ISO VISCO MOL', family: 'POLIURETANOS', subfamily: 'Flexibles' },
    ...['PS-A-1', 'PS-B-1', 'PS-C-1', 'PS-D-1'].map((sku) => ({ sku, family: 'PENOSIL', subfamily: 'Espumas' })),
    ...['ALRN-6035-1', 'ALRN-6035-2', 'ALRN-6035-4'].map((sku) => ({ sku, family: 'Almohadas' })),
  ];
  const costs = [
    ...['PS-A-1', 'PS-B-1', 'PS-C-1', 'PS-D-1'].map((sku) => ({ sku, detail: { rubro: '302459', subrubro: '316097' } })),
    { sku: 'PS-CAJA-810ML-12', detail: { rubro: '302459', subrubro: '316097' } },
    // Un rubro «bolsa de gatos» (mitad de una familia, mitad de otra) no se nombra.
    { sku: 'ISO-PM-TAM', detail: { rubro: '41540' } }, { sku: '770-IR', detail: { rubro: '41540' } }, { sku: 'FUSION-AP', detail: { rubro: '41540' } }, { sku: 'IF-1517', detail: { rubro: '41540' } }, { sku: 'ALRN-6035-1', detail: { rubro: '41540' } },
    { sku: 'RARO-1', detail: { rubro: '41540' } },
  ];
  assert.equal(learnRubroNames(catalog, costs).rubros.get('302459'), 'PENOSIL');
  assert.equal(learnRubroNames(catalog, costs).rubros.has('41540'), false);
  const index = catalogIndex(withContabiliumRubros(catalog, costs));
  const rubro = (codigo, nombre = '') => classify({ codigo, nombre }, index).rubro;
  assert.equal(looseSku('ISO-PM-TAM'), 'ISOPMTAM');
  assert.equal(baseSku('ALRN-604014-4'), 'ALRN604014');
  assert.equal(rubro('ISOPMTAM'), 'POLIURETANOS');
  assert.equal(rubro('770IR'), 'POLIURETANOS');
  assert.equal(rubro('fusionap'), 'PURMAC');
  assert.equal(rubro('PS-CAJA-810ML-12'), 'PENOSIL');
  assert.equal(classify({ codigo: 'PS-CAJA-810ML-12' }, index).subrubro, 'Espumas');
  assert.equal(rubro('ALRN-604014-4'), 'Almohadas');
  assert.equal(rubro('', '1517 ISO VISCO MOL'), 'POLIURETANOS', 'renglón sin SKU: por el nombre');
  assert.equal(rubro('RARO-1'), NO_RUBRO);
  assert.equal(findInCatalog('', index), null);
});

test('Nos deben: filtros por razón social, unidad y vendedor combinados, con el total de lo filtrado', () => {
  const item = (id, pendiente, owners, extra = {}) => ({ id, tipo: 'FCA', numero: id, fecha: '2026-11-20', days: 15, currency: 'USD', tc: null, pendiente, credit: false, owners, stale: false, notes: [], ...extra });
  const clients = [
    { key: 'POLIPLAST|1', company: 'POLIPLAST', cliente: 'Uno', items: [item('a', 100, ['1']), item('b', 50, ['2'], { days: 70 })] },
    { key: 'POLIOCHO|2', company: 'POLIOCHO', cliente: 'Dos', items: [item('c', 200, ['1'])] },
  ];
  const shares = unitShares([
    { company: 'POLIPLAST', comprobante_id: 'a', codigo: 'X1', neto_usd: 75 },
    { company: 'POLIPLAST', comprobante_id: 'a', codigo: 'Y1', neto_usd: 25 },
    { company: 'POLIPLAST', comprobante_id: 'a', codigo: 'IMPINTERNO', nombre: 'IMPUESTO INTERNO', neto_usd: 500 },
    { company: 'POLIOCHO', comprobante_id: 'c', codigo: 'Y1', neto_usd: 10 },
  ], (sku) => ({ X1: 'Resinplast', Y1: 'PURMAC' }[sku] || ''));
  assert.deepEqual(shares.get('POLIPLAST|a'), { Resinplast: 0.75, PURMAC: 0.25 }, 'el impuesto interno no reparte');
  const all = filterDebtors(clients, {}, shares);
  assert.equal(all.totals.usd, 350);
  assert.deepEqual(all.options.unidades, ['PURMAC', 'Resinplast', SIN_UNIDAD]);
  assert.deepEqual(all.options.sellers, ['1', '2']);
  const poliplast = filterDebtors(clients, { company: 'POLIPLAST' }, shares);
  assert.deepEqual([poliplast.totals.usd, poliplast.totals.clientes, poliplast.totals.mas], [150, 1, 50]);
  const purmac = filterDebtors(clients, { unidad: 'PURMAC' }, shares);
  assert.equal(purmac.totals.usd, 225, '25 % de la factura a + toda la c');
  const combo = filterDebtors(clients, { company: 'POLIPLAST', unidad: 'Resinplast', seller: '1' }, shares);
  assert.deepEqual([combo.totals.usd, combo.list.length, combo.list[0].count], [75, 1, 1]);
  assert.equal(filterDebtors(clients, { seller: '9' }, shares).list.length, 0);
});

test('Equipo → Preparadores: Diego (el jefe) no cuenta, aunque escanee', () => {
  const scans = [{ por: 'Diego', lineas: [{ qty: 2 }] }, { por: 'Marcos', lineas: [{ qty: 1 }] }, { por: 'diego raul', lineas: [] }];
  const rows = preparadoresStats(scans, [{ responsable: 'preparador', preparo: 'Diego' }], (name) => nombreOperario(name) || name, noEsPreparador);
  assert.deepEqual(rows.map((row) => row.nombre), ['Marcos']);
});

test('Estilos: colores de canal en variables (sin azul/amarillo puros) y tabla de Stock con columnas fijas', () => {
  const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');
  const block = css.slice(css.indexOf('7/12 lunes-gerencia'));
  assert.match(block, /\.ger-canal-seg\.is-directo[^{]*\{ background: var\(--canal-directo\)/);
  assert.doesNotMatch(block, /#2563eb|#facc15/);
  assert.match(block, /\.gerencia-stock-table \{ width: 100%; table-layout: fixed/);
  const dark = readFileSync(new URL('../src/theme-dark-extra.css', import.meta.url), 'utf8');
  assert.match(dark, /:root\[data-theme="dark"\] \{ --canal-directo/);
});
