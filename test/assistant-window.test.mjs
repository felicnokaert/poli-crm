import "./setup-dom.mjs"; // arma el DOM (jsdom) también si se corre este archivo solo: node --test <archivo>
import { test } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { loadJsxModule } from './helpers/load-jsx.mjs';

const { AssistantWindow } = await loadJsxModule('src/AssistantWindow.jsx');

const STANDARD = 'Hola AAA Para una pintada de protección se calculan 200 gramos x M2. En el caso de querer lograr un revestimiento epoxi de 1mm de espesor se calcula 1 kilo x M2. Saludos Brenda';
// Supabase falso: cada consulta encadenada termina devolviendo las filas de su tabla.
function fakeSupabase(tables = {}) {
  const chain = (rows) => {
    const query = { then: (resolve, reject) => Promise.resolve({ data: rows, count: 0, error: null }).then(resolve, reject) };
    for (const method of ['select', 'eq', 'neq', 'limit', 'order', 'insert', 'update', 'delete']) query[method] = () => query;
    return query;
  };
  return {
    from: (table) => chain(tables[table] || []),
    rpc: () => Promise.resolve({ data: [1, 2, 3].map((id) => ({ kind: 'pregunta', id: String(id), title: 'Resina epoxi', body: `Pregunta: cuanto rinde\nRespuesta: ${STANDARD}` })), error: null }),
    auth: { getSession: async () => ({ data: { session: { access_token: 't' } } }) },
  };
}

test('muestra la respuesta del equipo arriba y se puede copiar', async () => {
  try {
    render(React.createElement(AssistantWindow, { supabase: fakeSupabase(), onClose: () => {} }));
    fireEvent.change(screen.getByLabelText('Preguntale a Poli'), { target: { value: 'cuanto rinde la epoxi' } });
    await waitFor(() => screen.getByText(/Así lo respondemos en Mercado Libre · 3 de 3/));
    assert.ok(screen.getByText(/se calcula 1 kilo x M2/));
    assert.ok(screen.getAllByText('Copiar').length >= 1);
  } finally { cleanup(); }
});

test('Felipe le enseña una respuesta y queda primera; el equipo vota', async () => {
  try {
    const inserted = [];
    const supabase = fakeSupabase({ assistant_knowledge: [{ id: 'k1', question: '¿Cuánto rinde?', product: 'Easy Spray', answer: 'Cada envase rinde 2 m² en 2 cm de espesor.' }] });
    const from = supabase.from;
    supabase.from = (table) => {
      const query = from(table);
      query.insert = (row) => { inserted.push({ table, row }); return query; };
      return query;
    };
    render(React.createElement(AssistantWindow, { supabase, isAdmin: true, onClose: () => {} }));
    fireEvent.change(screen.getByLabelText('Preguntale a Poli'), { target: { value: 'cuanto rinde el easy spray' } });
    await waitFor(() => screen.getByText('Cada envase rinde 2 m² en 2 cm de espesor.'));
    assert.ok(screen.getByText(/Validada por Felipe/));
    fireEvent.click(screen.getByLabelText('No me sirvió'));
    await waitFor(() => screen.getByLabelText('Enseñarle al asistente'));
    assert.equal(inserted[0].table, 'assistant_feedback');
    assert.equal(inserted[0].row.vote, -1);
  } finally { cleanup(); }
});
