import test from 'node:test';
import assert from 'node:assert/strict';
import { conteoSkus, dosifSkus, esQuimico, faltantes, faltantesCsv } from '../src/logistica/catalogoApps.mjs';
import { buildSheet, filterSheet } from '../src/stock-sheet.mjs';

test('Catálogo vs apps: SKU de la app de conteo (base + agregados − eliminados) y de Dosificado', () => {
  const c = conteoSkus({ ITEMS: [{ sku: 'SP-618' }, { sku: 'pg-pf-ax11rosa -100g' }], ITEMS_PROD: [{ sku: 'RE-608-1' }] }, { agregados: [{ sku: 'BL-20LA-1' }], eliminados: ['SP-618'] });
  assert.deepEqual([...c].sort(), ['BL-20LA-1', 'PG-PF-AX11ROSA-100G', 'RE-608-1']);
  assert.deepEqual([...dosifSkus([{ sku: 'kt-740-47', activo: true }, { sku: 'X', activo: false }])], ['KT-740-47']);
  assert.equal(esQuimico('KT-740-47'), true);
  assert.equal(esQuimico('BLBL-20-1'), false);
});

test('Stock: marca lo del catálogo que falta en Conteo o (químicos) en Dosificado, con filtro y lista para Diego', () => {
  const catalog = [
    { sku: 'SP-618', name: '618 SP', family: 'POLIURETANOS' },
    { sku: 'BLBL-20-1', name: 'Balde 20 L', family: 'Baldes' },
    { sku: 'KT-740-47', name: 'Kit 740 47 kg', family: 'POLIURETANOS' },
    { sku: 'RE-608-1', name: 'Resina 608 1 kg', family: 'RESINPLAST' },
  ];
  const apps = { conteo: new Set(['SP-618', 'KT-740-47']), dosif: new Set(['RE-608-1']), esQuimico };
  const sheet = buildSheet({ catalog, apps });
  const by = Object.fromEntries(sheet.map((row) => [row.sku, row]));
  assert.equal(by['BLBL-20-1'].inConteo, false);
  assert.equal(by['BLBL-20-1'].inDosif, null); // no es químico: no se le pide estar en Dosificado
  assert.equal(by['KT-740-47'].inDosif, false);
  assert.equal(by['RE-608-1'].inDosif, true);
  assert.deepEqual(filterSheet(sheet, { status: 'falta-conteo' }).map((row) => row.sku).sort(), ['BLBL-20-1', 'RE-608-1']);
  assert.deepEqual(filterSheet(sheet, { status: 'falta-dosif' }).map((row) => row.sku), ['KT-740-47']);
  const list = faltantes(sheet);
  assert.equal(list.length, 3);
  assert.equal(list.find((row) => row.sku === 'KT-740-47').falta, 'Dosificado');
  assert.match(faltantesCsv(list), /^﻿SKU;Producto;Familia;Subfamilia;Falta en;Ventas 12 meses\n/);
  assert.equal(buildSheet({ catalog }).find((row) => row.sku === 'SP-618').inConteo, null); // sin leer las apps no marca nada
});
