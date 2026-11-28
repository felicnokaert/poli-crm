import test from 'node:test';
import assert from 'node:assert/strict';
import { mapRule, resolveRule, ruleRows, unitsPerPack } from '../src/quote-rules.mjs';

const base = { status: 'confirmado', valid_from: '2026-01-01', valid_until: null, currency: 'USD', vat_rate: 0.21, quantity_comparator: 'gte', max_quantity: null };
const rule = (extra) => mapRule({ ...base, ...extra });
const today = '2026-11-28';

test('reglas: unidades por pack (atributo o «X 12» al final; combos con + no)', () => {
  assert.equal(unitsPerPack({ attributes: { units_per_pack: 4 } }), 4);
  assert.equal(unitsPerPack({ name: 'BALDE 10L X 8' }), 8);
  assert.equal(unitsPerPack({ name: 'KIT PU-46 X3 + PISTOLA' }), 1);
  assert.equal(unitsPerPack({ name: 'BALDE 10L' }), 1);
});

test('reglas: SKU con cantidad sumada por familia (ej. baldes), por unidad física', () => {
  const rules = [rule({ id: 'r1', scope_type: 'sku', variant_id: 'v1', aggregate_by_family: true, family: 'Baldes', min_quantity: 100, net_amount: 1, gross_amount: 1.21 })];
  const lines = [
    { key: 'a', id: 'v1', name: 'BALDE AZUL', family: 'Baldes', quantity: 60 },
    { key: 'b', id: 'v2', name: 'BALDE ROJO X 10', family: 'Baldes', quantity: 5 },
  ];
  const rows = ruleRows(lines, rules, { today });
  assert.equal(rows.get('a').gross, 1.21); // 60 + 50 físicas = 110 ≥ 100
  assert.ok(!rows.has('b')); // la regla es del SKU v1
  assert.ok(!ruleRows([{ ...lines[0], quantity: 99 }], rules, { today }).has('a'));
});

test('reglas: vencidas, reemplazadas y Penosil no cuentan; gana el umbral más alto', () => {
  const rules = [
    rule({ id: 'old', scope_type: 'family', family: 'Almohadas', min_quantity: 10, net_amount: 5, gross_amount: 6.05 }),
    rule({ id: 'new', supersedes_rule_id: 'old', scope_type: 'family', family: 'Almohadas', min_quantity: 10, net_amount: 4, gross_amount: 4.84 }),
    rule({ id: 'big', scope_type: 'family', family: 'Almohadas', min_quantity: 50, net_amount: 3, gross_amount: 3.63 }),
    rule({ id: 'exp', scope_type: 'family', family: 'Almohadas', min_quantity: 1, net_amount: 1, gross_amount: 1.21, valid_until: '2026-01-02' }),
  ];
  assert.equal(resolveRule(rules, { family: 'Almohadas', quantity: 20 }, today).id, 'new');
  assert.equal(resolveRule(rules, { family: 'Almohadas', quantity: 60 }, today).id, 'big');
  const pen = ruleRows([{ key: 'p', id: 'x', sku: 'PS-PP888-1', brand: 'Penosil', family: 'Almohadas', quantity: 100 }], rules, { today });
  assert.equal(pen.size, 0);
});
