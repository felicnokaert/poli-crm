import { test, describe, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { loadJsxModule } from './helpers/load-jsx.mjs';

afterEach(cleanup);

describe('Prospección en 4 pestañas (1/12)', () => {
  test('cada pestaña vieja tiene su grupo y Orden de llamada vive en Hoy', async () => {
    const mod = await loadJsxModule('src/Prospeccion.jsx');
    assert.deepEqual(mod.PROSPECT_GROUPS.map((group) => group.label), ['Hoy', 'Prospectos', 'Mensajes', 'Ajustes']);
    assert.equal(mod.groupOfTab('buscar').key, 'prospectos');
    assert.equal(mod.groupOfTab('salida').key, 'mensajes');
    assert.equal(mod.groupOfTab('nocontactar').key, 'ajustes');
    assert.equal(mod.groupOfTab('cualquiera').key, 'hoy');
  });

  test('sin cuenta entra a Prospectos → Lista; Mensajes y Ajustes muestran sus partes', async () => {
    const mod = await loadJsxModule('src/Prospeccion.jsx');
    function Wrapper() {
      const [state, setState] = React.useState({ clients: [], prospects: [] });
      return React.createElement(mod.Prospeccion, { provinces: {}, data: state, setData: (next) => setState((prev) => (typeof next === 'function' ? next(prev) : next)), userEmail: 'felipe@grupopoliplast.com.ar', onOpenClient: () => {} });
    }
    render(React.createElement(Wrapper));
    assert.equal(screen.getByRole('tab', { name: 'Lista' }).getAttribute('aria-selected'), 'true');
    fireEvent.click(screen.getByRole('tab', { name: 'Mensajes' }));
    assert.ok(screen.getByRole('tab', { name: 'Respuestas rápidas' }));
    assert.ok(screen.getByRole('tab', { name: 'Bandeja de salida' }));
    fireEvent.click(screen.getByRole('tab', { name: 'Ajustes' }));
    assert.ok(screen.getByRole('tab', { name: 'Reglas' }));
    assert.ok(screen.getByRole('tab', { name: 'No contactar' }));
    fireEvent.click(screen.getByRole('tab', { name: 'Hoy' }));
    assert.ok(screen.getByRole('tab', { name: 'Orden de llamada' }));
    assert.ok(screen.getByRole('tab', { name: /Momentos de sorpresa/ }));
  });
});
