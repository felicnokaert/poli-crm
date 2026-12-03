import test from 'node:test';
import assert from 'node:assert/strict';
import { applyContabiliumValues, clientIdFor, compareWithContabilium, contactRequirementError, contactsCsv, contactsForContabilium, groupRows, lacksPhoneAndEmail, mergeContabiliumClients, purchaseState } from '../src/contabilium-clients.mjs';
import { mergeWorkspaceState } from '../src/workspace.mjs';
import { infoFromCrm } from '../src/daily-queues.mjs';

const TODAY = '2026-12-03';
const row = (over = {}) => ({ company: 'POLIPLAST', cliente_id: '1', razon_social: 'ACME S.R.L.', cuit: '30712345678', condicion_iva: 'RI', domicilio: 'Calle 1 123', ciudad: 'Quilmes', provincia: 'Buenos Aires', cp: '1878', telefono: '', email: '', tiene_ficha: true, primera_compra: '2024-01-10', ultima_compra: '2026-11-20', compras_6m: 2, compras_12m: 4, compras_total: 9, ...over });

test('estado de compra: 6 meses, 12 meses y perdido', () => {
  assert.equal(purchaseState('2026-11-01', TODAY), 'activo-6m');
  assert.equal(purchaseState('2026-03-01', TODAY), 'activo-12m');
  assert.equal(purchaseState('2025-11-01', TODAY), 'perdido');
  assert.equal(purchaseState('', TODAY), '');
});

test('agrupa por CUIT entre empresas y suma las compras', () => {
  const groups = groupRows([row(), row({ company: 'COMARG', cliente_id: '77', razon_social: 'Acme SRL', ultima_compra: '2026-12-01', compras_12m: 1, compras_6m: 1, compras_total: 1 }), row({ cliente_id: '2', cuit: '', razon_social: 'Sin CUIT' })]);
  assert.equal(groups.length, 2);
  const acme = groups.find((group) => group.cuit === '30712345678');
  assert.deepEqual(acme.empresas.sort(), ['COMARG', 'POLIPLAST']);
  assert.equal(acme.compras12m, 5);
  assert.equal(acme.ultimaCompra, '2026-12-01');
  assert.equal(acme.razon_social, 'Acme SRL'); // de la ficha que compró último
});

test('suma lo nuevo con id fijo, sin seguimiento y con su contacto', () => {
  const { clients, added } = mergeContabiliumClients([], [row({ telefono: '11 5555-1234', email: 'compras@acme.com' })], { today: TODAY, now: 'T' });
  assert.equal(added, 1);
  const [client] = clients;
  assert.equal(client.id, clientIdFor('cuit:30712345678'));
  assert.equal(client.company, 'ACME S.R.L.');
  assert.equal(client.cuit, '30712345678');
  assert.equal(client.ivaCondition, 'RI');
  assert.equal(client.pipelineActive, false);
  assert.equal(client.source, 'Contabilium');
  assert.equal(client.contabilium.estado, 'activo-6m');
  assert.equal(client.phone, '11 5555-1234');
  assert.equal(client.email, 'compras@acme.com');
  // La segunda vez no duplica nada.
  const again = mergeContabiliumClients(clients, [row({ telefono: '11 5555-1234', email: 'compras@acme.com' })], { today: TODAY, now: 'T2' });
  assert.equal(again.added, 0);
  assert.equal(again.updated, 0);
  assert.equal(again.clients.length, 1);
});

test('empareja por CUIT y después por nombre; no pisa lo comercial ni lo fiscal distinto', () => {
  const mine = [
    { id: 'a', company: 'Acme', cuit: '30-71234567-8', legalName: 'ACME VIEJA SA', notes: 'llamar lunes', stage: 'Negociación', phone: '1144445555' },
    { id: 'b', company: 'Pinturas López S.A.', notes: 'x' },
    { id: 'c', company: 'Otra Cosa SRL', cuit: '20111111112' },
  ];
  const rows = [row(), row({ cliente_id: '5', cuit: '30999999991', razon_social: 'Lopez Pinturas SRL', ultima_compra: '2025-01-01', compras_6m: 0, compras_12m: 0 }), row({ cliente_id: '6', cuit: '30888888881', razon_social: 'Otra Cosa' })];
  const { clients, added, updated } = mergeContabiliumClients(mine, rows, { today: TODAY, now: 'T' });
  assert.equal(updated, 2);
  assert.equal(added, 1); // «Otra Cosa» tiene OTRO CUIT en la app: no se empareja por nombre
  const a = clients.find((client) => client.id === 'a');
  assert.equal(a.notes, 'llamar lunes');
  assert.equal(a.stage, 'Negociación');
  assert.equal(a.legalName, 'ACME VIEJA SA'); // distinto: queda para comparar, no se pisa
  assert.equal(a.ivaCondition, 'RI'); // vacío: se completa
  assert.equal(a.phone, '1144445555');
  assert.deepEqual(a.contabilium.fichas, ['POLIPLAST:1']);
  const b = clients.find((client) => client.id === 'b');
  assert.equal(b.cuit, '30999999991');
  assert.equal(b.contabilium.estado, 'perdido');
});

test('no vuelve a sumar lo que la persona borró', () => {
  const id = clientIdFor('cuit:30712345678');
  const { clients, skippedDeleted } = mergeContabiliumClients([], [row()], { deletedIds: [id], today: TODAY });
  assert.equal(clients.length, 0);
  assert.equal(skippedDeleted, 1);
});

test('compra sin ficha entra igual y se vincula cuando llega la ficha', () => {
  const first = mergeContabiliumClients([], [row({ cuit: '', tiene_ficha: false, razon_social: 'Juan Perez' })], { today: TODAY, now: 'T' });
  assert.equal(first.added, 1);
  const second = mergeContabiliumClients(first.clients, [row({ cuit: '20304050607', tiene_ficha: true, razon_social: 'PEREZ JUAN' })], { today: TODAY, now: 'T2' });
  assert.equal(second.added, 0);
  assert.equal(second.clients.length, 1);
  assert.equal(second.clients[0].cuit, '20304050607');
});

test('comparación campo por campo y «Dejar el de la app»', () => {
  const { clients } = mergeContabiliumClients([{ id: 'a', company: 'Acme', cuit: '30712345678', legalName: 'ACME VIEJA SA', fiscalAddress: 'calle 1 123' }], [row({ domicilio: 'Calle 1 123' })], { today: TODAY });
  const diffs = compareWithContabilium(clients, [row({ domicilio: 'Calle 1 123' })]);
  assert.deepEqual(diffs.map((diff) => diff.field), ['legalName']); // el domicilio solo cambia mayúsculas
  assert.equal(compareWithContabilium(clients, [row()], { a: { legalName: 'ACME S.R.L.' } }).length, 0);
  assert.equal(compareWithContabilium(clients, [row({ razon_social: 'ACME NUEVA' })], { a: { legalName: 'ACME S.R.L.' } }).length, 1);
  const applied = applyContabiliumValues(clients, diffs, 'T3');
  assert.equal(applied[0].legalName, 'ACME S.R.L.');
});

test('«Para cargar en Contabilium»: lo que la app tiene y la ficha no', () => {
  const { clients } = mergeContabiliumClients([{ id: 'a', company: 'Acme', cuit: '30712345678', phone: '11 4444 5555', email: 'ventas@acme.com' }], [row()], { today: TODAY });
  const list = contactsForContabilium(clients, [row()]);
  assert.deepEqual(list.map((item) => item.dato), ['Teléfono', 'Mail']);
  assert.equal(list[0].clienteId, '1');
  assert.equal(contactsForContabilium(clients, [row({ telefono: '1144445555', email: 'otro@acme.com' })]).length, 0);
  assert.match(contactsCsv(list), /POLIPLAST;1;ACME S.R.L.;Teléfono;11 4444 5555;Acme/);
});

test('alta: al menos un teléfono o un mail', () => {
  assert.match(contactRequirementError({}), /al menos un teléfono o un mail/);
  assert.equal(contactRequirementError({ phone: '11 5555 1234' }), '');
  assert.equal(contactRequirementError({ email: 'a@b.com' }), '');
  assert.match(contactRequirementError({ email: 'sin-arroba' }), /mail no parece válido/);
  assert.match(contactRequirementError({ phone: '123' }), /8 números/);
  assert.equal(lacksPhoneAndEmail({ company: 'x', contact: 'María' }), true);
  assert.equal(lacksPhoneAndEmail({ company: 'x', email: 'a@b.com' }), false);
});

test('el espacio de trabajo conserva la sincronización y las decisiones', () => {
  const merged = mergeWorkspaceState({ contabiliumClientsSync: { at: '2026-12-03T10:00', added: 3 }, contabiliumKept: { a: { cuit: '1' } } }, { contabiliumClientsSync: { at: '2026-12-02T10:00', added: 1 }, contabiliumKept: { b: { legalName: 'x' } } });
  assert.equal(merged.contabiliumClientsSync.added, 3);
  assert.deepEqual(Object.keys(merged.contabiliumKept).sort(), ['a', 'b']);
});

test('Cola del día: los perdidos de Contabilium tienen última compra', () => {
  const info = infoFromCrm({ contabilium: { ultimaCompra: '2025-06-01', comprasTotal: 5 } }, TODAY);
  assert.equal(info.status, 'inactivo');
  assert.equal(info.recurrent, true);
});
