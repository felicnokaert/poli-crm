import "./setup-dom.mjs"; // arma el DOM (jsdom) también si se corre este archivo solo: node --test <archivo>
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { loadJsxModule } from './helpers/load-jsx.mjs';
import { TOURS, addTourStamp, guideHref, shouldAutoShowTour, tourRoleOf, tourStamp, tourSteps, welcomeFor } from '../src/quick-tour.mjs';
import { ROLES } from '../src/poliplast-app-plan.mjs';
import { accessAllows } from '../src/team-access.mjs';

afterEach(cleanup);
const allowsFor = (role) => (module, child = '') => accessAllows({ role, overrides: {} }, module) && (!child || accessAllows({ role, overrides: {} }, module, child));
const ids = (role, opts) => tourSteps(role, allowsFor(role), opts).map((step) => step.id);

test('02/12: cada perfil tiene su guía, de 5 a 8 pasos, solo con lo que ve', () => {
  for (const { id } of ROLES) {
    const steps = tourSteps(id, allowsFor(id));
    assert.ok(steps.length >= 5 && steps.length <= 8, `${id}: ${steps.length} pasos`);
    for (const step of steps) {
      assert.ok(step.text.length <= 95, `${id}/${step.id} tiene que ser de una línea`);
      if (step.module) assert.ok(allowsFor(id)(step.module, step.child || ''), `${id} no ve ${step.module}`);
    }
  }
  assert.deepEqual(ids('expedicion'), ['hola', 'quien', 'entregas', 'etiquetas', 'dosificado', 'conteo', 'ayuda']);
  assert.deepEqual(ids('comercial'), ['hola', 'tareas', 'clientes', 'presupuestos', 'entregas', 'asistente', 'ayuda']);
  // Jefe de depósito: Reclamos (pestaña de Gerencia que trae prendida), sin Compras salvo que se la sumen.
  assert.deepEqual(ids('deposito'), ['hola', 'entregas', 'etiquetas', 'stock', 'reclamos', 'ayuda']);
  assert.ok(ids('administrativo').includes('saldos') && !ids('administrativo').includes('tareas'));
  assert.deepEqual(ids('gerencia').slice(0, 6), ['hola', 'resumen', 'ventas', 'ganancia', 'saldos', 'condiciones']);
  assert.ok(ids('admin').includes('equipo') && ids('admin').includes('datos'));
});

test('el vendedor no ve pasos del depósito y expedición no ve pasos de vender', () => {
  const com = ids('comercial').join(' ');
  assert.doesNotMatch(com, /etiquetas|conteo|dosificado|stock/);
  assert.doesNotMatch(ids('expedicion').join(' '), /clientes|presupuestos|tareas|prospeccion/);
});

test('un paso que necesita algo en pantalla se saltea si no está (asistente, quién sos)', () => {
  assert.ok(!ids('comercial', { hasTarget: () => false }).includes('asistente'));
  assert.ok(!ids('expedicion', { hasTarget: () => false }).includes('quien'));
});

test('jefe de ventas y cuentas sin perfil usan la guía del comercial', () => {
  assert.equal(tourRoleOf('jefe_ventas'), 'comercial');
  assert.equal(tourRoleOf(''), 'comercial');
  assert.equal(tourRoleOf('raro'), 'comercial');
  assert.equal(tourRoleOf('deposito'), 'deposito');
});

test('vuelve a aparecer si cambia el perfil o la versión; se guarda por perfil', () => {
  assert.equal(shouldAutoShowTour('', 'comercial'), true);
  const seen = addTourStamp('', 'comercial');
  assert.equal(shouldAutoShowTour(seen, 'comercial'), false);
  assert.equal(shouldAutoShowTour(seen, 'gerencia'), true);
  const both = addTourStamp(seen, 'gerencia');
  assert.equal(shouldAutoShowTour(both, 'comercial'), false);
  assert.equal(shouldAutoShowTour(`comercial:0`, 'comercial'), true);
  assert.match(tourStamp('jefe_ventas'), /^comercial:\d+$/);
});

test('links a la guía completa con su ancla', () => {
  assert.equal(guideHref('entregas'), '/guia/#entregas');
  assert.equal(guideHref('app:etiquetas'), '/guia-app/#etiquetas');
  assert.equal(guideHref(''), '/guia/');
  assert.equal(guideHref('entregas', { preview: true }), '/guia-app/');
  for (const steps of Object.values(TOURS)) for (const step of steps) assert.ok(guideHref(step.guide).startsWith('/guia'));
});

test('la bienvenida de Inicio cambia por perfil', () => {
  const exp = welcomeFor('expedicion', allowsFor('expedicion'));
  assert.match(exp.intro, /depósito/);
  assert.deepEqual(exp.steps.map((s) => s.go), ['entregas', 'etiquetas', 'dosificado']);
  const com = welcomeFor('comercial', allowsFor('comercial'));
  assert.match(com.intro, /personal/);
  assert.deepEqual(com.steps.map((s) => s.go), ['tasks', 'clients', 'quoter']);
  assert.match(welcomeFor('gerencia', allowsFor('gerencia')).intro, /Gerencia/);
  assert.equal(welcomeFor('comercial', () => false).steps.length, 0);
});

const { QuickTour } = await loadJsxModule('src/QuickTour.jsx');

test('QuickTour: Siguiente, Atrás, Omitir y Escape; señala la entrada del menú', () => {
  const nav = document.createElement('button');
  nav.setAttribute('data-tour', 'nav:entregas');
  nav.textContent = 'Entregas';
  document.body.appendChild(nav);
  const steps = tourSteps('expedicion', allowsFor('expedicion'), { hasTarget: () => true });
  let closed = null;
  render(React.createElement(QuickTour, { steps, name: 'Marcos', roleLabel: 'Expedición', onClose: (done) => { closed = done; } }));
  const dialog = screen.getByRole('dialog');
  assert.equal(dialog.getAttribute('aria-modal'), 'true');
  assert.ok(document.querySelector('.tour-hello').textContent.includes('Marcos'));
  assert.ok(document.querySelector('.tour-count').textContent.includes(`1 de ${steps.length}`));
  fireEvent.click(screen.getByText('Siguiente'));
  fireEvent.click(screen.getByText('Siguiente'));
  assert.equal(document.querySelector('#tour-title').textContent.trim(), 'Entregas');
  assert.ok(document.querySelector('.tour-guide').getAttribute('href').startsWith('/guia-app/#entregas'));
  fireEvent.click(screen.getByText('Atrás'));
  assert.ok(document.querySelector('.tour-count').textContent.includes(`2 de ${steps.length}`));
  fireEvent.keyDown(document, { key: 'Escape' });
  assert.equal(closed, false);
  nav.remove();
});

test('QuickTour: el último paso dice ¡Listo! y cierra como terminado', () => {
  const steps = tourSteps('comercial', allowsFor('comercial'), { hasTarget: () => false });
  let closed = null;
  render(React.createElement(QuickTour, { steps, onClose: (done) => { closed = done; } }));
  for (let i = 1; i < steps.length; i += 1) fireEvent.click(screen.getByText('Siguiente'));
  fireEvent.click(screen.getByText('¡Listo!'));
  assert.equal(closed, true);
});
