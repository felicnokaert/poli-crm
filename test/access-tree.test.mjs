import "./setup-dom.mjs"; // arma el DOM (jsdom) también si se corre este archivo solo: node --test <archivo>
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import { loadJsxModule } from './helpers/load-jsx.mjs';
import { moduleTree } from '../src/team-access.mjs';

afterEach(cleanup);

const GROUPS = [
  ['Inicio', [['dashboard', 'Inicio']]],
  ['Ventas', [['sales', 'Ventas'], ['inbox', 'Por revisar']]],
  ['Logística', [['entregas', 'Entregas'], ['etiquetas', 'Etiquetas'], ['conteo', 'Conteo'], ['dosificado', 'Dosificado']]],
  ['Administración', [['recibos', 'Recibos'], ['facturacion', 'Facturación'], ['compras', 'Compras']]],
  ['Configuración', [['plan', 'Cómo queda la app'], ['team', 'Equipo y cuentas'], ['profile', 'Perfil'], ['settings', 'Datos y conexiones']]],
];

test('Qué ve: por familia, con los módulos nuevos y todos sus submódulos; sin los de solo administradores', () => {
  const tree = moduleTree(GROUPS);
  assert.deepEqual(tree.map(([group]) => group), ['Inicio', 'Ventas', 'Logística', 'Administración', 'Configuración']);
  const ids = tree.flatMap(([, items]) => items.map((item) => item.id));
  for (const id of ['compras', 'recibos', 'facturacion', 'etiquetas', 'conteo', 'dosificado', 'settings']) assert.ok(ids.includes(id), id);
  for (const id of ['inbox', 'plan', 'team', 'profile']) assert.ok(!ids.includes(id), id);
  const byId = Object.fromEntries(tree.flatMap(([, items]) => items).map((item) => [item.id, item]));
  assert.ok(byId.etiquetas.children.includes('Productividad del equipo'));
  assert.ok(byId.entregas.children.includes('Entregas parciales'));
  assert.deepEqual(byId.compras.children, ['Compras (comprobantes)', 'Proveedores', 'Qué comprar', 'Subir comprobante de compra (IA)', 'Comparar', 'Buscar nuevos', 'Importación'], 'Qué se termina pasó a Stock (30/11); 11/12: 4 pestañas (Órdenes de compra no es permiso); Comparar y Buscar nuevos van dentro de Proveedores e Importación dentro de Qué comprar, con las mismas claves');
});

test('Qué ve: Diego (depósito + Compras a mano) ve Compras tildado, Recibos no, y los submódulos aunque el módulo esté apagado', async () => {
  const { AccessTree } = await loadJsxModule('src/AccessTree.jsx');
  let next = null;
  const person = { email: 'diegoraul@grupopoliplast.com.ar', role: 'deposito', overrides: { compras: true } };
  render(React.createElement(AccessTree, { person, groups: GROUPS, onChange: (value) => { next = value; } }));
  assert.equal(screen.getByLabelText('Compras').checked, true);
  assert.equal(screen.getByLabelText('Recibos').checked, false);
  const cajas = screen.getByLabelText('Cajas');
  assert.equal(cajas.disabled, true);
  assert.equal(screen.getByLabelText('Entregas parciales').checked, false);
  fireEvent.click(screen.getByLabelText('Recibos'));
  assert.deepEqual(next.overrides, { compras: true, recibos: true });
});
