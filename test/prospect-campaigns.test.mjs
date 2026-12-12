import test from 'node:test';
import assert from 'node:assert/strict';
import {
  blankCampaign, campaignFunnel, campaignMessage, defaultMessages, dueToday, fillTemplate, markZoneSearched, pickZones, whatsappFor, zonesLeft,
} from '../src/prospect-campaigns.mjs';
import { blankProspect, setProspectState } from '../src/prospect-model.mjs';
import { buildMailSequence, queueSequence } from '../src/mail-sequence.mjs';

const cities = [
  { id: '1', nombre: 'Rosario', prov: '82', pob: 1000000, lat: -32.9, lon: -60.6 },
  { id: '2', nombre: 'Santa Fe', prov: '82', pob: 500000, lat: -31.6, lon: -60.7 },
  { id: '3', nombre: 'Rafaela', prov: '82', pob: 100000, lat: -31.2, lon: -61.5 },
  { id: '4', nombre: 'Córdoba', prov: '14', pob: 1500000, lat: -31.4, lon: -64.2 },
  { id: '5', nombre: 'Pueblito', prov: '82', pob: 3000, lat: -31, lon: -61 },
];

test('zonas: las más pobladas de la provincia, con piso de habitantes', () => {
  assert.deepEqual(pickZones(cities, { prov: '82', top: 2 }).map((z) => z.nombre), ['Rosario', 'Santa Fe']);
  assert.deepEqual(pickZones(cities, { prov: '82', top: 10, minPop: 50000 }).map((z) => z.nombre), ['Rosario', 'Santa Fe', 'Rafaela']);
  assert.equal(pickZones(cities, { top: 1 })[0].nombre, 'Córdoba');
  assert.equal(pickZones(cities, { top: 999 }).length, 5);
});

test('mensajes de fábrica con huecos y relleno sin frases rotas', () => {
  const messages = defaultMessages('Poliuretano');
  assert.match(messages.A.whatsapp, /\{empresa\}/);
  assert.match(messages.B.whatsapp, /\{nombre\}/);
  const filled = fillTemplate('Hola {empresa}, vi que trabajan en {rubro} en {ciudad}. Soy {nombre}.', { company: 'Colchones Sur' }, 'Felipe');
  assert.equal(filled, 'Hola Colchones Sur, vi que trabajan en su rubro. Soy Felipe.');
  assert.equal(fillTemplate('Soy {nombre}', {}, ''), 'Soy [tu nombre]');
});

test('cada prospecto recibe su versión y el texto editado de la campaña', () => {
  const campaign = blankCampaign({ family: 'Poliuretano', messages: { A: { whatsapp: 'A para {empresa}' }, B: { whatsapp: 'B para {empresa} en {ciudad}' } } }, { id: 'c1' });
  const a = campaignMessage(campaign, { id: 'x', variant: 'A', company: 'Uno' }, 'Felipe');
  const b = campaignMessage(campaign, { id: 'y', variant: 'B', company: 'Dos', city: 'Rosario' }, 'Felipe');
  assert.equal(a.whatsapp, 'A para Uno');
  assert.equal(b.whatsapp, 'B para Dos en Rosario');
  assert.ok(a.subject.length > 0, 'el asunto sale del de fábrica si no se editó');
});

test('WhatsApp solo con celular', () => {
  assert.match(whatsappFor('0341 15 555-1234', 'hola'), /^https:\/\/wa\.me\/5493415551234\?text=hola$/);
  assert.equal(whatsappFor('0341 455-1234', 'hola'), '');
});

const P = (fields) => blankProspect({ campaignId: 'c1', family: 'Poliuretano', ...fields });

test('para hoy: primer contacto (celular primero), siguiente toque y cerrar tras los 5 toques', () => {
  const campaign = { id: 'c1' };
  const fijo = P({ id: 'f', company: 'Fijo', phone: '0341 455-1234' });
  const cel = P({ id: 'c', company: 'Cel', phone: '0341 15 555-1234' });
  const sinDatos = P({ id: 's', company: 'Sin datos' });
  const otro = blankProspect({ id: 'o', company: 'Otra campaña', phone: '0341 15 555-9999', campaignId: 'c2' });
  const insistir = setProspectState(P({ id: 'i', company: 'Insistir', phone: '0341 15 555-0000' }), 'Contactado', '', '2026-12-05T12:00:00Z');
  let cerrar = P({ id: 'z', company: 'Cerrar' });
  for (const at of ['2026-11-10', '2026-11-13', '2026-11-17', '2026-11-22', '2026-11-28']) cerrar = setProspectState(cerrar, 'Contactado', 'Seguimiento', `${at}T12:00:00Z`);
  const reciente = setProspectState(P({ id: 'r', company: 'Reciente' }), 'Contactado', '', '2026-12-09T12:00:00Z');
  const due = dueToday(campaign, [fijo, cel, sinDatos, otro, insistir, cerrar, reciente], { today: '2026-12-10' });
  assert.deepEqual(due.first.map((p) => p.id), ['c', 'f']);
  assert.deepEqual(due.insist.map((p) => p.id), ['i']);
  assert.equal(due.insist[0].touch.n, 2, 'al tercer día le toca el toque 2 (caso o prueba)');
  assert.deepEqual(due.close.map((p) => p.id), ['z']);
});

test('no contactar: no aparece en Para hoy', () => {
  const cel = P({ id: 'c', company: 'Cel', phone: '0341 15 555-1234' });
  const due = dueToday({ id: 'c1' }, [cel], { today: '2026-12-10', blocked: [{ kind: 'telefono', value: '55551234', at: '2026-12-01' }] });
  assert.equal(due.first.length, 0);
});

test('embudo: contactados, respondieron, interés, reuniones y A contra B', () => {
  const rows = [
    P({ id: 'a1', variant: 'A', phone: '0341 15 555-0001' }),
    setProspectState(P({ id: 'a2', variant: 'A' }), 'Contactado', '', '2026-12-01T12:00:00Z'),
    setProspectState(P({ id: 'a3', variant: 'A' }), 'Con interés', 'Reunión agendada', '2026-12-02T12:00:00Z'),
    setProspectState(P({ id: 'b1', variant: 'B' }), 'Sin interés', 'Precio', '2026-12-02T12:00:00Z'),
    setProspectState(P({ id: 'b2', variant: 'B' }), 'Sin interés', 'No respondió', '2026-12-02T12:00:00Z'),
    P({ id: 'comp', competitor: true }),
  ];
  const funnel = campaignFunnel({ id: 'c1' }, rows);
  assert.equal(funnel.total.found, 5);
  assert.equal(funnel.total.contacted, 4);
  assert.equal(funnel.total.answered, 2);
  assert.equal(funnel.total.interested, 1);
  assert.equal(funnel.total.meetings, 1);
  assert.equal(funnel.total.answerRate, 50);
  assert.equal(funnel.variants.A.meetings, 1);
  assert.equal(funnel.variants.B.answered, 1);
  assert.deepEqual(funnel.reasons, [['Precio', 1], ['No respondió', 1]]);
  assert.equal(funnel.winner, '', 'con pocos contactados no se elige ganadora');
});

test('zonas buscadas y las que faltan (las que fallaron se reintentan)', () => {
  let campaign = blankCampaign({ zones: pickZones(cities, { prov: '82', top: 3 }) }, { id: 'c1' });
  assert.equal(zonesLeft(campaign).length, 3);
  campaign = markZoneSearched(campaign, '1', { found: 12 });
  campaign = markZoneSearched(campaign, '2', { error: 'No respondió el servidor' });
  assert.deepEqual(zonesLeft(campaign).map((z) => z.id), ['2', '3']);
});

test('mails de la campaña: el primero lleva el texto del segmento y sigue la secuencia de 3', () => {
  const prospect = P({ id: 'm', company: 'Con mail', email: 'compras@ejemplo.com' });
  const mails = buildMailSequence(prospect, { sender: 'Felipe', first: { subject: 'Asunto propio', body: 'Hola, texto propio.\n\nQuedo atento.\nFelipe' } });
  assert.equal(mails[0].subject, 'Asunto propio');
  assert.match(mails[0].body, /^Hola, texto propio\./);
  assert.match(mails[0].body, /BAJA/);
  assert.equal(mails[1].subject, 'Re: Asunto propio');
  const { added } = queueSequence([], prospect, { sender: 'Felipe', first: { subject: 'S', body: 'B' } });
  assert.equal(added, 3);
});
