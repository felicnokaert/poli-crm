import assert from 'node:assert/strict';
import test from 'node:test';
import { DISMISSED_PRUNE_ABOVE, mergeWorkspaceState, needsDismissedPrune, pruneDismissedInboxIds, pruneOldMergeLogs } from '../src/workspace.mjs';

const now = new Date('2026-12-02T15:00:00Z');
const log = (id, fecha) => ({ id, fecha, snapshotAntes: { survivor: { id: 'a' }, merged: { id: 'b' } } });

test('pruneOldMergeLogs saca las fusiones de más de 30 días y deja las recientes y las sin fecha', () => {
  const state = { clients: [{ id: 'c1', company: 'ACME', notes: 'nota larga' }], mergeLogs: [log('viejo', '2026-09-16T20:57:30.327Z'), log('nuevo', '2026-11-28T10:00:00.000Z'), { id: 'sin-fecha' }] };
  const next = pruneOldMergeLogs(state, now);
  assert.deepEqual(next.mergeLogs.map((item) => item.id), ['nuevo', 'sin-fecha']);
  assert.equal(next.clients, state.clients, 'no toca clientes ni sus notas');
});

test('pruneOldMergeLogs devuelve el mismo objeto si no hay nada para sacar', () => {
  const state = { mergeLogs: [log('nuevo', '2026-11-28T10:00:00.000Z')] };
  assert.equal(pruneOldMergeLogs(state, now), state);
  const empty = { clients: [] };
  assert.equal(pruneOldMergeLogs(empty, now), empty);
});

test('la copia vieja de un navegador vuelve a traer las fusiones al unir, y la limpieza de después las saca otra vez', () => {
  const local = { mergeLogs: [log('viejo', '2026-09-16T20:57:30.327Z')] };
  const remote = { mergeLogs: [] };
  const merged = mergeWorkspaceState(local, remote);
  assert.equal(merged.mergeLogs.length, 1, 'la fusión une: por eso no alcanza con borrar en la base');
  assert.equal(pruneOldMergeLogs(merged, now).mergeLogs.length, 0);
});

test('pruneDismissedInboxIds deja solo los descartes de mensajes que todavía existen', () => {
  const ids = Array.from({ length: DISMISSED_PRUNE_ABOVE + 5 }, (_, index) => `ev-${index}`);
  const state = { dismissedInboxEventIds: ids, inbox: [{ event_id: 'x' }] };
  assert.equal(needsDismissedPrune(state), true);
  const next = pruneDismissedInboxIds(state, new Set(['ev-3', 'ev-7', 'otro']));
  assert.deepEqual(next.dismissedInboxEventIds, ['ev-3', 'ev-7']);
  assert.equal(next.inbox, state.inbox, 'Por revisar no se toca');
});

test('pruneDismissedInboxIds no toca listas cortas ni actúa si no se pudo leer qué mensajes existen', () => {
  const short = { dismissedInboxEventIds: ['a', 'b'] };
  assert.equal(pruneDismissedInboxIds(short, new Set(['a'])), short);
  const long = { dismissedInboxEventIds: Array.from({ length: DISMISSED_PRUNE_ABOVE + 1 }, (_, index) => `ev-${index}`) };
  assert.equal(pruneDismissedInboxIds(long, new Set()), long);
  assert.equal(pruneDismissedInboxIds(long, null), long);
});
