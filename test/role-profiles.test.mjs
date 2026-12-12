import "./setup-dom.mjs"; // arma el DOM (jsdom) también si se corre este archivo solo: node --test <archivo>
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import { loadJsxModule } from './helpers/load-jsx.mjs';
import { cleanRoleChanges, roleAllows, setRoleChanges } from '../src/poliplast-app-plan.mjs';
import { accessAllows, personMark, resetRole, roleAccess, roleChangesCount, toggleAccess, toggleRoleAccess } from '../src/team-access.mjs';
import { scopeAllows, scopeHasModule } from '../lib/assistant-scope.mjs';
import { roleAccessAdmin } from '../lib/role-access.mjs';

afterEach(() => { cleanup(); setRoleChanges({}); });

const GROUPS = [
  ['Ventas', [['sales', 'Ventas'], ['quoter', 'Presupuestos']]],
  ['Logística', [['stock', 'Stock'], ['etiquetas', 'Etiquetas'], ['conteo', 'Conteo']]],
  ['Administración', [['compras', 'Compras']]],
];

test('Perfiles: el administrador saca y suma módulos a un perfil; lo que vuelve a fábrica se borra solo', () => {
  let changes = toggleRoleAccess({}, 'comercial', 'sales');
  assert.deepEqual(changes, { comercial: { sales: false } });
  assert.equal(accessAllows(roleAccess('comercial', changes), 'sales'), false);
  changes = toggleRoleAccess(changes, 'comercial', 'compras');
  assert.equal(accessAllows(roleAccess('comercial', changes), 'compras'), true);
  changes = toggleRoleAccess(changes, 'comercial', 'sales');
  assert.deepEqual(changes, { comercial: { compras: true } });
  changes = toggleRoleAccess(changes, 'comercial', 'quoter', 'Precios y condiciones');
  assert.equal(accessAllows(roleAccess('comercial', changes), 'quoter', 'Precios y condiciones'), true);
  assert.equal(roleChangesCount(changes, 'comercial'), 2);
  assert.deepEqual(resetRole(changes, 'comercial'), {});
});

test('Perfiles: el Administrador no se edita y lo inválido se descarta', () => {
  assert.deepEqual(cleanRoleChanges({ admin: { sales: false }, inventado: { sales: false }, comercial: { sales: 'no', profile: false, stock: true, 'mal clave': true } }), { comercial: { stock: true } });
  assert.equal(roleAllows('admin', 'sales', { admin: { sales: false } }), true);
});

test('Persona = perfil (fábrica + cambios) + lo suyo a mano', () => {
  setRoleChanges({ comercial: { compras: true, mercadolibre: false } });
  const juan = { email: 'juan@grupopoliplast.com.ar', role: 'comercial', overrides: {} };
  assert.equal(accessAllows(juan, 'compras'), true);
  assert.equal(accessAllows(juan, 'mercadolibre'), false);
  const conMl = toggleAccess(juan, 'mercadolibre');
  assert.deepEqual(conMl.overrides, { mercadolibre: true });
  assert.equal(personMark(conMl, 'mercadolibre'), 'sumado');
  assert.equal(accessAllows(conMl, 'mercadolibre'), true);
  // Volver a tildar lo mismo que el perfil borra la excepción.
  assert.deepEqual(toggleAccess(conMl, 'mercadolibre').overrides, {});
});

test('Conteo (solo expedición): si el perfil lo cambia, manda el perfil', () => {
  const comercial = { role: 'comercial', overrides: {} };
  assert.equal(accessAllows(comercial, 'conteo'), false);
  setRoleChanges({ comercial: { conteo: true }, deposito: { conteo: false } });
  assert.equal(accessAllows(comercial, 'conteo'), true);
  assert.equal(accessAllows({ role: 'deposito', overrides: {} }, 'conteo'), false);
});

test('Servidor: el asistente y Compras respetan los perfiles cambiados', () => {
  const scope = { admin: false, known: true, role: 'comercial', denied: new Set(), granted: new Set(), roleChanges: { comercial: { compras: true, sales: false } } };
  assert.equal(scopeHasModule(scope, 'compras'), true);
  assert.equal(scopeAllows(scope, 'sales'), false);
  assert.equal(scopeHasModule({ ...scope, roleChanges: {} }, 'compras'), false);
});

test('Servidor: solo un administrador guarda, y se guarda limpio', async () => {
  const saved = [];
  const http = async (url, options = {}) => {
    if (options.method === 'POST') { saved.push(JSON.parse(options.body)); return new Response('[]', { status: 201 }); }
    return new Response('[]', { status: 200 });
  };
  const env = { SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'k', VITE_SUPABASE_URL: 'https://x.supabase.co' };
  const deps = (email) => ({ authenticate: async () => ({ id: '1', email }), isAdmin: (who) => who === 'felipe@grupopoliplast.com.ar' });
  const body = { op: 'save', changes: { comercial: { sales: false }, admin: { sales: false } } };
  const no = await roleAccessAdmin({ body }, env, http, deps('juan@grupopoliplast.com.ar'));
  assert.equal(no.status, 403);
  const ok = await roleAccessAdmin({ body }, env, http, deps('felipe@grupopoliplast.com.ar'));
  assert.equal(ok.status, 200);
  assert.deepEqual(ok.body.changes, { comercial: { sales: false } });
  assert.equal(saved.length, 1);
  assert.deepEqual(saved[0][0].detail, { comercial: { sales: false } });
  assert.equal(saved[0][0].key, 'role-access');
});

test('Pantalla Perfiles: tildar cambia el perfil y marca lo que no es de fábrica', async () => {
  const { RoleProfilesWithConfirm: RoleProfiles } = await loadJsxModule('test/fixtures/role-profiles-with-confirm.jsx');
  let last = null;
  const onSave = async (next) => { last = next; return { ok: true }; };
  const { rerender } = render(React.createElement(RoleProfiles, { groups: GROUPS, changes: {}, onSave, people: [{ role: 'comercial' }] }));
  const buttons = screen.getAllByRole('button', { name: 'Qué ve' });
  fireEvent.click(buttons[2]); // Comercial (después de Gerencia y Jefe de ventas)
  assert.equal(screen.getByLabelText('Compras').checked, false);
  fireEvent.click(screen.getByLabelText('Compras'));
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(last, { comercial: { compras: true } });
  rerender(React.createElement(RoleProfiles, { groups: GROUPS, changes: last, onSave, people: [{ role: 'comercial' }] }));
  assert.equal(screen.getByLabelText('Compras').checked, true);
  assert.ok(document.querySelector('.access-mark'));
  assert.ok(screen.getByRole('button', { name: 'Volver a lo de fábrica' }));
});
