import "./setup-dom.mjs"; // arma el DOM (jsdom) también si se corre este archivo solo: node --test <archivo>
import { test, describe, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { loadJsxModule } from './helpers/load-jsx.mjs';

afterEach(cleanup);

describe('Prospección en 2 botones (11/12)', () => {
  test('Prospectos (Para trabajar, Buscar empresas) y Mensajes; ya no hay Ajustes ni Buscar con IA', async () => {
    const mod = await loadJsxModule('src/Prospeccion.jsx');
    assert.deepEqual(mod.PROSPECT_GROUPS.map((group) => group.label), ['Prospectos', 'Mensajes']);
    assert.deepEqual(mod.PROSPECT_GROUPS[0].tabs.map(([, label]) => label), ['Para trabajar', 'Buscar empresas']);
    assert.equal(mod.groupOfTab('salida').key, 'mensajes');
    assert.equal(mod.groupOfTab('cualquiera').key, 'prospectos');
  });

  test('sin cuenta entra a Para trabajar → Todos; Lo de hoy muestra las colas; Limpiar y No contactar se abren ahí mismo', async () => {
    const mod = await loadJsxModule('src/Prospeccion.jsx');
    function Wrapper() {
      const [state, setState] = React.useState({ clients: [], prospects: [{ id: 'p1', company: 'Corralón Uno', family: 'Penosil', rubro: 'corralón', phone: '+54 9 11 5555-0001', state: 'No contactado' }] });
      return React.createElement(mod.Prospeccion, { provinces: {}, data: state, setData: (next) => setState((prev) => (typeof next === 'function' ? next(prev) : next)), userEmail: 'felipe@grupopoliplast.com.ar', onOpenClient: () => {} });
    }
    render(React.createElement(Wrapper));
    assert.equal(screen.getByRole('tab', { name: 'Para trabajar' }).getAttribute('aria-selected'), 'true');
    assert.equal(screen.getByRole('button', { name: /Todos los prospectos/ }).getAttribute('aria-pressed'), 'true');
    assert.equal(screen.queryByRole('tab', { name: 'Ajustes' }), null);
    fireEvent.change(screen.getByLabelText('Tipo de teléfono'), { target: { value: 'fijo' } });
    fireEvent.change(screen.getByLabelText('Ver la lista como'), { target: { value: 'planilla' } });
    assert.ok(screen.getByText('No hay prospectos con ese filtro.'));
    fireEvent.click(screen.getByRole('button', { name: 'Limpiar y actualizar todo' }));
    assert.ok(screen.getByText(/Vista previa: todavía no cambió nada/));
    fireEvent.click(screen.getByRole('button', { name: /^No contactar/ }));
    assert.ok(screen.getByRole('heading', { name: /No contactar/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Lo de hoy' }));
    assert.ok(screen.getByRole('tab', { name: 'Orden de llamada' }));
    fireEvent.click(screen.getByRole('tab', { name: 'Mensajes' }));
    assert.ok(screen.getByRole('tab', { name: 'Respuestas rápidas' }));
    assert.ok(screen.getByRole('tab', { name: 'Bandeja de salida' }));
  });
});
