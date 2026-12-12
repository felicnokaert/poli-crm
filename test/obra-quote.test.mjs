// Presupuesto de obra (7/12): lógica pura de src/obra-quote.mjs y la pantalla con una base de mentira.
import "./setup-dom.mjs"; // arma el DOM (jsdom) también si se corre este archivo solo: node --test <archivo>
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { render, cleanup, waitFor, fireEvent } from '@testing-library/react';
import { loadJsxModule } from './helpers/load-jsx.mjs';
import { DEFAULT_CONFIG } from '../src/produccion.mjs';
import {
  OBRA_SKUS, isObraQuote, newLine, obraLineTotals, obraLines, obraMaterials, obraNotes, obraPlazo, obraSaveLines, obraScope,
  obraTotals, obraWhatsapp, parseObraNotes, priceFromList,
} from '../src/obra-quote.mjs';
import { itemRows, quoteSummary } from '../src/quote-store.js';

afterEach(() => { cleanup(); });

test('poliurea: 100 m² con top + 10 % → kits cerrados por capa (Krypton) y horas por m²/h', () => {
  const calc = obraMaterials('poliurea', { m2: 100, system: 'con_top', desperdicioPct: 10, personas: 2 });
  const bySku = Object.fromEntries(calc.materials.map((line) => [line.sku, line.quantity]));
  // 110 m²: imprimación 22 kg → 2 kits de 15; poliurea 193,6 kg → 8 kits de 26,5 (A 200 kg, B 12 kg); top 77 kg → 4 de 22,5.
  assert.equal(bySku[OBRA_SKUS.imprimacion], 2);
  assert.equal(bySku[OBRA_SKUS.poliureaA], 200);
  assert.equal(bySku[OBRA_SKUS.poliureaB], 12);
  assert.equal(bySku[OBRA_SKUS.top], 4);
  assert.equal(calc.horas, 25); // 100 / 8 × 2
  assert.ok(calc.materials.every((line) => line.kind === 'material' && line.margen === false));
});

test('poliurea chica (10 m² sin desperdicio) usa el kit armado', () => {
  const calc = obraMaterials('poliurea', { m2: 10, system: 'sin_top', desperdicioPct: 0 });
  assert.equal(calc.materials.length, 1);
  assert.equal(calc.materials[0].sku, 'KT-KRYPTON-PUFRIA-10M2-S/MEM-1');
});

test('espuma: 1.845 m² de chapa a 1,5 kg/m² → 7 sistemas 618-SP (3.290 kg) como el asistente', () => {
  const calc = obraMaterials('espuma', { modoEspuma: 'material', m2: 1845, sustrato: 'chapa', kgM2: 1.5, desperdicioPct: 0, personas: 2 });
  const line = calc.materials.find((item) => item.sku === OBRA_SKUS.espuma);
  assert.equal(line.quantity, 3290);
  assert.equal(line.unit, 'kg');
  assert.equal(calc.plan.tipo, 'aplicacion');
  assert.ok(calc.horas > 0);
});

test('espuma sin consumo ni espesor avisa y no inventa materiales', () => {
  const calc = obraMaterials('espuma', { modoEspuma: 'material', m2: 100 });
  assert.equal(calc.materials.length, 0);
  assert.ok(calc.warnings.some((text) => /rinde|espesor/.test(text)));
});

test('carrozado: receta de Producción, costo por SKU con margen y plazo desde la fila', () => {
  const config = { ...DEFAULT_CONFIG, materialSkus: { ...DEFAULT_CONFIG.materialSkus, planchas: 'PL-50' } };
  const calc = obraMaterials('carrozado', { modoCarrozado: 'calculo', preset: 'kangoo', frio: 'fresco', personas: 2 }, { config, costs: { 'PL-50': { cost: 40, currency: 'USD' } } });
  const planchas = calc.materials.find((line) => line.sku === 'PL-50');
  assert.ok(planchas.quantity > 0);
  assert.equal(planchas.base, 40);
  assert.equal(planchas.baseSource, 'costo');
  assert.equal(planchas.margen, true);
  assert.ok(calc.horas > 0);
  const plazo = obraPlazo(calc.plan, { ordenes: [], config, today: '2026-12-07' });
  assert.ok(plazo.sugerida >= '2026-12-07');
  assert.match(plazo.texto, /Entrega estimada/);
});

test('frigorífico: planchas por m² con desperdicio, PRFV y adhesivo por cara', () => {
  const calc = obraMaterials('frigorifico', { m2: 40, espesorMm: 100, carasPrfv: 2, desperdicioPct: 10, personas: 2 });
  const [planchas, prfv, adhesivo] = calc.materials;
  assert.equal(planchas.quantity, 22); // 44 m² / 2 m² por plancha
  assert.equal(prfv.quantity, 88); // 40 × 2 × 1,1
  assert.equal(adhesivo.quantity, 32); // 40 × 2 × 0,4
  assert.equal(calc.horas, 40); // 40 / 2 × 2
});

test('renglones: mano de obra con tarifa, traslado y totales con margen, IVA 21 y 10,5 y pesos', () => {
  const lines = obraLines({ materials: [newLine('material', { name: 'Kit', quantity: 2, base: 100, margen: false })], horas: 10 }, { tarifaHora: 20, tarifaMoneda: 'USD', personas: 2 });
  assert.deepEqual(lines.map((line) => line.kind), ['material', 'mano_obra', 'traslado']);
  lines[1].iva = 0.105;
  lines[2].base = 50000; // pesos
  const totals = obraTotals(lines, { margenPct: 50, rate: 1000 });
  // material 200 (sin margen) + mano de obra 10 h × 20 × 1,5 = 300 + traslado 50 = 550 neto.
  assert.equal(totals.net, 550);
  assert.equal(totals.base105, 300);
  assert.equal(totals.iva105, 31.5);
  assert.equal(totals.iva21, 52.5);
  assert.equal(totals.gross, 634);
  assert.equal(totals.margin, 100);
  assert.equal(totals.ars, 634000);
});

test('renglón en pesos sin dólar no se suma y se avisa', () => {
  const line = newLine('traslado', { base: 1000, currency: 'ARS' });
  assert.equal(obraLineTotals(line, { rate: 0 }).rateMissing, true);
  assert.equal(obraTotals([line], { rate: 0 }).rateMissing, 1);
});

test('precio de lista: neto del tramo que corresponde, sin margen', () => {
  const rows = [{ gross: 121, net: 100, vat: 0.21, from: 1, to: null, wholesale: false, currency: 'USD', list: 'Minorista' }];
  const priced = priceFromList(newLine('material', { quantity: 3, margen: true }), rows, 'minorista');
  assert.equal(priced.base, 100);
  assert.equal(priced.baseSource, 'lista');
  assert.equal(priced.margen, false);
});

test('guardar: renglones para sales_quote_items con el IVA de cada uno y el Embudo lee el neto', () => {
  const lines = [newLine('material', { name: 'Kit', quantity: 2, base: 100, margen: false }), newLine('mano_obra', { name: 'MO', quantity: 10, base: 20, currency: 'USD', iva: 0.105, margen: true })];
  const saved = obraSaveLines(lines, { margenPct: 50, rate: 1000 });
  const rows = itemRows('q1', saved);
  assert.equal(rows.length, 2);
  assert.equal(rows[1].vat_rate, 0.105);
  assert.equal(rows[1].unit_amount, 33.15); // 30 × 1,105
  assert.equal(rows[0].variant_id, null);
  assert.equal(rows[0].brand, 'Imperpur');
  // Monto sin IVA como lo calcula el Embudo: importe ÷ (1 + IVA).
  const net = rows.reduce((sum, row) => sum + (row.unit_amount * row.quantity) / (1 + row.vat_rate), 0);
  assert.equal(Math.round(net * 100) / 100, 500);
  const summary = quoteSummary({ discount_percent: 0, surcharge_percent: 0 }, rows.map((row) => ({ ...row, active: true })));
  assert.equal(Math.round(summary.totals.net), 500);
});

test('notas: el presupuesto de obra se reconoce y se vuelve a abrir', () => {
  const notes = obraNotes({ tipo: 'poliurea', input: { m2: 50 } });
  assert.equal(isObraQuote({ notes }), true);
  assert.equal(isObraQuote({ notes: '' }), false);
  assert.equal(parseObraNotes(notes).input.m2, 50);
  assert.equal(parseObraNotes('OBRA {roto'), null);
});

test('alcance y WhatsApp: plazo, validez, forma de pago, por rubro y sin costo ni margen', () => {
  const scope = obraScope({ tipo: 'poliurea', input: { m2: 100 }, validezDias: 15, formaPago: '50 % anticipo', dollar: { rate: 1500 } });
  assert.ok(scope.some((line) => /Superficie: 100 m²/.test(line)));
  assert.ok(scope.some((line) => /Validez: 15 días/.test(line)));
  assert.ok(scope.some((line) => /Forma de pago: 50 % anticipo/.test(line)));
  const lines = [newLine('material', { quantity: 1, base: 100, margen: false }), newLine('mano_obra', { quantity: 1, base: 100, currency: 'USD', margen: true })];
  const totals = obraTotals(lines, { margenPct: 30, rate: 1500 });
  const text = obraWhatsapp({ client: 'Obra SA', tipo: 'poliurea', lines, totals, margenPct: 30, rate: 1500, scope });
  assert.match(text, /Materiales: USD 100,00 \+ IVA/);
  assert.match(text, /Mano de obra: USD 130,00 \+ IVA/);
  assert.match(text, /Total: USD 278,30/);
  assert.doesNotMatch(text, /margen|costo/i);
});

function fakeSupabase(tables) {
  const builder = (table) => {
    const rows = tables[table];
    const result = { data: rows || [], error: null };
    const chain = new Proxy({}, {
      get(_, prop) {
        if (prop === 'then') return (resolve, reject) => Promise.resolve(result).then(resolve, reject);
        if (prop === 'single' || prop === 'maybeSingle') return () => Promise.resolve({ data: (result.data || [])[0] || null, error: null });
        return () => chain;
      },
    });
    return chain;
  };
  return { from: builder };
}

test('pantalla: calcula una obra de poliurea y muestra renglones, totales y alcance', async () => {
  globalThis.fetch = async () => ({ ok: true, json: async () => ({ rate: 1000 }) });
  const { ObraQuote } = await loadJsxModule('src/ObraQuote.jsx');
  const supabase = fakeSupabase({});
  const { container } = render(React.createElement(ObraQuote, { supabase, userId: 'u1', clients: [], onBack: () => {} }));
  const m2 = container.querySelector('input[aria-label="Metros cuadrados"]');
  fireEvent.change(m2, { target: { value: '100' } });
  const calcButton = [...container.querySelectorAll('button')].find((node) => /Calcular materiales/.test(node.textContent));
  fireEvent.click(calcButton);
  await waitFor(() => assert.ok(container.querySelector('.obra-line')));
  assert.ok(container.querySelectorAll('.obra-line').length >= 5);
  assert.match(container.querySelector('.obra-resumen').textContent, /110 m²/);
  assert.match(container.querySelector('.obra-scope').textContent, /Forma de pago/);
  assert.ok(container.querySelector('.quote-totals'));
});
