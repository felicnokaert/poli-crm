import test from 'node:test';
import assert from 'node:assert/strict';
import { applyContabiliumValues, clientIdFor, compareWithContabilium, contabiliumView, contactRequirementError, contactsCsv, contactsForContabilium, ensureReferencedClients, groupRows, lacksPhoneAndEmail, materialize, purchaseState } from '../src/contabilium-clients.mjs';
const view = (clients, rows, opts = {}) => contabiliumView(clients, rows, { today: TODAY, ...opts });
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

test('lo que no está en la cartera se muestra como fila «de Contabilium», sin copiarlo', () => {
  const mine = [];
  const { list, virtualById, virtual } = view(mine, [row({ telefono: '11 5555-1234', email: 'compras@acme.com' })]);
  assert.equal(mine.length, 0); // no se tocó la cartera
  assert.equal(virtual, 1);
  const [client] = list;
  assert.equal(client.virtual, true);
  assert.equal(client.id, clientIdFor('cuit:30712345678'));
  assert.equal(client.company, 'ACME S.R.L.');
  assert.equal(client.ivaCondition, 'RI');
  assert.equal(client.pipelineActive, false);
  assert.equal(client.contabilium.estado, 'activo-6m');
  assert.equal(client.phone, '11 5555-1234');
  // Mismo resultado (ids y contacto) en cada cálculo: no se duplica.
  assert.deepEqual(view([], [row({ telefono: '11 5555-1234' })]).list[0].contacts[0].id, view([], [row({ telefono: '11 5555-1234' })]).list[0].contacts[0].id);
  // Al usarla pasa a la cartera sin la marca.
  const saved = materialize(virtualById.get(client.id), 'T');
  assert.equal(saved.virtual, undefined);
  assert.equal(saved.id, client.id);
});

test('empareja por CUIT y después por nombre; no pisa ni guarda nada', () => {
  const mine = [
    { id: 'a', company: 'Acme', cuit: '30-71234567-8', legalName: 'ACME VIEJA SA', notes: 'llamar lunes', stage: 'Negociación', phone: '1144445555' },
    { id: 'b', company: 'Pinturas López S.A.', notes: 'x' },
    { id: 'c', company: 'Otra Cosa SRL', cuit: '20111111112' },
  ];
  const snapshot = JSON.stringify(mine);
  const rows = [row(), row({ cliente_id: '5', cuit: '30999999991', razon_social: 'Lopez Pinturas SRL', ultima_compra: '2025-01-01', compras_6m: 0, compras_12m: 0 }), row({ cliente_id: '6', cuit: '30888888881', razon_social: 'Otra Cosa' })];
  const { list, matched, virtual } = view(mine, rows);
  assert.equal(JSON.stringify(mine), snapshot);
  assert.equal(matched, 2);
  assert.equal(virtual, 1); // «Otra Cosa» tiene OTRO CUIT en la app: no se empareja por nombre
  const a = list.find((client) => client.id === 'a');
  assert.equal(a.notes, 'llamar lunes');
  assert.equal(a.legalName, 'ACME VIEJA SA'); // distinto: queda para comparar
  assert.equal(a.ivaCondition, 'RI'); // vacío: se completa en pantalla
  assert.deepEqual(a.contabilium.fichas, ['POLIPLAST:1']);
  const b = list.find((client) => client.id === 'b');
  assert.equal(b.cuit, '30999999991');
  assert.equal(b.contabilium.estado, 'perdido');
});

test('no muestra lo que la persona ocultó ni duplica lo ya guardado', () => {
  const id = clientIdFor('cuit:30712345678');
  assert.equal(view([], [row()], { deletedIds: [id] }).list.length, 0);
  const saved = [{ ...materialize(view([], [row()]).list[0], 'T'), notes: 'ya la usé' }];
  const again = view(saved, [row()]);
  assert.equal(again.list.length, 1);
  assert.equal(again.list[0].notes, 'ya la usé');
  assert.equal(again.virtual, 0);
});

test('una tarea que apunta a una fila de Contabilium la pasa a la cartera', () => {
  const { virtualById, list } = view([], [row()]);
  const id = list[0].id;
  const state = { clients: [], tasks: [{ id: 't', clientId: id }] };
  const next = ensureReferencedClients(state, virtualById, 'T');
  assert.equal(next.clients.length, 1);
  assert.equal(next.clients[0].id, id);
  assert.equal(next.clients[0].virtual, undefined);
  assert.equal(ensureReferencedClients(next, virtualById), next);
});

test('compra sin ficha aparece y se vincula cuando llega la ficha', () => {
  const first = view([], [row({ cuit: '', tiene_ficha: false, razon_social: 'Juan Perez' })]);
  const saved = [materialize(first.list[0], 'T')];
  const second = view(saved, [row({ cuit: '20304050607', tiene_ficha: true, razon_social: 'PEREZ JUAN' })]);
  assert.equal(second.virtual, 0);
  assert.equal(second.list[0].cuit, '20304050607');
});

test('comparación campo por campo y «Dejar el de la app»', () => {
  const { list: clients } = view([{ id: 'a', company: 'Acme', cuit: '30712345678', legalName: 'ACME VIEJA SA', fiscalAddress: 'calle 1 123' }], [row({ domicilio: 'Calle 1 123' })]);
  const diffs = compareWithContabilium(clients, [row({ domicilio: 'Calle 1 123' })]);
  assert.deepEqual(diffs.map((diff) => diff.field), ['legalName']); // el domicilio solo cambia mayúsculas
  assert.equal(compareWithContabilium(clients, [row()], { a: { legalName: 'ACME S.R.L.' } }).length, 0);
  assert.equal(compareWithContabilium(clients, [row({ razon_social: 'ACME NUEVA' })], { a: { legalName: 'ACME S.R.L.' } }).length, 1);
  const applied = applyContabiliumValues(clients, diffs, 'T3');
  assert.equal(applied[0].legalName, 'ACME S.R.L.');
});

test('«Para cargar en Contabilium»: lo que la app tiene y la ficha no', () => {
  const { list: clients } = view([{ id: 'a', company: 'Acme', cuit: '30712345678', phone: '11 4444 5555', email: 'ventas@acme.com' }], [row()]);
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

test('el espacio de trabajo conserva las decisiones «Dejar el de la app»', () => {
  const merged = mergeWorkspaceState({ contabiliumKept: { a: { cuit: '1' } } }, { contabiliumKept: { b: { legalName: 'x' } } });
  assert.deepEqual(Object.keys(merged.contabiliumKept).sort(), ['a', 'b']);
});

test('Cola del día: los perdidos de Contabilium tienen última compra', () => {
  const info = infoFromCrm({ contabilium: { ultimaCompra: '2025-06-01', comprasTotal: 5 } }, TODAY);
  assert.equal(info.status, 'inactivo');
  assert.equal(info.recurrent, true);
});
