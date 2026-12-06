import test from 'node:test';
import assert from 'node:assert/strict';
import { ML_LESSONS, answerQuestion, lessonState, mergeAcademiaMl, normalizeProgress, progressSummary, resetQuiz, togglePractice } from '../src/academia-ml.mjs';
import { mergeWorkspaceState } from '../src/workspace.mjs';
import { ACADEMY_TABS } from '../src/screen-tabs.mjs';

test('8 lecciones completas, cada una con botón a la app, práctica, fuente oficial y 3 preguntas válidas', () => {
  assert.equal(ML_LESSONS.length, 8);
  assert.equal(new Set(ML_LESSONS.map((l) => l.id)).size, 8);
  for (const lesson of ML_LESSONS) {
    for (const field of ['title', 'que', 'plata', 'practica']) assert.ok(lesson[field]?.length > 10, `${lesson.id}: ${field}`);
    assert.ok(lesson.abrir.length >= 1 && lesson.abrir.every((link) => link.go?.view && link.label));
    assert.match(lesson.verificar.url, /^https:\/\//);
    assert.match(lesson.verificar.texto, /verificar/i);
    assert.equal(lesson.quiz.length, 3);
    for (const item of lesson.quiz) {
      assert.ok(item.options.length >= 2 && item.answer >= 0 && item.answer < item.options.length, `${lesson.id}: ${item.q}`);
      assert.ok(item.why);
    }
  }
});

test('la pestaña Mercado Libre está en Academia', () => {
  assert.ok(ACADEMY_TABS.some((tab) => tab.id === 'mercadolibre' && tab.label === 'Mercado Libre'));
});

test('respuestas, nota, práctica y lección hecha', () => {
  const lesson = ML_LESSONS[0];
  let p = {};
  p = answerQuestion(p, lesson.id, 0, lesson.quiz[0].answer, '2026-12-06T10:00:00Z');
  assert.equal(lessonState(p, lesson.id).status, 'empezada');
  p = answerQuestion(p, lesson.id, 1, lesson.quiz[1].answer, '2026-12-06T10:01:00Z');
  p = answerQuestion(p, lesson.id, 2, (lesson.quiz[2].answer + 1) % lesson.quiz[2].options.length, '2026-12-06T10:02:00Z');
  assert.equal(lessonState(p, lesson.id).best, 2);
  assert.equal(lessonState(p, lesson.id).status, 'empezada'); // falta la práctica
  p = togglePractice(p, lesson.id, true, '2026-12-06T10:03:00Z');
  assert.equal(lessonState(p, lesson.id).status, 'hecha');
  assert.equal(progressSummary(p).done, 1);
  p = resetQuiz(p, lesson.id, '2026-12-06T10:04:00Z');
  assert.equal(lessonState(p, lesson.id).best, 2); // la mejor nota queda
  assert.equal(lessonState(p, lesson.id).answered, 0);
});

test('normaliza datos raros sin romper', () => {
  assert.deepEqual(normalizeProgress(null), { lessons: {} });
  const p = normalizeProgress({ lessons: { auditoria: { answers: { 0: 9, 1: 1, 7: 0 }, best: 50 }, inventada: {} } });
  assert.deepEqual(p.lessons.auditoria.answers, { 1: 1 });
  assert.equal(p.lessons.auditoria.best, 3);
  assert.equal(p.lessons.inventada, undefined);
});

test('la fusión del espacio de trabajo conserva el progreso (gana lo más nuevo por lección)', () => {
  const remote = { lessons: { auditoria: { answers: { 0: 0 }, updatedAt: '2026-12-06T09:00:00Z' }, embudo: { answers: { 0: 1 }, updatedAt: '2026-12-06T09:00:00Z' } } };
  const local = { lessons: { auditoria: { answers: { 0: 1 }, updatedAt: '2026-12-06T11:00:00Z' } } };
  const merged = mergeAcademiaMl(remote, local);
  assert.deepEqual(merged.lessons.auditoria.answers, { 0: 1 });
  assert.deepEqual(merged.lessons.embudo.answers, { 0: 1 });
  const ws = mergeWorkspaceState({ academiaMl: local }, { academiaMl: remote });
  assert.deepEqual(ws.academiaMl.lessons.embudo.answers, { 0: 1 });
});
