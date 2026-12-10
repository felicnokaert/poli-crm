import test from 'node:test';
import assert from 'node:assert/strict';
import { sobranEnEstudio, ESTUDIO_MAX, PROPUESTAS_POR_VUELTA, parseArea, EN_ESTUDIO } from '../src/mesa-chica.mjs';

const row = (id, creado, extra = {}) => ({ id, tipo: 'propuesta', estado: EN_ESTUDIO, clave: `mesa:ventas:${id}`, prioridad: 'media', datos: { mesa: true, impacto: 'medio' }, creado, ...extra });

test('en estudio: archiva lo de más de 3 días y deja como mucho 20, lo de más impacto primero', () => {
  const rows = [row('viejo', '2026-12-05T10:00:00Z')];
  for (let i = 0; i < 25; i += 1) rows.push(row(`n${i}`, `2026-12-10T${String(10 + (i % 10)).padStart(2, '0')}:00:00Z`));
  rows.push(row('alto', '2026-12-09T08:00:00Z', { datos: { mesa: true, impacto: 'alto' } }));
  rows.push({ ...row('control', '2026-12-01T00:00:00Z'), clave: 'tesorero:control:1', datos: {} });
  const sobran = sobranEnEstudio(rows, '2026-12-10').map((r) => r.id);
  assert.ok(sobran.includes('viejo'));
  assert.ok(!sobran.includes('alto'));
  assert.ok(!sobran.includes('control'), 'los controles del Tesorero no se tocan');
  assert.equal(rows.length - 1 - sobran.length, ESTUDIO_MAX);
});

test('cada área deja como mucho 3 propuestas por vuelta', () => {
  const json = JSON.stringify({ resumen: 'x', propuestas: [1, 2, 3, 4].map((n) => ({ titulo: `Propuesta número ${n}`, detalle: 'd' })) });
  assert.equal(parseArea(json).propuestas.length, PROPUESTAS_POR_VUELTA);
  assert.equal(PROPUESTAS_POR_VUELTA, 3);
});

test('la visión de Felipe va en especialistas, áreas y CEO', async () => {
  const { MESA_VISION, SPECIALIST_PROMPT, AREA_PROMPT, MINUTES_PROMPT } = await import('../src/mesa-chica.mjs');
  assert.match(MESA_VISION, /top 50 de Argentina/);
  for (const prompt of [SPECIALIST_PROMPT, AREA_PROMPT, MINUTES_PROMPT]) assert.ok(prompt.includes(MESA_VISION));
});
