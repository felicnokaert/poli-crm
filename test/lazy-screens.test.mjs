import "./setup-dom.mjs"; // arma el DOM (jsdom) también si se corre este archivo solo: node --test <archivo>
import { test } from 'node:test';
import assert from 'node:assert/strict';
import React, { Suspense } from 'react';
import { render, cleanup, act, waitFor } from '@testing-library/react';
import { loadJsxModule } from './helpers/load-jsx.mjs';

const { lazyNamed, preloadScreens } = await loadJsxModule('src/lazy-screens.jsx');
const h = React.createElement;
const Hola = () => h('p', { id: 'pantalla' }, 'Clientes');
const mount = (Screen) => render(h(Suspense, { fallback: h('p', { id: 'cargando' }, 'Cargando…') }, h(Screen)));

// 02/12 (Felipe: «que cada módulo abra en 1 o 2 segundos»): una pantalla ya bajada no muestra la «P» de carga.
test('una pantalla precargada se muestra en el acto, sin el cartel de carga', async () => {
  try {
    let calls = 0;
    const Screen = lazyNamed(async () => { calls += 1; return { Hola }; }, 'Hola');
    await Screen.preload();
    const { container } = mount(Screen);
    assert.ok(container.querySelector('#pantalla'), 'tiene que verse de entrada');
    assert.ok(!container.querySelector('#cargando'));
    assert.equal(calls, 1);
  } finally { cleanup(); }
});

test('sin precarga muestra el cartel de carga y después la pantalla', async () => {
  try {
    const Screen = lazyNamed(async () => ({ Hola }), 'Hola', { preload: false });
    let view;
    await act(async () => { view = mount(Screen); });
    await waitFor(() => assert.ok(view.container.querySelector('#pantalla')), { timeout: 10000 });
    // Al volver a entrar ya no pasa por el cartel.
    view.unmount();
    const again = mount(Screen);
    assert.ok(again.container.querySelector('#pantalla'));
    assert.ok(!again.container.querySelector('#cargando'));
  } finally { cleanup(); }
});

test('si la precarga falla no rompe nada y al abrir se vuelve a pedir', async () => {
  try {
    let calls = 0;
    const Screen = lazyNamed(async () => { calls += 1; if (calls === 1) throw new Error('sin señal'); return { Hola }; }, 'Hola', { retryMs: 1 });
    assert.equal(await Screen.preload(), null);
    let view;
    await act(async () => { view = mount(Screen); });
    await waitFor(() => assert.ok(view.container.querySelector('#pantalla')), { timeout: 10000 });
    assert.equal(calls, 2);
  } finally { cleanup(); }
});

test('si la parte llega vacía dos veces se pide recargar (una sola vez), no queda colgada', async () => {
  let gaveUp = '';
  const Screen = lazyNamed(async () => ({}), 'Hola', { retryMs: 1, preload: false, onGiveUp: (name) => { gaveUp = name; return { default: Hola }; } });
  try {
    let view;
    await act(async () => { view = mount(Screen); });
    await waitFor(() => assert.ok(view.container.querySelector('#pantalla')), { timeout: 10000 });
    assert.equal(gaveUp, 'Hola');
    assert.ok(view.container.querySelector('#pantalla'));
  } finally { cleanup(); }
});

test('2/12 (Diego, durante una publicación): si ya se recargó hace poco, espera y reintenta sola en vez de mostrar el error', async () => {
  const { ESPERAR } = await loadJsxModule('src/lazy-screens.jsx');
  let calls = 0; const decisiones = [];
  const Screen = lazyNamed(async () => { calls += 1; return calls >= 4 ? { Hola } : {}; }, 'Hola', {
    retryMs: 1, esperaMs: 5, esperaTotalMs: 5000, preload: false, // 5 s de margen: con la máquina cargada 4 vueltas de 5 ms pueden pasar de 500 ms
    onGiveUp: (name, opts = {}) => { decisiones.push(opts.despuesDeEsperar ? 'final' : 'primera'); return opts.despuesDeEsperar ? { default: () => null } : ESPERAR; },
  });
  try {
    let view;
    await act(async () => { view = mount(Screen); });
    await waitFor(() => assert.ok(view.container.querySelector('#pantalla')), { timeout: 10000 });
    assert.deepEqual(decisiones, ['primera'], 'no llegó a rendirse');
    assert.ok(view.container.querySelector('#pantalla'), 'la versión nueva entró sola');
  } finally { cleanup(); }
});

test('la precarga baja primero las de uso diario y después las pesadas, de a una', async () => {
  const order = [];
  const make = (label, options) => lazyNamed(async () => { order.push(label); return { Hola }; }, 'Hola', options);
  make('pesada', { preload: false });
  make('diaria');
  await preloadScreens({ laterDelayMs: 0, laterGapMs: 0 });
  assert.ok(order.indexOf('diaria') < order.indexOf('pesada'), order.join(','));
});
