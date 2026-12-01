import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeWorkspaceState } from '../src/workspace.mjs';

// 01/12: la app se muestra con la copia local y, al llegar la de la base, se unen.
test('arranque con copia local: lo cargado mientras tanto se conserva y lo borrado en otro equipo no vuelve', () => {
  const local = { tasks: [{ id: 'vieja', title: 'Borrada en el celular', updatedAt: '2026-11-30T10:00:00Z' }, { id: 'nueva', title: 'Cargada recién', updatedAt: '2026-12-01T20:00:00Z' }] };
  const remote = { tasks: [{ id: 'otra', title: 'De la base', updatedAt: '2026-12-01T19:00:00Z' }], deletedRecordIds: { tasks: ['vieja'] } };
  const merged = mergeWorkspaceState(local, remote);
  const ids = merged.tasks.map((task) => task.id).sort();
  assert.deepEqual(ids, ['nueva', 'otra']);
});
