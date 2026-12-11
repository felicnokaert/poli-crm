import test from 'node:test';
import assert from 'node:assert/strict';
import {
  archiveLegacy, boardView, dailyNudge, defaultBoards, ensureBoards, moveCard, newCard, nextRepeatDate, nudgeTitle,
  posForIndex, posventaCards, toggleCardDone, WORK_BOARD, PERSONAL_BOARD, listIdOf, boardColumnsOf, onBoard,
} from '../src/boards.mjs';
import { completeTasksThrough, mergeWorkspaceState } from '../src/workspace.mjs';

const T = '2026-12-11';
const { boards, columns } = defaultBoards('2026-12-11T10:00:00.000Z');
const col = (id) => columns.find((c) => c.id === id);

test('tableros de fábrica: Trabajo y Personal (privado), con Bandeja y Hecho', () => {
  assert.equal(boards.length, 2);
  assert.equal(boards.find((b) => b.id === PERSONAL_BOARD).private, true);
  assert.equal(boardColumnsOf(columns, WORK_BOARD)[0].role, 'inbox');
  assert.equal(boardColumnsOf(columns, WORK_BOARD).at(-1).role, 'done');
});

test('ensureBoards no duplica ni revive un tablero borrado', () => {
  const once = ensureBoards({ boards: [], boardColumns: [] });
  assert.equal(once.boards.length, 2);
  assert.equal(ensureBoards(once), once);
  const deleted = { boards: [], deletedRecordIds: { boards: [WORK_BOARD] } };
  assert.equal(ensureBoards(deleted), deleted);
  // Dos equipos que crean los de fábrica a la vez: ids fijos, la fusión no duplica.
  const merged = mergeWorkspaceState(ensureBoards({}), ensureBoards({}));
  assert.equal(merged.boards.length, 2);
  assert.equal(merged.boardColumns.length, columns.length);
});

test('las tareas viejas sin tablero caen en Trabajo → Bandeja; las hechas en Hecho', () => {
  const tasks = [
    { id: 'a', title: 'Llamar', done: false, createdAt: '2026-12-01' },
    { id: 'b', title: 'Hecha', done: true, completedAt: '2026-12-10T10:00:00Z' },
    { id: 'c', title: 'Vieja hecha', done: true, completedAt: '2026-10-01T10:00:00Z' },
    { id: 'e', title: 'Reunión', kind: 'evento', dueDate: T },
  ];
  const view = boardView({ boards, columns, tasks, boardId: WORK_BOARD, today: T });
  assert.deepEqual(view.lists[0].cards.map((c) => c.id), ['a']);
  assert.deepEqual(view.lists.at(-1).cards.map((c) => c.id), ['b']);
  assert.equal(onBoard(tasks[3], T), false);
});

test('mover a Hecho completa; sacar de Hecho reabre; tablero personal marca privada', () => {
  const card = newCard({ title: 'Pagar el seguro', boardId: PERSONAL_BOARD, listId: 'col-personal-bandeja', boards, columns, id: () => 'x' });
  assert.equal(card.private, true);
  const done = moveCard(card, { listId: 'col-personal-hecho', pos: 5 }, { boards, columns });
  assert.equal(done.done, true);
  const back = moveCard(done, { listId: 'col-personal-hoy', pos: 5 }, { boards, columns });
  assert.equal(back.done, false);
  const work = moveCard(back, { boardId: WORK_BOARD, listId: 'col-trabajo-hacer', pos: 1 }, { boards, columns });
  assert.equal(work.private, false);
});

test('posición entre tarjetas', () => {
  const cards = [{ id: '1', pos: 1000 }, { id: '2', pos: 2000 }, { id: '3', pos: 3000 }];
  assert.equal(posForIndex(cards, 0), 0);
  assert.equal(posForIndex(cards, 1), 1500);
  assert.equal(posForIndex(cards, 3), 4000);
  assert.equal(posForIndex(cards, 1, '1'), 2500);
});

test('repetir: al completar nace la próxima, una sola vez', () => {
  const tasks = [{ id: 'r', title: 'Revisar caja', repeat: 'semanal', dueDate: T, checklist: [{ id: 'i', text: 'x', done: true }], listId: 'col-trabajo-hoy', boardId: WORK_BOARD }];
  const next = toggleCardDone(tasks, 'r', { newId: () => 'r2', today: T, columns });
  assert.equal(next.length, 2);
  assert.equal(next[1].dueDate, '2026-12-18');
  assert.equal(next[1].checklist[0].done, false);
  assert.equal(next[1].done, false);
  const again = toggleCardDone(toggleCardDone(next, 'r', { today: T, columns }), 'r', { newId: () => 'r3', today: T, columns });
  assert.equal(again.length, 2);
  assert.equal(nextRepeatDate('2026-12-11', 'habil', T), '2026-12-14');
  assert.equal(nextRepeatDate('2026-01-31', 'mensual', '2026-01-01'), '2026-02-28');
});

test('el empujón del día cuenta vencidas, hoy y posventa', () => {
  const tasks = [
    { id: 'a', title: 'Atrasada', dueDate: '2026-12-09' },
    { id: 'b', title: 'Hoy', dueDate: T },
    { id: 'c', title: 'Posventa X', source: 'posventa', dueDate: T, boardId: WORK_BOARD },
    { id: 'd', title: 'Más adelante', dueDate: '2026-12-30' },
  ];
  const nudge = dailyNudge({ tasks, boards, columns, today: T });
  assert.equal(nudge.counts.overdue, 1);
  assert.equal(nudge.counts.today, 2);
  assert.equal(nudge.items[0].task.id, 'a');
  assert.match(nudgeTitle(nudge, 'Felipe Nokaert'), /^Che Felipe, hoy tenés 1 atrasada, 2 para hoy y 1 de posventa\.$/);
  assert.match(nudgeTitle(dailyNudge({ tasks: [], boards, columns, today: T }), 'Felipe'), /no tenés nada vencido/);
});

test('posventa: una tarjeta por cliente y semana, no revive borradas', () => {
  const pedidos = [
    { id: 1, cliente: 'Baltico S.A.', cuit: '30-71111111-1', estado: 'entregado', fecha_entrega: '2026-12-09', n_remito: '0006-1' },
    { id: 2, cliente: 'Baltico S.A.', cuit: '30711111111', estado: 'entregado', fecha_entrega: '2026-12-10', n_remito: '0006-2' },
    { id: 3, cliente: 'Viejo', estado: 'entregado', fecha_entrega: '2026-11-01' },
    { id: 4, cliente: 'Cancelado', estado: 'cancelado', fecha_entrega: '2026-12-10' },
  ];
  const clients = [{ id: 'c1', company: 'BALTICO', cuit: '30711111111' }];
  const cards = posventaCards(pedidos, { clients, today: T, columns });
  assert.equal(cards.length, 1);
  assert.equal(cards[0].clientId, 'c1');
  assert.equal(cards[0].dueDate, '2026-12-15');
  assert.equal(cards[0].listId, 'col-trabajo-bandeja');
  assert.equal(cards[0].checklist.length, 3);
  assert.equal(posventaCards(pedidos, { clients, today: T, columns, deletedIds: [cards[0].id] }).length, 0);
});

test('con tableros, el cierre nocturno ya no cierra lo vencido', () => {
  const state = { boards, tasks: [{ id: 'a', dueDate: '2026-12-01', done: false }, { id: 'e', kind: 'evento', dueDate: '2026-12-01', done: false }] };
  const next = completeTasksThrough(state, '2026-12-10');
  assert.equal(next.tasks[0].done, false);
  assert.equal(next.tasks[1].done, true);
  const legacy = completeTasksThrough({ tasks: state.tasks }, '2026-12-10');
  assert.equal(legacy.tasks[0].done, true);
});

test('empezar de cero archiva sin borrar', () => {
  const { tasks, count } = archiveLegacy([{ id: 'a' }, { id: 'b', boardId: WORK_BOARD }, { id: 'c', done: true }]);
  assert.equal(count, 1);
  assert.equal(tasks[0].archived, true);
  assert.equal(tasks.length, 3);
  assert.equal(listIdOf({ id: 'x' }, boardColumnsOf(columns, WORK_BOARD)), 'col-trabajo-bandeja');
});
