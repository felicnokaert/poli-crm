import "./setup-dom.mjs"; // arma el DOM (jsdom) también si se corre este archivo solo: node --test <archivo>
import { test } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { loadJsxModule } from './helpers/load-jsx.mjs';

const { AssistantButton } = await loadJsxModule('src/AssistantButton.jsx');

test('el botón del asistente abre la ventana con sugerencias y se cierra con Escape', async () => {
  try {
    render(React.createElement(AssistantButton, { supabase: null, clients: [] }));
    fireEvent.click(screen.getByLabelText('Abrir Poli'));
    await waitFor(() => screen.getByRole('dialog', { name: 'Poli' }));
    await waitFor(() => screen.getByLabelText('Preguntale a Poli'));
    fireEvent.click(screen.getByText('¿cuánto rinde el Easyspray?'));
    assert.equal(screen.getByLabelText('Preguntale a Poli').value, '¿cuánto rinde el Easyspray?');
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => screen.getByLabelText('Abrir Poli'));
  } finally { cleanup(); }
});
