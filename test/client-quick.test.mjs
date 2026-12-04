import test from 'node:test';
import assert from 'node:assert/strict';
import { argentineMobile, quickContactLinks, lastPurchaseFact, splitFacts } from '../src/client-quick.mjs';
import { formatDateAr, needsVerb } from '../src/utils.mjs';

test('argentineMobile normaliza celulares argentinos', () => {
  assert.equal(argentineMobile('+54 9 11 3413-8841'), '5491134138841');
  assert.equal(argentineMobile('011 15 3413-8841'), '5491134138841');
  assert.equal(argentineMobile('11 15 3413 8841'), '5491134138841');
  assert.equal(argentineMobile('223 15 512-3456'), '5492235123456');
  assert.equal(argentineMobile('9 11 3413 8841'), '5491134138841');
  assert.equal(argentineMobile('11 3413 8841'), '5491134138841');
  assert.equal(argentineMobile('4251-1234'), '');
  assert.equal(argentineMobile(''), '');
});

test('quickContactLinks: llamar con cualquier teléfono, WhatsApp solo con celular', () => {
  const fijo = quickContactLinks({ phone: '4251-1234' });
  assert.equal(fijo.call, 'tel:42511234');
  assert.equal(fijo.whatsapp, '');
  const cel = quickContactLinks({ phone: '' }, [{ phone: '4251-1234' }, { phone: '+54 9 11 3413-8841', primary: true }]);
  assert.equal(cel.call, 'tel:+5491134138841');
  assert.equal(cel.whatsapp, 'https://wa.me/5491134138841');
  assert.deepEqual(quickContactLinks({}), { call: '', callLabel: '', whatsapp: '' });
});

test('lastPurchaseFact: manda la factura más nueva; la manual solo si no hay facturas', () => {
  assert.equal(lastPurchaseFact({ manual: '2026-07-17' }).value, '17/07/2026 (cargada a mano)');
  assert.equal(lastPurchaseFact({ detected: { date: '2026-05-25', products: [], unit: 'Resinplast' }, manual: '2026-07-17' }).source, 'facturas');
  assert.match(lastPurchaseFact({ detected: { date: '2026-05-25', products: [] }, contabiliumDate: '2026-06-01' }).value, /Contabilium/);
  assert.doesNotMatch(lastPurchaseFact({ detected: { date: '2026-05-25', products: [] } }).value, /legible/);
  assert.equal(lastPurchaseFact({}).value, '');
});

test('splitFacts separa los vacíos', () => {
  const { filled, missing } = splitFacts([{ label: 'A', value: 'x' }, { label: 'B', value: '' }, { label: 'C' }]);
  assert.deepEqual(filled.map((f) => f.label), ['A']);
  assert.deepEqual(missing.map((f) => f.label), ['B', 'C']);
});

test('formatDateAr y needsVerb', () => {
  assert.equal(formatDateAr('2026-07-17'), '17/07/2026');
  assert.equal(formatDateAr('julio'), 'julio');
  assert.equal(needsVerb('Las preguntas de Mercado Libre'), 'necesitan');
  assert.equal(needsVerb('Facturación'), 'necesita');
  assert.equal(needsVerb('Compras', true), 'necesitan');
});
