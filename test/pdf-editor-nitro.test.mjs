// Editor de PDF, pantalla tipo Nitro (5/12): deshacer/rehacer, zoom y operaciones sobre varias páginas.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ZOOM_MAX, ZOOM_MIN, emptyHistory, fitWidthZoom, historyPush, historyRedo, historyUndo, insertPages, movePagesBy,
  pagesOf, pickPages, removePages, rotatePages, zoomStep,
} from '../src/pdf-editor.mjs';

test('deshacer y rehacer recorren las listas en orden', () => {
  let h = emptyHistory();
  h = historyPush(h, 'a');
  h = historyPush(h, 'b');
  const u1 = historyUndo(h, 'c');
  assert.equal(u1.value, 'b');
  const u2 = historyUndo(u1.history, 'b');
  assert.equal(u2.value, 'a');
  assert.equal(historyUndo(u2.history, 'a'), null);
  const r1 = historyRedo(u2.history, 'a');
  assert.equal(r1.value, 'b');
  const r2 = historyRedo(r1.history, 'b');
  assert.equal(r2.value, 'c');
  assert.equal(historyRedo(r2.history, 'c'), null);
  // Un cambio nuevo borra lo que se podía rehacer.
  assert.deepEqual(historyPush(u1.history, 'x').future, []);
});

test('el historial no crece sin límite', () => {
  let h = emptyHistory();
  for (let i = 0; i < 10; i += 1) h = historyPush(h, i, 4);
  assert.deepEqual(h.past, [6, 7, 8, 9]);
});

test('zoom por pasos y ajustado al ancho', () => {
  assert.equal(zoomStep(1, 1), 1.1);
  assert.equal(zoomStep(1, -1), 0.9);
  assert.equal(zoomStep(1.03, 1), 1.1);
  assert.equal(zoomStep(1.03, -1), 1);
  // Con el zoom «al ancho» (no exacto) Acercar tiene que cambiar algo.
  assert.equal(zoomStep(0.668, 1), 0.75);
  assert.equal(zoomStep(0.672, -1), 0.5);
  assert.equal(zoomStep(ZOOM_MAX, 1), ZOOM_MAX);
  assert.equal(zoomStep(ZOOM_MIN, -1), ZOOM_MIN);
  // A4 (595 pt) en 842 px con 48 de margen: (842-48)/(595*96/72) ≈ 1.
  assert.ok(Math.abs(fitWidthZoom(842, 595) - 1) < 0.01);
  assert.equal(fitWidthZoom(0, 595), 1);
  assert.equal(fitWidthZoom(100000, 595), ZOOM_MAX);
});

test('insertar, borrar y mover varias páginas', () => {
  const pages = pagesOf(0, 5);
  const idx = (list) => list.map((p) => pages.indexOf(p));
  const added = pagesOf(1, 2);
  const withNew = insertPages(pages, 2, added);
  assert.equal(withNew.length, 7);
  assert.equal(withNew[2], added[0]);
  assert.equal(insertPages(pages, 99, added)[5], added[0]);
  assert.deepEqual(idx(removePages(pages, new Set([pages[1].key, pages[3].key]))), [0, 2, 4]);
  const two = new Set([pages[1].key, pages[2].key]);
  assert.deepEqual(idx(movePagesBy(pages, two, -1)), [1, 2, 0, 3, 4]);
  assert.deepEqual(idx(movePagesBy(pages, two, 1)), [0, 3, 1, 2, 4]);
  // En el borde no se mueve.
  assert.equal(movePagesBy(pages, new Set([pages[0].key]), -1), pages);
});

test('girar varias páginas salta las que ya tienen algo agregado', () => {
  const pages = pagesOf(0, 3);
  pages[1] = { ...pages[1], items: [{ id: 'x', type: 'text' }] };
  const { pages: next, skipped } = rotatePages(pages, new Set(pages.map((p) => p.key)), 90);
  assert.equal(next[0].rotate, 90);
  assert.equal(next[1].rotate, 0);
  assert.deepEqual(skipped, [pages[1].key]);
  assert.equal(rotatePages(pages, new Set([pages[1].key]), 90).pages, pages);
  assert.equal(rotatePages(pages, new Set([pages[0].key]), -90).pages[0].rotate, 270);
});

test('elegir miniaturas: clic, Ctrl y Mayús', () => {
  const pages = pagesOf(0, 5);
  const k = pages.map((p) => p.key);
  assert.deepEqual([...pickPages(pages, new Set([k[0]]), k[2])], [k[2]]);
  assert.deepEqual([...pickPages(pages, new Set([k[0]]), k[2], { ctrl: true })].sort(), [k[0], k[2]].sort());
  assert.deepEqual([...pickPages(pages, new Set([k[0], k[2]]), k[2], { ctrl: true })], [k[0]]);
  assert.deepEqual([...pickPages(pages, new Set(), k[3], { shift: true, anchor: k[1] })], [k[1], k[2], k[3]]);
});
