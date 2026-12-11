import test from 'node:test';
import assert from 'node:assert/strict';
import { BENCHMARK_TEMA, DIA_BENCHMARK, LIDERES, benchmarkFields, benchmarkKey, benchmarkPrompt, benchmarkTitle, benchmarkToday } from '../src/mesa-benchmark.mjs';
import { MESA_ORG, areaMessages, parseArea } from '../src/mesa-chica.mjs';

test('cada área de la Mesa tiene líderes y un día de lunes a viernes', () => {
  for (const area of MESA_ORG.areas) {
    assert.ok(LIDERES[area]?.lideres?.length >= 2, area);
    assert.ok(DIA_BENCHMARK[area] >= 1 && DIA_BENCHMARK[area] <= 5, area);
  }
  // Nunca más de dos áreas el mismo día (no se infla la Mesa).
  const porDia = {};
  for (const dia of Object.values(DIA_BENCHMARK)) porDia[dia] = (porDia[dia] || 0) + 1;
  assert.ok(Object.values(porDia).every((n) => n <= 2));
});

test('le toca el día que corresponde y la clave es una por semana', () => {
  assert.equal(benchmarkToday('ventas', '2026-12-14'), true); // lunes
  assert.equal(benchmarkToday('ventas', '2026-12-15'), false);
  assert.equal(benchmarkToday('ventas', '2026-12-19'), false); // sábado
  assert.equal(benchmarkToday('otra', '2026-12-14'), false);
  assert.equal(benchmarkKey('ventas', '2026-12-14'), benchmarkKey('ventas', '2026-12-18'));
  assert.notEqual(benchmarkKey('ventas', '2026-12-14'), benchmarkKey('ventas', '2026-12-21'));
  assert.match(benchmarkKey('ventas', '2026-12-14'), /^mesa:ventas:benchmark:/);
});

test('el pedido nombra a los líderes y pide como mucho una propuesta', () => {
  const text = benchmarkPrompt('ventas');
  assert.match(text, /Salesforce/);
  assert.match(text, /como mucho una/);
  assert.equal(benchmarkPrompt('nada'), '');
  const msg = areaMessages({ area: 'ventas', board: 'x', benchmark: text })[0].content;
  assert.match(msg, /COMPARACIÓN SEMANAL/);
  assert.doesNotMatch(areaMessages({ area: 'ventas', board: 'x' })[0].content, /COMPARACIÓN SEMANAL/);
});

test('parseArea guarda tema y líder solo si vienen los dos', () => {
  const parsed = parseArea(JSON.stringify({ resumen: 'r', propuestas: [
    { titulo: 'Seguimiento automático de presupuestos', detalle: 'd', tema: 'benchmark', lider: 'HubSpot CRM' },
    { titulo: 'Otra propuesta común', detalle: 'd', tema: 'benchmark' },
  ] }));
  assert.equal(parsed.propuestas[0].tema, BENCHMARK_TEMA);
  assert.equal(parsed.propuestas[0].lider, 'HubSpot CRM');
  assert.equal(parsed.propuestas[1].lider, undefined);
  assert.deepEqual(benchmarkFields({ tema: 'otro', lider: 'X' }), {});
});

test('el título lleva el líder adelante sin duplicarlo', () => {
  assert.equal(benchmarkTitle('Seguimiento solo', 'HubSpot CRM'), 'Lo que tiene HubSpot CRM: Seguimiento solo');
  assert.equal(benchmarkTitle('Lo que tiene HubSpot: Seguimiento solo', 'HubSpot CRM'), 'Lo que tiene HubSpot CRM: Seguimiento solo');
});
