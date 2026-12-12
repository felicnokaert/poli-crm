// Prospección → Campañas (pantalla): crear una campaña, buscar zona por zona y anotar resultados.
import "./setup-dom.mjs"; // arma el DOM (jsdom) también si se corre este archivo solo: node --test <archivo>
import { test } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { render, waitFor, cleanup, fireEvent } from '@testing-library/react';
import { loadJsxModule } from './helpers/load-jsx.mjs';
import { blankProspect } from '../src/prospect-model.mjs';

const { ProspectCampaigns } = await loadJsxModule('src/ProspectCampaigns.jsx');

const cities = [
  { id: '1', nombre: 'Rosario', prov: '82', pob: 1000000, lat: -32.9, lon: -60.6 },
  { id: '2', nombre: 'Santa Fe', prov: '82', pob: 500000, lat: -31.6, lon: -60.7 },
];

function Harness({ searchZone, marks }) {
  const [campaigns, setCampaigns] = React.useState([]);
  const [prospects, setProspects] = React.useState([]);
  const save = (c) => setCampaigns((list) => (list.some((x) => x.id === c.id) ? list.map((x) => (x.id === c.id ? c : x)) : [...list, c]));
  const search = async (args) => {
    const result = await searchZone(args);
    setProspects((list) => [...list, blankProspect({ id: `p-${args.zone.id}`, company: `Colchonería ${args.zone.nombre}`, phone: '0341 15 555-1234', city: args.zone.nombre, campaignId: args.campaignId, family: args.family })]);
    return result;
  };
  return React.createElement(ProspectCampaigns, { campaigns, prospects, cities, provinces: { 82: 'Santa Fe' }, senderName: 'Felipe', onSave: save, onDelete: () => {}, searchZone: search, onMark: (...args) => marks.push(args), onBlock: () => {}, onArmMails: () => '' });
}

test('crear campaña, buscar en las zonas y anotar un contacto', async () => {
  const calls = []; const marks = [];
  const view = render(React.createElement(Harness, { marks, searchZone: async (args) => { calls.push(args.zone.nombre); return { ok: true, found: 1 }; } }));
  fireEvent.click(view.getByText('Nueva campaña'));
  fireEvent.change(view.container.querySelector('.campaign-grid select:nth-of-type(1)') || view.container.querySelector('select'), { target: { value: 'Poliuretano' } });
  fireEvent.click(view.getByText('Crear campaña'));
  await waitFor(() => assert.ok(view.container.querySelector('.campaign-funnel')));
  fireEvent.click(view.container.querySelector('.campaign-actions .primary'));
  await waitFor(() => assert.equal(calls.length, 2));
  await waitFor(() => assert.ok(view.container.querySelector('a[href^="https://wa.me/5493415551234?text="]')));
  const contacted = [...view.container.querySelectorAll('button')].find((b) => b.textContent === 'Ya lo contacté');
  fireEvent.click(contacted);
  assert.equal(marks[0][1], 'Contactado');
  cleanup();
});
