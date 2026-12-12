// 9/12: Vender → Presupuestos → «Catálogo para clientes» (lista imprimible del cotizador viejo).
import "./setup-dom.mjs"; // arma el DOM (jsdom) también si se corre este archivo solo: node --test <archivo>
import test from 'node:test';
import assert from 'node:assert/strict';
import { amountOf, buildClientCatalog, catalogPrintHtml, filterClientCatalog, groupByColor, pairPurmac, photoSections, printBrand, tableRows, unitsPerPack } from '../src/client-catalog.mjs';

const lists = [
  { id: 'L1', name: 'Catalogo Maestro', currency: 'USD', vat_rate: 0.21, valid_from: '2026-01-01', valid_until: null, status: 'vigente' },
  { id: 'L2', name: 'Penosil Mayorista', currency: 'USD', vat_rate: 0.21, valid_from: '2026-01-01', valid_until: null, status: 'vigente' },
  { id: 'L3', name: 'Vieja', currency: 'USD', vat_rate: 0.21, valid_from: '2025-01-01', valid_until: '2025-12-31', status: 'vigente' },
];
const products = [
  { id: 'p1', name: 'Espuma PU-46', brand: 'Penosil', family: 'Penosil', subfamily: 'Espumas', status: 'activo', photo_path: 'penosil/pu46.png' },
  { id: 'p2', name: 'Balde 20 L rojo', brand: 'Grupo Poliplast', family: 'Baldes', subfamily: '20 L', status: 'activo' },
  { id: 'p3', name: 'Balde 20 L azul', brand: 'Grupo Poliplast', family: 'Baldes', subfamily: '20 L', status: 'activo' },
  { id: 'p4', name: 'Producto excluido', brand: 'X', family: 'Baldes', subfamily: '', status: 'excluido' },
  { id: 'p5', name: 'Sin precio', brand: 'Grupo Poliplast', family: 'Baldes', subfamily: '20 L', status: 'activo' },
  { id: 'g1', name: 'Junta original', brand: 'PURMAC', family: 'PURMAC', subfamily: 'Repuestos', status: 'activo' },
  { id: 'g2', name: 'Junta PURMAC', brand: 'PURMAC', family: 'PURMAC', subfamily: 'Repuestos', status: 'activo', photo_path: 'https://x/pm.jpg' },
];
const variants = [
  { id: 'v1', product_id: 'p1', sku: 'PS-PU46-1', name: 'Espuma PU-46', attributes: {}, active: true },
  { id: 'v1b', product_id: 'p1', sku: 'PS-PU46-12', name: 'Espuma PU-46 X 12', attributes: {}, active: true },
  { id: 'v2', product_id: 'p2', sku: 'BL-20-RO', name: 'Balde 20 L rojo', attributes: {}, active: true },
  { id: 'v3', product_id: 'p3', sku: 'BL-20-AZ', name: 'Balde 20 L azul', attributes: {}, active: true },
  { id: 'v4', product_id: 'p4', sku: 'EX-1', name: 'Excluido', attributes: {}, active: true },
  { id: 'v5', product_id: 'p5', sku: 'SP-1', name: 'Sin precio', attributes: {}, active: true },
  { id: 'v6', product_id: 'p5', sku: 'OFF-1', name: 'Apagada', attributes: {}, active: false },
  { id: 'g1v', product_id: 'g1', sku: '118665', name: 'Junta', attributes: {}, active: true },
  { id: 'g2v', product_id: 'g2', sku: 'PM 118665-1', name: 'Junta PM', attributes: {}, active: true },
];
const price = (variant_id, price_list_id, amount, min_quantity = 1) => ({ variant_id, price_list_id, amount, min_quantity, max_quantity: null, status: 'confirmado' });
const prices = [
  price('v1', 'L1', 12.1), price('v1', 'L2', 9.68), price('v1', 'L1', 10, 10),
  price('v1b', 'L1', 120), price('v1b', 'L2', 96),
  price('v2', 'L1', 5), price('v3', 'L1', 5), price('v5', 'L3', 99),
  price('g1v', 'L1', 30), price('g2v', 'L1', 20),
];
const cat = buildClientCatalog({ products, variants, prices, lists, photos: [{ product_id: 'p2', url: 'https://x/b.jpg' }], today: '2026-12-09', photoUrl: (path) => `https://bucket/${path}` });

test('arma el catálogo sin excluidos ni variantes apagadas y con fotos', () => {
  const ids = cat.products.map((p) => p.id);
  assert.ok(!ids.includes('p4'));
  assert.deepEqual(cat.products.find((p) => p.id === 'p5').variants.map((v) => v.sku), ['SP-1']);
  assert.equal(cat.products.find((p) => p.id === 'p1').photo, 'https://bucket/penosil/pu46.png');
  assert.equal(cat.products.find((p) => p.id === 'p2').photo, 'https://x/b.jpg');
  assert.equal(cat.products.find((p) => p.id === 'g2').photo, 'https://x/pm.jpg');
  assert.ok(cat.families.includes('Penosil') && cat.brands.includes('PURMAC'));
});

test('precio: lista vigente, tramo de cantidad 1, por unidad del pack, Consultar sin precio', () => {
  const pu = cat.products.find((p) => p.id === 'p1');
  assert.equal(unitsPerPack({ name: 'Espuma X 12', attributes: {} }), 12);
  assert.equal(unitsPerPack({ name: 'Kit X 3 + pistola', attributes: {} }), 1);
  assert.equal(unitsPerPack({ name: 'x', attributes: { units_per_pack: 6 } }), 6);
  assert.equal(amountOf(pu.variants[0], { mode: 'minorista' }), 12.1); // tramo 1, no el de 10+
  assert.equal(amountOf(pu.variants[0], { mode: 'mayorista' }), 9.68);
  assert.equal(amountOf(pu.variants[1], { mode: 'minorista' }), 10); // 120 / 12
  assert.equal(amountOf(pu.variants[1], { mode: 'minorista', perUnit: false }), 120);
  assert.equal(amountOf(pu.variants[0], { mode: 'minorista', currency: 'ARS', dollar: 1000 }), 12100);
  assert.equal(amountOf(pu.variants[0], { mode: 'minorista', currency: 'ARS', dollar: null }), null);
  const sinPrecio = cat.products.find((p) => p.id === 'p5').variants[0]; // lista vencida
  assert.equal(amountOf(sinPrecio, { mode: 'minorista' }), null);
});

test('filtros: la mayorista solo trae lo que tiene precio mayorista; texto, familia y precio', () => {
  assert.deepEqual(filterClientCatalog(cat.products, { mode: 'mayorista' }).map((p) => p.id), ['p1']);
  assert.deepEqual(filterClientCatalog(cat.products, { search: 'pu46' }).map((p) => p.id), ['p1']);
  assert.ok(filterClientCatalog(cat.products, { family: 'Baldes' }).every((p) => p.family === 'Baldes'));
  assert.deepEqual(filterClientCatalog(cat.products, { priced: 'sin_precio' }).map((p) => p.id), ['p5']);
  const rows = tableRows(filterClientCatalog(cat.products, { search: 'pu46' }), { mode: 'minorista' });
  assert.deepEqual(rows.map((r) => r.presentation), ['Unidad', 'Caja x 12']);
});

test('formato con fotos: colores juntos, medidas desglosadas y PURMAC con la original', () => {
  const sections = photoSections(cat.products, { mode: 'minorista' });
  const baldes = sections.find((s) => s.family === 'Baldes').cards;
  const balde = baldes.find((c) => c.name === 'Balde 20 L');
  assert.deepEqual(balde.options.map((o) => o.label), ['Azul', 'Rojo']);
  const pu = sections.find((s) => s.family === 'Penosil').cards[0];
  assert.equal(pu.sku, 'PS-PU46');
  assert.deepEqual(pu.options.map((o) => o.amount), [12.1, 120]);
  const purmac = sections.find((s) => s.family === 'PURMAC').cards;
  assert.equal(purmac.length, 1);
  assert.deepEqual(purmac[0].pair.map((p) => p.sku), ['118665', 'PM 118665-1']);
  assert.equal(groupByColor([{ name: 'Balde negro' }, { name: 'Balde blanco' }], () => 'distinto' + Math.random()).length, 2);
  assert.equal(pairPurmac([{ id: 'a' }], () => '').mains.length, 1);
});

test('minorista: sin precio minorista dice Consultar (no toma el mayorista); mayorista igual', () => {
  const only = buildClientCatalog({
    products: [{ id: 'm1', name: 'Solo mayorista', brand: 'Penosil', family: 'Penosil', subfamily: 'Espumas', status: 'activo' }],
    variants: [{ id: 'm1v', product_id: 'm1', sku: 'SM-1', name: 'Solo mayorista', attributes: {}, active: true }],
    prices: [price('m1v', 'L2', 50)], lists, today: '2026-12-09', photoUrl: (p) => p,
  }).products;
  const variant = only[0].variants[0];
  assert.equal(amountOf(variant, { mode: 'minorista' }), null);
  assert.equal(amountOf(variant, { mode: 'mayorista' }), 50);
  assert.equal(tableRows(only, { mode: 'minorista' })[0].amount, null);
  assert.equal(tableRows(only, { mode: 'mayorista' })[0].amount, 50);
  const card = photoSections(only, { mode: 'minorista' })[0].cards[0];
  assert.equal(card.amount ?? null, null);
  assert.ok(!(card.options || []).some((o) => o.amount != null));
  const tabla = catalogPrintHtml(only, { mode: 'minorista' });
  assert.match(tabla, /class="consultar">Consultar/);
  assert.doesNotMatch(tabla, /USD 50/);
  const fotos = catalogPrintHtml(only, { mode: 'minorista', layout: 'fotos' });
  assert.match(fotos, /Consultar/);
  assert.doesNotMatch(fotos, /USD 50/);
  assert.match(catalogPrintHtml(only, { mode: 'mayorista' }), /USD 50,00/);
});

test('impresión: HTML completo, logo de la marca única, sin costos', () => {
  assert.equal(printBrand(cat.products.filter((p) => p.brand === 'Penosil')).logo, '/brands/penosil.png');
  assert.equal(printBrand(cat.products).brand, 'Grupo Poliplast');
  const penosil = cat.products.filter((p) => p.brand === 'Penosil');
  const html = catalogPrintHtml(penosil, { origin: 'https://app', date: '09/12/2026' });
  assert.match(html, /^<!doctype html>/);
  assert.match(html, /https:\/\/app\/brands\/penosil\.png/);
  assert.match(html, /Lista de precios/);
  assert.match(html, /USD 12,10/);
  assert.match(html, /Caja x 12/);
  assert.doesNotMatch(html, /costo|margen/i);
  const fotos = catalogPrintHtml(cat.products, { layout: 'fotos', mode: 'mayorista', currency: 'ARS', dollar: 1500, dollarDate: '09/12/2026' });
  assert.match(fotos, /Catálogo mayorista/);
  assert.match(fotos, /pesos con IVA · dólar oficial billete BNA \$ 1\.500 del 09\/12\/2026/);
  assert.match(catalogPrintHtml([], {}), /No hay productos/);
  assert.match(catalogPrintHtml([{ ...penosil[0], name: '<b>x</b>' }], {}), /&lt;b&gt;x&lt;\/b&gt;/);
});

test('pantalla: filtra, cambia a fotos y a pesos, e imprime sin abrir pestaña', async () => {
  const React = (await import('react')).default;
  const { render, fireEvent, cleanup } = await import('@testing-library/react');
  const { loadJsxModule } = await import('./helpers/load-jsx.mjs');
  const { ClientCatalog } = await loadJsxModule('src/ClientCatalog.jsx');
  const opened = [];
  const originalOpen = window.open;
  window.open = (...args) => { opened.push(args); return null; };
  try {
    const view = render(React.createElement(ClientCatalog, { initialData: { ...cat, dollar: { rate: 1500, date: '2026-12-09' } } }));
    const text = () => view.container.textContent;
    assert.match(text(), /Lista de precios/);
    assert.match(text(), /PS-PU46-12/);
    assert.match(text(), /Consultar/);
    fireEvent.change(view.container.querySelector('select[aria-label="Lista"]'), { target: { value: 'mayorista' } });
    assert.doesNotMatch(text(), /BL-20-RO/);
    fireEvent.change(view.container.querySelector('select[aria-label="Formato"]'), { target: { value: 'fotos' } });
    assert.match(text(), /Catálogo mayorista/);
    fireEvent.change(view.container.querySelector('select[aria-label="Moneda"]'), { target: { value: 'ARS' } });
    assert.match(text(), /\$ 14\.520/);
    const before = document.querySelectorAll('iframe').length;
    fireEvent.click([...view.container.querySelectorAll('button')].find((b) => /Imprimir/.test(b.textContent)));
    assert.equal(document.querySelectorAll('iframe').length, before + 1);
    assert.equal(opened.length, 0);
    assert.doesNotMatch(text(), /\bcosto\b|margen/i);
  } finally {
    window.open = originalOpen;
    cleanup();
  }
});
