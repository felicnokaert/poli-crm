import test from 'node:test';
import assert from 'node:assert/strict';
import { applyTidy, duplicateGroups, guessFamily, mergeInto, tidyPlan, BLOCKED_OUTCOME } from '../src/prospect-tidy.mjs';
import { customerKeys } from '../src/prospect-customers.mjs';

const base = (fields) => ({ state: 'No contactado', history: [], notes: '', createdAt: '2026-11-01T00:00:00Z', updatedAt: '2026-11-01T00:00:00Z', ...fields });

test('junta duplicados por teléfono, nombre en la misma ciudad y osmId; queda el más completo', () => {
  const list = [
    base({ id: 'a', company: 'Taller Náutico SRL', city: 'Tigre', phone: '+54 11 4444-1234' }),
    base({ id: 'b', company: 'TALLER NAUTICO', city: 'Tigre', phone: '', email: 'info@taller.com', rubro: 'reparación', history: [{ at: '2026-11-02', state: 'Contactado' }], state: 'Contactado', notes: 'llamar a Juan' }),
    base({ id: 'c', company: 'Otro', phone: '011 4444-1234' }),
    base({ id: 'd', company: 'Taller Náutico', city: 'Rosario' }), // mismo nombre, otra ciudad: no se junta
    base({ id: 'e', company: 'Uno', osmId: 'node/1' }), base({ id: 'f', company: 'Dos', osmId: 'node/1' }),
  ];
  const groups = duplicateGroups(list);
  assert.equal(groups.length, 2);
  const big = groups.find((group) => group.keep.id === 'b');
  assert.deepEqual(big.drop.map((item) => item.id).sort(), ['a', 'c']);
  const merged = mergeInto(big.keep, big.drop);
  assert.equal(merged.phone, '+54 11 4444-1234');
  assert.equal(merged.email, 'info@taller.com');
  assert.equal(merged.history.length, 1);
  assert.deepEqual(merged.mergedFrom.sort(), ['a', 'c']);
});

test('vista previa y aplicar: clientes, No contactar, teléfonos, sugerencia y familia; nada se descarta solo', () => {
  const prospects = [
    base({ id: 'p1', company: 'Plásticos Sur SA', phone: '+54 9 11 5555-0001', family: 'Resinplast', rubro: 'fábrica de piscinas' }),
    base({ id: 'p2', company: 'Corralón El Ancla', phone: '+54 223 400-1111', family: '', rubro: 'Corralón y ferretería' }),
    base({ id: 'p3', company: 'Bloqueada', phone: '+54 11 4000-2222', family: 'Penosil' }),
    base({ id: 'p4', company: 'Ya Compra', phone: '', family: 'Penosil', rubro: 'ferretería' }),
    base({ id: 'p5', company: 'En la app', phone: '+54 11 4000-3333', family: 'Penosil' }),
  ];
  const checks = new Map([['p5', { status: 'Ya en el CRM', bestClient: { id: 'cli-9', name: 'En la app', status: 'Ya en el CRM' } }]]);
  const customers = customerKeys([{ razon_social: 'YA COMPRA S.R.L.' }]);
  const blockList = [{ id: 'telefono:40002222', kind: 'telefono', value: '40002222' }];
  const plan = tidyPlan(prospects, { checks, customers, blockList });
  assert.equal(plan.summary.duplicateGroups, 0);
  assert.equal(plan.summary.linked, 1);
  assert.equal(plan.summary.billing, 1);
  assert.equal(plan.summary.blocked, 1);
  assert.equal(plan.summary.celular, 1);
  assert.equal(plan.summary.bajar, 1); // piletas de Resinplast: propuesto, no descartado
  assert.equal(guessFamily(prospects[1]), 'Penosil');
  const state = applyTidy({ prospects, outbox: [] }, plan, { user: 'felipe@x' });
  const byId = new Map(state.prospects.map((item) => [item.id, item]));
  assert.equal(byId.get('p1').state, 'No contactado');
  assert.equal(byId.get('p1').cleanupFit, 'bajar');
  assert.equal(byId.get('p1').phoneType, 'celular');
  assert.equal(byId.get('p2').family, 'Penosil');
  assert.equal(byId.get('p2').fitLevel, 'Alto');
  assert.equal(byId.get('p3').state, 'Sin interés');
  assert.equal(byId.get('p3').outcome, BLOCKED_OUTCOME);
  assert.equal(byId.get('p4').billingCustomer, true);
  assert.equal(byId.get('p5').linkedClientId, 'cli-9');
});

test('aplicar borra los duplicados con su marca y pasa sus mails al que queda', () => {
  const prospects = [base({ id: 'a', company: 'X', phone: '11 4567-8901', history: [{ at: '1', state: 'Contactado' }], state: 'Contactado' }), base({ id: 'b', company: 'Y', phone: '+54 11 4567-8901' })];
  const plan = tidyPlan(prospects);
  const state = applyTidy({ prospects, outbox: [{ id: 'm', prospectId: 'b' }] }, plan);
  assert.deepEqual(state.prospects.map((item) => item.id), ['a']);
  assert.deepEqual(state.deletedRecordIds.prospects, ['b']);
  assert.equal(state.outbox[0].prospectId, 'a');
});
