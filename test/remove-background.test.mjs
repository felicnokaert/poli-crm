// Quitar fondo del editor de PDF (6/12): lógica pura sobre píxeles.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_INTENSITY, fadeFor, intensityToThreshold, removeBackground, transparentShare } from '../src/remove-background.mjs';

function image(w, h, fn) {
  const px = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) {
    const [r, g, b, a = 255] = fn(x, y);
    px.set([r, g, b, a], (y * w + x) * 4);
  }
  return px;
}
const alphaAt = (px, w, x, y) => px[(y * w + x) * 4 + 3];
const WHITE = [255, 255, 255];
const BLACK = [0, 0, 0];

test('el umbral de fábrica es 230 y la intensidad lo mueve entre 250 y 200', () => {
  assert.equal(intensityToThreshold(DEFAULT_INTENSITY), 230);
  assert.equal(intensityToThreshold(0), 250);
  assert.equal(intensityToThreshold(100), 200);
  assert.equal(intensityToThreshold(500), 200);
});

test('blanco pasa a transparente y negro queda intacto', () => {
  const px = image(2, 1, (x) => (x === 0 ? WHITE : BLACK));
  const out = removeBackground(px, 2, 1);
  assert.equal(alphaAt(out, 2, 0, 0), 0);
  assert.equal(alphaAt(out, 2, 1, 0), 255);
  assert.deepEqual([...out.subarray(4, 8)], [0, 0, 0, 255]);
});

test('no modifica el arreglo original', () => {
  const px = image(1, 1, () => WHITE);
  removeBackground(px, 1, 1);
  assert.equal(px[3], 255);
});

test('un papel casi blanco (240) se va con el umbral de fábrica y se queda con un umbral alto', () => {
  const px = image(1, 1, () => [240, 240, 240]);
  assert.equal(alphaAt(removeBackground(px, 1, 1), 1, 0, 0), 0);
  assert.equal(alphaAt(removeBackground(px, 1, 1, { threshold: 250, soft: 0 }), 1, 0, 0), 255);
});

test('el umbral decide qué tanto se borra: un gris claro (215) depende de la intensidad', () => {
  const px = image(1, 1, () => [215, 215, 215]);
  const suave = removeBackground(px, 1, 1, { threshold: intensityToThreshold(0), soft: 0 });
  const fuerte = removeBackground(px, 1, 1, { threshold: intensityToThreshold(100), soft: 0 });
  assert.equal(alphaAt(suave, 1, 0, 0), 255);
  assert.equal(alphaAt(fuerte, 1, 0, 0), 0);
});

test('borde suave: la opacidad crece de forma proporcional entre el fondo y la tinta', () => {
  assert.equal(fadeFor(230, 230, 24), 0);
  assert.equal(fadeFor(206, 230, 24), 1);
  assert.equal(fadeFor(218, 230, 24), 0.5);
  const px = image(1, 1, () => [218, 218, 218]);
  const out = removeBackground(px, 1, 1, { threshold: 230, soft: 24 });
  assert.equal(alphaAt(out, 1, 0, 0), 128);
  // Sin borde suave es todo o nada
  assert.equal(alphaAt(removeBackground(px, 1, 1, { threshold: 230, soft: 0 }), 1, 0, 0), 255);
});

test('respeta la transparencia que ya tenía', () => {
  const px = image(2, 1, (x) => (x === 0 ? [255, 255, 255, 0] : [128, 128, 128, 100]));
  const out = removeBackground(px, 2, 1);
  assert.equal(alphaAt(out, 2, 0, 0), 0);
  assert.equal(alphaAt(out, 2, 1, 0), 100);
});

// Un aro negro (1 a 5) con blanco adentro, sobre papel blanco.
const ring = (x, y) => {
  const onRing = x >= 1 && x <= 5 && y >= 1 && y <= 5 && (x === 1 || x === 5 || y === 1 || y === 5);
  return onRing ? BLACK : WHITE;
};

test('sin «solo el fondo del borde» también se borra el blanco encerrado', () => {
  const out = removeBackground(image(7, 7, ring), 7, 7);
  assert.equal(alphaAt(out, 7, 3, 3), 0);
  assert.equal(alphaAt(out, 7, 0, 0), 0);
  assert.equal(alphaAt(out, 7, 1, 1), 255);
});

test('«solo el fondo del borde» no toca el blanco encerrado dentro del dibujo', () => {
  const out = removeBackground(image(7, 7, ring), 7, 7, { edgeOnly: true });
  assert.equal(alphaAt(out, 7, 0, 0), 0, 'el papel de afuera se va');
  assert.equal(alphaAt(out, 7, 6, 6), 0);
  assert.equal(alphaAt(out, 7, 3, 3), 255, 'el blanco de adentro queda');
  assert.equal(alphaAt(out, 7, 1, 3), 255, 'el trazo queda');
});

test('«solo el fondo del borde» pasa por un hueco en el trazo', () => {
  const open = (x, y) => (x === 5 && y === 3 ? WHITE : ring(x, y));
  const out = removeBackground(image(7, 7, open), 7, 7, { edgeOnly: true });
  assert.equal(alphaAt(out, 7, 3, 3), 0, 'el aro está abierto: el fondo entra');
});

test('si el dibujo ocupa todo el borde no borra nada', () => {
  const out = removeBackground(image(3, 3, () => BLACK), 3, 3, { edgeOnly: true });
  assert.equal(transparentShare(out, 3, 3), 0);
});

test('transparentShare cuenta lo que quedó transparente', () => {
  const out = removeBackground(image(2, 2, (x) => (x === 0 ? WHITE : BLACK)), 2, 2);
  assert.equal(transparentShare(out, 2, 2), 0.5);
});

test('pide un arreglo del tamaño correcto', () => {
  assert.throws(() => removeBackground(new Uint8ClampedArray(4), 2, 2), /más corto/);
});
