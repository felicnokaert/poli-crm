import "./setup-dom.mjs"; // arma el DOM (jsdom) también si se corre este archivo solo: node --test <archivo>
import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { loadJsxModule } from './helpers/load-jsx.mjs';

const { TaskList, nextPriority } = await loadJsxModule('src/Tasks.jsx');

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

test('la prioridad rota Alta → Media → Baja → Alta', () => {
  assert.equal(nextPriority('Alta'), 'Media');
  assert.equal(nextPriority('Media'), 'Baja');
  assert.equal(nextPriority('Baja'), 'Alta');
  assert.equal(nextPriority(undefined), 'Baja');
});

test('tocar la etiqueta de una fila cambia la prioridad de esa tarea', async () => {
  const host = document.createElement('div');
  document.body.append(host);
  const calls = [];
  const root = createRoot(host);
  await act(async () => {
    root.render(React.createElement(TaskList, { items: [{ id: 't1', title: 'Llamar a X', priority: 'Media', dueDate: '2099-01-01' }], onToggle() {}, onOpen() {}, onPriority: (task, priority) => calls.push([task.id, priority]) }));
  });
  const button = host.querySelector('button.priority-toggle');
  assert.ok(button);
  assert.equal(button.textContent, 'Media');
  await act(async () => { button.click(); });
  assert.deepEqual(calls, [['t1', 'Baja']]);
  assert.equal(document.body.textContent.includes('Propuesta'), false);
  await act(async () => { root.unmount(); });
  host.remove();
});

test('Prospección: sin candado (03/12): Felipe siempre; el resto, también administradores, solo con el tilde', async () => {
  const { accessAllows } = await import('../src/team-access.mjs');
  assert.equal(accessAllows({ role: 'admin', owner: true }, 'prospecting'), true, 'Felipe');
  assert.equal(accessAllows({ role: 'admin' }, 'prospecting'), false, 'otro administrador sin tilde');
  assert.equal(accessAllows({ role: 'admin', overrides: { prospecting: true } }, 'prospecting'), true, 'otro administrador con tilde');
  assert.equal(accessAllows({ role: 'comercial', overrides: {} }, 'prospecting'), false, 'comercial sin tilde');
  assert.equal(accessAllows({ overrides: {} }, 'prospecting'), false, 'cuenta sin perfil sin tilde');
  assert.equal(accessAllows({ role: 'comercial', overrides: { prospecting: true } }, 'prospecting'), true, 'comercial con tilde');
  assert.equal(accessAllows({ role: 'comercial', overrides: { prospecting: true } }, 'prospecting', 'Lista'), true, 'con Prospección tildada ve sus pestañas');
});
