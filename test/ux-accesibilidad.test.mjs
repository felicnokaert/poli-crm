// 1/12 · Revisión de UX: ventanas accesibles, errores en castellano, fechas para personas y menú sin botones anidados.
import "./setup-dom.mjs"; // arma el DOM (jsdom) también si se corre este archivo solo: node --test <archivo>
import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { render, fireEvent, cleanup } from '@testing-library/react';
import { friendlyError, withTimeout, NO_CONNECTION } from '../src/friendly-error.mjs';
import { dayMonth, monthLabel, weeksLabel, decimal } from '../src/human-format.mjs';
import { nextFocus } from '../src/use-dialog-focus.js';
import { loadJsxModule } from './helpers/load-jsx.mjs';

test('errores de red en castellano, sin «Failed to fetch»', () => {
  assert.equal(friendlyError('Failed to fetch'), NO_CONNECTION);
  assert.equal(friendlyError('TypeError: NetworkError when attempting to fetch resource.'), NO_CONNECTION);
  assert.match(friendlyError('No se pudo leer la app de conteo (Failed to fetch).'), /^No se pudo leer la app de conteo: no hay conexión/);
  assert.match(friendlyError('timeout'), /señal está débil/);
  assert.equal(friendlyError('El SKU ya existe.'), 'El SKU ya existe.');
  assert.doesNotMatch(friendlyError('Load failed'), /Load failed/);
});

test('withTimeout corta una espera larga y deja pasar la rápida', async () => {
  assert.equal(await withTimeout(Promise.resolve(3), 50), 3);
  await assert.rejects(withTimeout(new Promise(() => {}), 20), /timeout/);
});

test('fechas y números para personas', () => {
  assert.equal(dayMonth('2026-11-30'), '30/11');
  assert.equal(dayMonth('2026-11-30', true), '30/11/2026');
  assert.equal(monthLabel('2026-12'), 'Diciembre 2026');
  assert.equal(weeksLabel(0.1), 'menos de 1 semana');
  assert.equal(weeksLabel(1), '1 semana');
  assert.equal(weeksLabel(2.5), '2,5 semanas');
  assert.equal(weeksLabel(null), '—');
  assert.equal(decimal(1.25, 2), '1,25');
});

test('el foco da la vuelta dentro de la ventana con Tab y Mayús+Tab', () => {
  const [a, b, c] = ['a', 'b', 'c'];
  assert.equal(nextFocus([a, b, c], c, false), a);
  assert.equal(nextFocus([a, b, c], a, true), c);
  assert.equal(nextFocus([a, b, c], b, false), null);
  assert.equal(nextFocus([a, b, c], 'afuera', false), a);
});

test('iniciales del perfil sin paréntesis ni signos', async () => {
  const { profileInitials } = await loadJsxModule('src/app-shared.jsx');
  assert.equal(profileInitials('Felipe (prueba)'), 'FE');
  assert.equal(profileInitials('Juan Pérez'), 'JP');
  assert.equal(profileInitials('felipe@grupopoliplast.com.ar'), 'FE');
});

test('Guía y atajos es una ventana de diálogo con el foco adentro', async () => {
  const { ShortcutsHelp } = await loadJsxModule('src/ShortcutsHelp.jsx');
  render(React.createElement(ShortcutsHelp, { onClose: () => {} }));
  const dialog = document.querySelector('[role="dialog"]');
  assert.ok(dialog);
  assert.equal(dialog.getAttribute('aria-modal'), 'true');
  assert.ok(dialog.getAttribute('aria-labelledby'));
  assert.ok(dialog.contains(document.activeElement), 'el foco tiene que quedar dentro de la ventana');
  cleanup();
});

test('menú lateral: la estrella es un botón aparte (no hay botones dentro de botones) y la pantalla activa tiene aria-current', async () => {
  const { AppSidebar } = await loadJsxModule('src/AppSidebar.jsx');
  render(React.createElement(AppSidebar, { view: 'tasks', onSelect: () => {}, collapsedNavGroups: [], setCollapsedNavGroups: () => {}, narrowScreen: false, overdueTaskCount: 0, inboxSignalCount: 0 }));
  assert.equal(document.querySelectorAll('button button, button [role="button"]').length, 0);
  const current = document.querySelector('.sidebar nav [aria-current="page"]');
  assert.ok(current);
  assert.ok(document.querySelector('.nav-pin[aria-label]'));
  const titles = [...document.querySelectorAll('.nav-group-title')];
  assert.ok(titles.length > 0 && titles.every((title) => title.hasAttribute('aria-expanded')));
  cleanup();
});

test('menú del celular: al abrirlo el foco entra en la ventana', async () => {
  const { AppSidebar } = await loadJsxModule('src/AppSidebar.jsx');
  render(React.createElement(AppSidebar, { view: 'dashboard', onSelect: () => {}, collapsedNavGroups: [], setCollapsedNavGroups: () => {}, narrowScreen: true, overdueTaskCount: 0, inboxSignalCount: 0 }));
  fireEvent.click([...document.querySelectorAll('.mobile-tabbar button')].pop());
  const sheet = document.querySelector('.mobile-sheet[role="dialog"]');
  assert.ok(sheet);
  assert.ok(sheet.contains(document.activeElement));
  assert.equal([...sheet.querySelectorAll('h3')].filter((h) => !h.nextElementSibling?.children.length).length, 0, 'sin grupos vacíos');
  cleanup();
});

test('aviso sin conexión único y error en rojo con rol de alerta', async () => {
  const { OfflineNotice, ErrorNotice } = await loadJsxModule('src/StateNotice.jsx');
  render(React.createElement(OfflineNotice, { what: 'Compras' }));
  assert.match(document.body.textContent, /Compras necesita conexión/);
  cleanup();
  render(React.createElement(ErrorNotice, { error: 'No se pudo leer la app de conteo (Failed to fetch).' }));
  const alert = document.querySelector('[role="alert"].is-error');
  assert.ok(alert);
  assert.doesNotMatch(alert.textContent, /Failed to fetch/);
  cleanup();
});
