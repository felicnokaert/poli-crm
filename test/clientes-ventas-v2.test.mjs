// 6/12 (Felipe): Empresas y Personas de contacto unificadas; Mis ventas más claro; «Cargadas a mano» dentro de Mis ventas.
import "./setup-dom.mjs"; // arma el DOM (jsdom) también si se corre este archivo solo: node --test <archivo>
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { loadJsxModule } from './helpers/load-jsx.mjs';
import { matchingPeople, peopleOf, personError, personLabel, splitValues, telHref } from '../src/client-people.mjs';
import { barHeights, compareClients, delta, lastMonths, periodPair, productsOf, shareRows, ticketOf } from '../src/my-sales.mjs';
import { CLIENTS_TABS, SALES_TABS } from '../src/screen-tabs.mjs';

afterEach(cleanup);

const ACME = {
  id: 'c1', company: 'Acme SA', family: 'Resinas',
  contacts: [
    { id: 'p1', name: 'Juan Pérez', role: 'Compras', phone: '11 4444-5555 / 11 6666-7777', email: 'juan@acme.com', primary: true },
    { id: 'p2', name: 'María Gómez', role: 'Dueña', phone: '', email: 'maria@acme.com; ventas@acme.com' },
  ],
};

test('personas: separa teléfonos y mails, la principal primero', () => {
  assert.deepEqual(splitValues('11 4444-5555 / 11 6666-7777, 1144445555'), ['11 4444-5555', '11 6666-7777']);
  const people = peopleOf(ACME);
  assert.equal(people[0].name, 'Juan Pérez');
  assert.deepEqual(people[0].phones, ['11 4444-5555', '11 6666-7777']);
  assert.deepEqual(people[1].emails, ['maria@acme.com', 'ventas@acme.com']);
  assert.equal(personLabel(people[0]), 'Juan Pérez (Compras)');
  assert.equal(telHref('+54 9 11 4444-5555'), 'tel:+5491144445555');
});

test('personas: buscar por nombre (sin acentos), rol, mail o teléfono encuentra a la persona; el nombre de la empresa no', () => {
  assert.deepEqual(matchingPeople(ACME, 'maria').map((p) => p.id), ['p2']);
  assert.deepEqual(matchingPeople(ACME, 'compras').map((p) => p.id), ['p1']);
  assert.deepEqual(matchingPeople(ACME, '6666').map((p) => p.id), ['p1']);
  assert.deepEqual(matchingPeople(ACME, 'ventas@').map((p) => p.id), ['p2']);
  assert.deepEqual(matchingPeople(ACME, 'Acme SA'), []);
  assert.deepEqual(matchingPeople(ACME, 'a'), []);
});

test('personas: validar una persona nueva', () => {
  assert.match(personError({}), /al menos/);
  assert.match(personError({ name: 'X', email: 'no-es-mail' }), /no parece un mail/);
  assert.equal(personError({ phone: '11 5555-0000' }), '');
});

test('pestañas: sin «Personas de contacto» ni «Cargadas a mano»', () => {
  assert.ok(!CLIENTS_TABS.some((tab) => tab.id === 'contactos'));
  assert.ok(!SALES_TABS.some((tab) => tab.id === 'ventas'));
  assert.equal(SALES_TABS[0].id, 'mias');
});

test('Mis ventas: período anterior parejo, meses, cambio, ticket, partes', () => {
  const { current, previous } = periodPair('mes', 0, '2026-12-06');
  assert.deepEqual([current.from, current.to], ['2026-12-01', '2026-12-06']);
  assert.deepEqual([previous.from, previous.to, previous.partial], ['2026-11-01', '2026-11-06', true]);
  const closed = periodPair('mes', 1, '2026-12-06');
  assert.deepEqual([closed.current.from, closed.previous.from, closed.previous.to], ['2026-11-01', '2026-10-01', '2026-10-31']);
  assert.deepEqual(lastMonths('2026-12-06', 3).map((m) => m.key), ['2026-10', '2026-11', '2026-12']);
  assert.deepEqual(delta(120, 100), { pct: 20, diff: 20, dir: 'up' });
  assert.equal(delta(80, 100).dir, 'down');
  assert.equal(delta(50, 0).dir, 'new');
  assert.equal(delta(0, 0).dir, null);
  assert.equal(ticketOf({ usd: 1000, comprobantes: 4 }), 250);
  assert.equal(ticketOf({ usd: 1000, comprobantes: 0 }), 0);
  assert.deepEqual(shareRows({ A: 75, B: 25, C: 0.1 }).map((r) => [r.label, r.pct]), [['A', 75], ['B', 25]]);
  assert.deepEqual(barHeights([50, 100, -5]), [50, 100, 0]);
});

test('Mis ventas: clientes contra el período anterior (nuevos y los que dejaron de comprar)', () => {
  const rows = compareClients([{ key: 'a', cliente: 'A', usd: 100 }, { key: 'b', cliente: 'B', usd: 50 }], [{ key: 'a', cliente: 'A', usd: 200 }, { key: 'c', cliente: 'C', usd: 30 }]);
  assert.deepEqual(rows.map((r) => [r.key, r.prevUsd, r.isNew, r.gone]), [['a', 200, false, false], ['b', 0, true, false], ['c', 30, false, true]]);
});

test('Mis ventas: productos con la regla de Gerencia (NC restan, sin ML, sin impuesto interno, ND no suman)', () => {
  const rows = productsOf([
    { codigo: 'RE-608-1', nombre: 'Resina 1 kg', neto_usd: 100, cantidad: 10, signo: 1, tipo: 'FCA' },
    { codigo: 're-608-1', nombre: 'Resina 1 kg', neto_usd: 20, cantidad: 2, signo: -1, tipo: 'NCA' },
    { codigo: 'X', nombre: 'Otro', neto_usd: 500, cantidad: 1, signo: 1, canal: 'ml' },
    { codigo: 'II', nombre: 'IMPUESTO INTERNO', neto_usd: 30, cantidad: 1, signo: 1, tipo: 'FCA' },
    { codigo: 'Y', nombre: 'Interés', neto_usd: 9, cantidad: 1, signo: 1, tipo: 'NDA' },
  ]);
  assert.deepEqual(rows.map((r) => [r.codigo, r.usd, r.cantidad]), [['RE-608-1', 80, 8]]);
});

test('Clientes: buscar a una persona muestra su empresa con la persona marcada; sumar una persona guarda la empresa', async () => {
  const { Clients } = await loadJsxModule('src/Clients.jsx');
  const saved = [];
  render(React.createElement(Clients, { clients: [ACME], query: 'maría', setQuery: () => {}, onOpenClient: () => {}, onMergeClients: () => {}, onSaveClient: (client) => saved.push(client) }));
  // La revisión arranca en «Por validar»: la empresa sin tipo entra igual.
  assert.ok(document.body.textContent.includes('Acme SA'));
  assert.ok(document.body.textContent.includes('Coincide: María Gómez (Dueña)'));
  assert.ok(document.querySelector('.people-card.is-match'));
  assert.ok(document.querySelector('a[href="mailto:ventas@acme.com"]'));
  fireEvent.click(screen.getByRole('button', { name: /Sumar persona/ }));
  fireEvent.change(screen.getByLabelText('Nombre'), { target: { value: 'Pedro Ruiz' } });
  fireEvent.change(screen.getByLabelText('Rol o cargo'), { target: { value: 'Depósito' } });
  fireEvent.click(document.querySelector('.people-form button[type="submit"]'));
  assert.equal(saved.length, 1);
  assert.ok(saved[0].contacts.some((contact) => contact.name === 'Pedro Ruiz' && contact.role === 'Depósito'));
  assert.equal(saved[0].contacts.length, 3);
});

test('Clientes: quitar una persona pide confirmar y guarda sin ella', async () => {
  const { Clients } = await loadJsxModule('src/Clients.jsx');
  const saved = [];
  render(React.createElement(Clients, { clients: [ACME], query: '', setQuery: () => {}, onOpenClient: () => {}, onMergeClients: () => {}, onSaveClient: (client) => saved.push(client) }));
  fireEvent.click(screen.getByRole('button', { name: /2 personas/ }));
  const quitar = [...document.querySelectorAll('.people-card button')].find((button) => button.textContent.includes('Quitar'));
  fireEvent.click(quitar);
  assert.equal(saved.length, 0);
  fireEvent.click(screen.getByRole('button', { name: 'Sí, quitar' }));
  assert.equal(saved.length, 1);
  assert.equal(saved[0].contacts.length, 1);
});

test('Ventas: sin pestaña «Cargadas a mano»; en Mis ventas está «Subir PDF y registrar venta» y la lista plegada', async () => {
  const mod = await loadJsxModule('src/Sales.jsx');
  const noop = () => {};
  render(React.createElement(mod.default, {
    items: [{ id: 's1', date: new Date().toISOString().slice(0, 10), unit: 'Poliplast', documentType: 'Factura', pointOfSale: '0001', documentNumber: '1', customer: 'Cliente Manual SA', netAmount: 100, currency: 'ARS' }],
    goals: [], businessUnits: [{ id: 'u1', name: 'Poliplast', legalName: 'P', cuit: '', ratePct: 5, invoicePoints: ['0001'] }],
    onSaveGoal: noop, onDeleteGoal: noop, onSaveBusinessUnit: noop, onDeleteBusinessUnit: noop, onSave: noop, onSaveMany: noop, onDelete: noop, onDeleteMany: noop,
    misVentas: React.createElement('div', null, 'TABLERO'),
  }));
  assert.equal(screen.queryByRole('tab', { name: 'Cargadas a mano' }), null);
  assert.ok(screen.getByRole('button', { name: /Subir PDF y registrar venta/ }));
  assert.ok(document.body.textContent.includes('TABLERO'));
  assert.equal(screen.queryByText('Cliente Manual SA'), null);
  fireEvent.click(screen.getByRole('button', { name: /Ventas cargadas a mano · 1/ }));
  assert.ok(screen.getByText('Cliente Manual SA'));
});
