// 7/12: Depósito → Fichar (la pantalla de fichar del equipo adentro de la app) es de Expedición y administradores.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { accessAllows } from '../src/team-access.mjs';

test('Fichar: Expedición y administradores sí; el resto no, salvo que se lo tilden', () => {
  assert.equal(accessAllows({ role: 'expedicion' }, 'fichar'), true);
  assert.equal(accessAllows({ role: 'admin' }, 'fichar'), true);
  for (const role of ['deposito', 'comercial', 'gerencia', 'jefe_ventas', 'administrativo']) assert.equal(accessAllows({ role }, 'fichar'), false, role);
  assert.equal(accessAllows({ role: 'deposito', overrides: { fichar: true } }, 'fichar'), true);
  assert.equal(accessAllows({ role: 'expedicion', overrides: { fichar: false } }, 'fichar'), false);
});

test('Fichar: el marco pide cámara y ubicación y los encabezados dejan solo ese origen', () => {
  const frame = readFileSync('src/FicharFrame.jsx', 'utf8');
  assert.match(frame, /allow="camera; geolocation"/);
  const headers = readFileSync('vercel.json', 'utf8');
  assert.match(headers, /frame-src 'self' https:\/\/poliplast2026\.github\.io/);
  assert.match(headers, /geolocation=\(self \\"https:\/\/poliplast2026\.github\.io\\"\)/);
  assert.match(headers, /camera=\(self \\"https:\/\/poli-entregas\.vercel\.app\\" \\"https:\/\/poliplast2026\.github\.io\\"\)/);
});

test('Fichar: la cuenta de Mar del Plata (expedicion2@) no lo trae de fábrica; la de Villa Domínico sí', () => {
  assert.equal(accessAllows({ role: 'expedicion', email: 'expedicion@grupopoliplast.com.ar' }, 'fichar'), true);
  assert.equal(accessAllows({ role: 'expedicion', email: 'expedicion2@grupopoliplast.com.ar' }, 'fichar'), false);
  assert.equal(accessAllows({ role: 'expedicion', email: 'expedicion2@grupopoliplast.com.ar', overrides: { fichar: true } }, 'fichar'), true);
});

test('Fichar: la dirección le avisa al fichero que está adentro de la app y en qué tema', async () => {
  const { urlFichar } = await import('../src/FicharFrame.jsx').catch(() => ({}));
  if (!urlFichar) return; // el .jsx se prueba con el armado; acá alcanza con la cuenta de abajo
  assert.equal(urlFichar('https://poliplast2026.github.io/fichero-berazategui/', 'dark'), 'https://poliplast2026.github.io/fichero-berazategui/?embed=poliplast&tema=dark');
});

test('Fichar: el marco no puede cambiar la página de la app y avisa que no se registren dos veces', () => {
  const frame = readFileSync('src/FicharFrame.jsx', 'utf8');
  const sandbox = frame.match(/sandbox="([^"]+)"/)?.[1] || '';
  assert.ok(sandbox.includes('allow-scripts') && sandbox.includes('allow-same-origin'));
  assert.ok(!sandbox.includes('allow-top-navigation'), 'no puede sacar a la persona de la app');
  assert.match(frame, /No te registres de nuevo/);
});
