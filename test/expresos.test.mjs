// 06/12: Depósito → Stock → Expresos (src/Expresos.jsx, src/expresos.mjs). Misma fuente que Entregas.
import "./setup-dom.mjs"; // arma el DOM (jsdom) también si se corre este archivo solo: node --test <archivo>
import test from 'node:test';
import assert from 'node:assert/strict';
import { armarExpresos, fechaCorta, filtrarExpresos, mapaLink, puedeEditarExpresos, resumenDespachos, telLink, webLink, whatsappDe, zonasDeFicha, zonasDeTexto, zonasDisponibles } from '../src/expresos.mjs';
import { accessAllows } from '../src/team-access.mjs';
import { loadJsxModule } from './helpers/load-jsx.mjs';

const { SECTION_TABS, MENU_PARENT } = await loadJsxModule('src/AppSidebar.jsx');

test('zonas leídas del texto de las sucursales', () => {
  assert.deepEqual(zonasDeTexto('Av. Pellegrini 1200, Rosario, Santa Fe'), ['Santa Fe']);
  assert.deepEqual(zonasDeTexto('Magdalena 962, Villa Domínico'), ['GBA']);
  assert.deepEqual(zonasDeFicha({ sucursales: [{ nombre: 'Centro', direccion: 'Av. Corrientes 1000, CABA' }] }), ['CABA']);
  assert.deepEqual(zonasDeTexto('Neuquén capital'), ['Neuquén']);
  assert.deepEqual(zonasDeTexto(''), []);
  assert.deepEqual(zonasDeFicha({ sucursales: [{ nombre: 'Centro', direccion: 'Bv. San Juan 50, Córdoba' }, { nombre: 'Mar del Plata', direccion: '' }] }).sort(), ['Buenos Aires', 'Córdoba'].sort());
});

test('teléfono, WhatsApp solo para celulares, mapa y web', () => {
  assert.equal(telLink('+54 9 11 5262-7555'), 'tel:+5491152627555');
  assert.equal(telLink('011 4222-1234'), 'tel:01142221234');
  assert.equal(telLink('abc'), '');
  assert.equal(whatsappDe('+54 9 11 5262-7555'), 'https://wa.me/5491152627555');
  assert.equal(whatsappDe('011 4222-1234'), '', 'un fijo no tiene WhatsApp');
  assert.equal(whatsappDe('Cel 11 5262 7555'), 'https://wa.me/5491152627555');
  assert.match(mapaLink('Pellegrini 1200, Rosario', 'Via Cargo'), /google\.com\/maps\/search\/\?api=1&query=Via%20Cargo%20Pellegrini/);
  assert.equal(mapaLink(''), '');
  assert.equal(webLink('www.viacargo.com.ar'), 'https://www.viacargo.com.ar');
  assert.equal(webLink('http://x.com'), 'http://x.com');
});

test('despachos de 30 días y último despacho por expreso', () => {
  const hoy = new Date('2026-12-06T12:00:00Z');
  const r = resumenDespachos([
    { expreso_id: 'a', estado: 'despachado', fecha_despacho: '2026-12-01' },
    { expreso_id: 'a', estado: 'entregado', fecha_despacho: '2026-11-20' },
    { expreso_id: 'a', estado: 'entregado', fecha_despacho: '2026-09-01' },
    { expreso_id: 'a', estado: 'cancelado', fecha_despacho: '2026-12-05' },
    { expreso_id: 'b', estado: 'impreso', fecha_despacho: null },
  ], { hoy });
  assert.deepEqual(r.get('a'), { ultimos30: 2, ultimo: '2026-12-01' });
  assert.equal(r.has('b'), false);
  assert.equal(fechaCorta('2026-12-01'), '01/12/2026');
});

test('lista: sin «Otro» ni «Retira el cliente», filtros y orden', () => {
  const expresos = [
    { id: 'a', nombre: 'Via Cargo', activo: true, orden: 1 },
    { id: 'b', nombre: 'OCA', activo: true, orden: 2 },
    { id: 'c', nombre: 'Viejo', activo: false, orden: 3 },
    { id: 'o', nombre: 'Otro', activo: true, orden: 4 },
    { id: 'r', nombre: 'Retira el cliente', activo: true, orden: 5 },
  ];
  const fichas = new Map([['a', { expreso_id: 'a', telefono: '11 4444 5555', sucursales: [{ nombre: 'Rosario', direccion: 'Pellegrini 1, Rosario' }] }]]);
  const lista = armarExpresos(expresos, fichas, new Map([['b', { ultimos30: 5, ultimo: '2026-12-01' }]]));
  assert.deepEqual(lista.map((e) => e.id), ['a', 'b', 'c']);
  assert.deepEqual(filtrarExpresos(lista).map((e) => e.id), ['b', 'a'], 'activos, el que más salió primero');
  assert.deepEqual(filtrarExpresos(lista, { soloActivos: false }).map((e) => e.id), ['b', 'a', 'c']);
  assert.deepEqual(filtrarExpresos(lista, { zona: 'Santa Fe' }).map((e) => e.id), ['a']);
  assert.deepEqual(filtrarExpresos(lista, { texto: 'rosario' }).map((e) => e.id), ['a']);
  assert.deepEqual(filtrarExpresos(lista, { texto: '4444' }).map((e) => e.id), ['a']);
  assert.deepEqual(zonasDisponibles(lista), ['Santa Fe']);
  assert.equal(lista.find((e) => e.id === 'b').conDatos, false);
});

test('edita la oficina; Expedición solo mira', () => {
  assert.equal(puedeEditarExpresos({ role: 'deposito', email: 'diegoraul@grupopoliplast.com.ar' }), true);
  assert.equal(puedeEditarExpresos({ role: 'expedicion', email: 'x@grupopoliplast.com.ar' }), false);
  assert.equal(puedeEditarExpresos({ role: 'admin', email: 'expedicion@grupopoliplast.com.ar' }), false);
});

test('quién ve la pestaña Expresos y dónde está', () => {
  for (const role of ['admin', 'gerencia', 'administrativo', 'deposito', 'expedicion']) assert.equal(accessAllows({ role }, 'expresos'), true, role);
  for (const role of ['comercial', 'jefe_ventas']) assert.equal(accessAllows({ role }, 'expresos'), false, role);
  assert.equal(accessAllows({}, 'expresos'), false, 'una cuenta sin perfil no la ve (módulo nuevo)');
  assert.ok(SECTION_TABS.stock.some(([id]) => id === 'expresos'));
  assert.equal(MENU_PARENT.expresos, 'stock');
});

test('la pantalla muestra la tarjeta con llamar, WhatsApp, mapa y lo despachado; Expedición sin «Editar ficha»', async () => {
  const React = (await import('react')).default;
  const { render, cleanup, waitFor } = await import('@testing-library/react');
  const { Expresos } = await loadJsxModule('src/Expresos.jsx');
  sessionStorage.clear();
  const hoy = new Date().toISOString().slice(0, 10);
  const tablas = {
    entregas_expresos: [{ id: 'a', nombre: 'Via Cargo', activo: true, orden: 1 }],
    expreso_fichas: [{ expreso_id: 'a', telefono: '+54 9 11 5262-7555', horario: 'Lun a vie 8 a 17', sucursales: [{ nombre: 'Rosario', direccion: 'Pellegrini 1, Rosario, Santa Fe', horario: '', telefono: '' }], notas: '' }],
    entregas_pedidos: [{ expreso_id: 'a', estado: 'despachado', fecha_despacho: hoy }],
  };
  const q = (name) => { const r = { data: tablas[name], error: null }; const c = { select: () => c, order: () => c, not: () => c, gte: () => c, in: () => c, limit: () => c, then: (ok, ko) => Promise.resolve(r).then(ok, ko) }; return c; };
  const supabase = { from: q };
  const view = render(React.createElement(Expresos, { supabase, canEdit: false }));
  await waitFor(() => assert.ok(view.container.querySelector('.expresos-card')));
  const text = view.container.textContent;
  assert.match(text, /Via Cargo/);
  assert.match(text, /1 pedido salió en 30 días/);
  assert.ok(view.container.querySelector('a[href="tel:+5491152627555"]'));
  assert.ok(view.container.querySelector('a[href="https://wa.me/5491152627555"]'));
  assert.ok(view.container.querySelector('a[href*="google.com/maps"]'));
  assert.ok(!view.container.querySelector('.expresos-head button'), 'sin permiso no hay «Editar ficha»');
  assert.match(text, /Solo para mirar/);
  cleanup();
});
