import test from 'node:test';
import assert from 'node:assert/strict';
import { isInternalTaxLine } from '../src/tax-lines.mjs';
import { sellerStats } from '../src/seller-stats.mjs';
import { rankItems } from '../src/product-ranking.mjs';

test('el renglón de impuesto interno se reconoce por código o nombre', () => {
  assert.equal(isInternalTaxLine({ codigo: 'IMP.INT' }), true);
  assert.equal(isInternalTaxLine({ codigo: 'IMPINTERNO' }), true);
  assert.equal(isInternalTaxLine({ nombre: 'IMPUESTO INTERNO' }), true);
  assert.equal(isInternalTaxLine({ codigo: 'PS-L47-1', nombre: 'Limpiador' }), false);
});

test('el impuesto interno de una COT no suma en ventas por vendedor ni en el ranking', () => {
  const comprobantes = [{ company: 'POLIPLAST', id: 1, tipo: 'COT', fecha: '2026-11-10', vendedor: '7' }];
  const items = [
    { company: 'POLIPLAST', comprobante_id: '1', fecha: '2026-11-10', signo: 1, cantidad: 2, neto: 1000, neto_usd: 1, codigo: 'PS-L47-1', nombre: 'Limpiador' },
    { company: 'POLIPLAST', comprobante_id: '1', fecha: '2026-11-10', signo: 1, cantidad: 1, neto: 105, neto_usd: 0.1, codigo: 'IMP.INT', nombre: 'IMPUESTO INTERNO' },
  ];
  const [row] = sellerStats({ comprobantes, items, from: '2026-11-01', to: '2026-11-30' });
  assert.equal(Math.round(row.usd * 100) / 100, 1);
  assert.equal(row.units, 2);
  const ranking = rankItems(items, { days: 60, now: Date.parse('2026-11-20') });
  const names = JSON.stringify(ranking);
  assert.ok(!/IMP\.INT|IMPUESTO INTERNO/i.test(names));
});
