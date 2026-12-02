import test from 'node:test';
import assert from 'node:assert/strict';
import { extraerEnvio, pareceEnvioML } from '../src/logistica/etiquetasCodigo.mjs';

test('Etiquetas: QR y código de barras dan el número de envío', () => {
  assert.equal(extraerEnvio('{"id":"48485907441","t":"lm"}'), '48485907441');
  assert.equal(extraerEnvio('48577159608'), '48577159608');
  assert.equal(extraerEnvio(''), null);
});

test('Etiquetas: si el sistema no lo conoce, solo se acepta con forma de envío (11 dígitos)', () => {
  assert.equal(pareceEnvioML('44556677001'), true);
  // los dos «(sin datos)» del 27/11: la cámara leyó otro código de la etiqueta
  assert.equal(pareceEnvioML('579464854'), false);
  assert.equal(pareceEnvioML('220405321412'), false);
});

test('Etiquetas: la cámara del buscador copia el envío o el código tal cual', async () => {
  const { textoBuscado } = await import('../src/logistica/etiquetasCodigo.mjs');
  assert.equal(textoBuscado('{"id":"48485907441","t":"lm"}'), '48485907441');
  assert.equal(textoBuscado(' PG-30GR-NE '), 'PG-30GR-NE');
  assert.equal(textoBuscado('{"x":1}'), '');
  assert.equal(textoBuscado(''), '');
});
