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

test('Prospección: solo Felipe (no otros administradores)', async () => {
  const { canSee } = await import('../src/module-access.mjs');
  assert.equal(canSee('felipe@grupopoliplast.com.ar', new Set(), 'prospecting'), true);
  assert.equal(canSee('yuliani@grupopoliplast.com.ar', new Set(), 'prospecting'), false);
  assert.equal(canSee('brenda@grupopoliplast.com.ar', new Set(), 'prospecting'), false);
});
