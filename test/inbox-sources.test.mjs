// 11/12 Por revisar con todas las cuentas: empresa (color) + plataforma + tipo, filtros con conteo y «Copiar respuesta».
import "./setup-dom.mjs"; // arma el DOM (jsdom) también si se corre este archivo solo: node --test <archivo>
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { render, cleanup, fireEvent } from '@testing-library/react';
import { loadJsxModule } from './helpers/load-jsx.mjs';
import {
  accountPlatform, colorOf, companiesFor, companyOf, contactName, copyReplyLabel, matchesSource,
  postOf, sourceCounts, sourceLabel, sourceOf, stableColor,
} from '../src/inbox-sources.mjs';
import { whatsappContactKey, groupWhatsAppThreads } from '../src/whatsapp-threads.mjs';
import { normalizeSocialWebhook } from '../lib/social-webhook.mjs';
import { isMissingColumnError, validateChannelDraft } from '../src/channel-admin.mjs';

afterEach(cleanup);

test('sourceOf/sourceLabel: plataforma y tipo por message_type o por el prefijo ig:/fb:', () => {
  assert.equal(sourceLabel({ message_type: 'text', customer_wa_id: '5491100000000' }), 'WhatsApp');
  assert.equal(sourceLabel({ message_type: 'instagram_dm' }), 'Instagram · mensaje');
  assert.equal(sourceLabel({ message_type: 'instagram_comment' }), 'Instagram · comentario');
  assert.equal(sourceLabel({ message_type: 'messenger' }), 'Facebook · mensaje');
  assert.equal(sourceLabel({ message_type: 'facebook_comment' }), 'Facebook · comentario');
  assert.deepEqual(sourceOf({ customer_wa_id: 'ig:123' }), { platform: 'instagram', kind: 'message' });
  assert.deepEqual(sourceOf({ customer_wa_id: 'fb:9', event_id: 'fb:comment:1_2' }), { platform: 'facebook', kind: 'comment' });
});

test('el receptor de Meta y la pantalla hablan igual (Instagram comentario y Messenger)', () => {
  const [comment] = normalizeSocialWebhook({ object: 'instagram', entry: [{ id: '17841400000000000', changes: [{ field: 'comments', value: { id: 'c1', text: 'precio?', from: { id: '55', username: 'cliente' }, media: { id: '1799' } } }] }] });
  assert.equal(sourceLabel(comment), 'Instagram · comentario');
  assert.deepEqual(postOf(comment), { id: '1799', url: '' });
  const [fb] = normalizeSocialWebhook({ object: 'page', entry: [{ id: '100', changes: [{ field: 'feed', value: { item: 'comment', verb: 'add', comment_id: '1_9', post_id: '100_777', message: 'hola', from: { id: '8', name: 'Ana' } } }] }] });
  assert.equal(sourceLabel(fb), 'Facebook · comentario');
  assert.equal(postOf(fb).url, 'https://www.facebook.com/100_777');
  const [dm] = normalizeSocialWebhook({ object: 'page', entry: [{ id: '100', messaging: [{ sender: { id: '8' }, timestamp: 1, message: { mid: 'm1', text: 'hola' } }] }] });
  assert.equal(sourceLabel(dm), 'Facebook · mensaje');
  assert.equal(postOf(dm), null);
});

test('postOf no acepta links ajenos a Facebook o Instagram', () => {
  assert.equal(postOf({ message_type: 'instagram_comment', raw_payload: { media: { id: '1', permalink: 'https://malo.com/x' } } }).url, '');
  assert.equal(postOf({ message_type: 'instagram_comment', raw_payload: { media: { id: '1', permalink: 'https://www.instagram.com/p/abc/' } } }).url, 'https://www.instagram.com/p/abc/');
});

test('comentarios y mensajes de la misma persona van en hilos separados', () => {
  const base = { channel: 'resin-ig', customer_wa_id: 'ig:55', occurred_at: '2026-12-10T10:00:00Z', classification_status: 'pending' };
  assert.notEqual(whatsappContactKey({ ...base, message_type: 'instagram_dm' }), whatsappContactKey({ ...base, message_type: 'instagram_comment' }));
  const threads = groupWhatsAppThreads([
    { ...base, event_id: 'ig:m1', message_type: 'instagram_dm', text_body: 'hola' },
    { ...base, event_id: 'ig:comment:c1', message_type: 'instagram_comment', text_body: 'precio?' },
  ]);
  assert.equal(threads.length, 2);
  // WhatsApp no cambia de clave.
  assert.equal(whatsappContactKey({ channel: 'general', customer_wa_id: '549' }), 'general:549');
});

test('empresa, color estable y plataforma de cada cuenta', () => {
  assert.equal(companyOf('general', {}), 'Grupo Poliplast');
  assert.equal(companyOf('x', { name: 'Instagram Resinplast' }), 'Resinplast');
  assert.equal(companyOf('x', { company: 'RAPYP', name: 'lo que sea' }), 'RAPYP');
  assert.equal(colorOf('x', { color: '#123456' }), '#123456');
  assert.equal(colorOf('a', { company: 'Resinplast' }), colorOf('b', { name: 'Facebook Resinplast' }));
  assert.equal(stableColor('Resinplast'), stableColor('resinplast'));
  assert.equal(accountPlatform({ platform: 'facebook', label: 'Instagram X' }), 'facebook');
  assert.equal(accountPlatform({ label: 'Instagram RAPYP' }), 'instagram');
  assert.equal(accountPlatform({ label: 'Página Imperpur', phone_number_id: '17841400000000000' }), 'instagram');
  assert.equal(accountPlatform({ label: 'WhatsApp General', phone_number_id: '1168807706304960' }), 'whatsapp');
});

test('filtros combinables con conteo que suma lo que se ve', () => {
  const channels = {
    general: { name: 'WhatsApp General' },
    'ig-resin': { name: 'Instagram Resinplast', color: '#aa0000' },
    'fb-resin': { name: 'Facebook Resinplast' },
  };
  const companies = companiesFor(['general', 'ig-resin', 'fb-resin'], channels);
  assert.deepEqual(companies.map((c) => [c.company, c.keys]), [['Grupo Poliplast', ['general']], ['Resinplast', ['ig-resin', 'fb-resin']]]);
  const threads = [
    { channel: 'general', message_type: 'text' },
    { channel: 'ig-resin', message_type: 'instagram_comment' },
    { channel: 'ig-resin', message_type: 'instagram_dm' },
    { channel: 'fb-resin', message_type: 'facebook_comment' },
  ];
  const resin = { keys: companies[1].keys, platform: 'all', kind: 'all' };
  assert.equal(threads.filter((t) => matchesSource(t, { ...resin, kind: 'comment' })).length, 2);
  const counts = sourceCounts(threads, { ...resin, platform: 'instagram' }, companies);
  assert.equal(counts.company.all, 2); // las dos de Instagram
  assert.equal(counts.company['Grupo Poliplast'], 0);
  assert.equal(counts.platform.all, 3);
  assert.equal(counts.platform.facebook, 1);
  assert.equal(counts.kind.comment, 1);
});

test('nombre y botón de copiar neutros fuera de WhatsApp', () => {
  assert.equal(contactName({ customer_wa_id: 'ig:1784123456789' }), 'Usuario de Instagram (…6789)');
  assert.equal(contactName({ customer_name: 'Ana', customer_wa_id: 'fb:1' }), 'Ana');
  assert.equal(copyReplyLabel({ message_type: 'text', customer_wa_id: '549' }), 'Copiar para WhatsApp');
  assert.equal(copyReplyLabel({ message_type: 'messenger' }), 'Copiar respuesta');
});

test('Cuentas conectadas: valida plataforma y empresa, y reconoce la base sin columnas', () => {
  const ok = validateChannelDraft({ label: 'Instagram Resinplast', platform: 'instagram', company: 'Resinplast', phoneNumberId: '17841400000000000', membersText: 'felipe@grupopoliplast.com.ar' });
  assert.deepEqual(ok.errors, []);
  assert.equal(ok.platform, 'instagram');
  assert.equal(ok.company, 'Resinplast');
  const bad = validateChannelDraft({ label: 'Facebook X', platform: 'facebook', phoneNumberId: 'abc' });
  assert.match(bad.errors.join(' '), /página de Facebook/);
  assert.equal(validateChannelDraft({ label: 'X', platform: 'raro' }).platform, 'whatsapp');
  assert.ok(isMissingColumnError({ code: 'PGRST204', message: "Could not find the 'company' column" }));
  assert.ok(!isMissingColumnError({ message: 'permission denied' }));
});

test('Por revisar: chips de empresa y plataforma, filtros y link a la publicación', async () => {
  const { CHANNELS } = await loadJsxModule('src/app-shared.jsx');
  CHANNELS['ig-resin'] = { name: 'Instagram Resinplast', color: '#aa0000', platform: 'instagram' };
  const { WhatsAppInbox } = await loadJsxModule('src/WhatsAppInbox.jsx');
  const now = new Date().toISOString();
  const items = [
    { event_id: 'w1', channel: 'general', customer_wa_id: '5491100000000', customer_name: 'Juan Pérez', message_type: 'text', text_body: 'Hola, precio de espuma', occurred_at: now, classification_status: 'pending', direction: 'inbound' },
    { event_id: 'fb:comment:1_2', channel: 'ig-resin', customer_wa_id: 'fb:9', customer_name: 'Ana', message_type: 'facebook_comment', text_body: 'cuánto sale?', occurred_at: now, classification_status: 'pending', direction: 'inbound', raw_payload: { post_id: '100_777' } },
    { event_id: 'ig:m1', channel: 'ig-resin', customer_wa_id: 'ig:1784000000001234', message_type: 'instagram_dm', text_body: 'info', occurred_at: now, classification_status: 'pending', direction: 'inbound' },
  ];
  const noop = () => {};
  const view = render(React.createElement(WhatsAppInbox, { items, statusEvents: [], clients: [], myChannels: ['general', 'ig-resin'], onClassify: noop, onDraft: noop, onOpen: noop, onArchive: noop, onRestore: noop, onDelete: noop, onExclude: noop }));
  const text = view.container.textContent;
  assert.ok(text.includes('Grupo Poliplast'));
  assert.ok(text.includes('Resinplast'));
  assert.ok(text.includes('Facebook · comentario'));
  assert.ok(text.includes('Instagram · mensaje'));
  assert.ok(text.includes('Usuario de Instagram (…1234)'));
  const link = view.container.querySelector('.post-link a');
  assert.ok(link && link.getAttribute('href') === 'https://www.facebook.com/100_777');
  const rows = () => view.container.querySelectorAll('.inbox-row').length;
  assert.equal(rows(), 3);
  const comments = [...view.container.querySelectorAll('[aria-label="Tipo"] button')].find((b) => b.textContent.startsWith('Comentarios'));
  assert.ok(comments.textContent.includes('1'));
  fireEvent.click(comments);
  assert.equal(rows(), 1);
  const whatsapp = [...view.container.querySelectorAll('[aria-label="Plataforma"] button')].find((b) => b.textContent.startsWith('WhatsApp'));
  fireEvent.click(whatsapp);
  assert.equal(rows(), 0);
  delete CHANNELS['ig-resin'];
});
