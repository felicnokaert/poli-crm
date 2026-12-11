// 11/12 (Felipe: «que Tareas sea como Trello, para mi vida: lo comercial y lo personal; que me ayude a no olvidarme»).
// Lógica pura del tablero de tareas. Las TARJETAS son las mismas tareas de siempre (data.tasks): así el Inicio,
// el Calendario, la Rutina, el asistente y las tareas automáticas (seguimientos, posventa) siguen andando.
// Los tableros (data.boards) y sus listas (data.boardColumns) son colecciones nuevas del espacio de cada persona
// (workspace_states: solo la lee su dueño, sin excepción para administradores).
//
// Campos que suma una tarea cuando está en un tablero: boardId, listId, pos (orden en la lista), labels [ids],
// checklist [{id, text, done}], description, comments [{id, text, at}], repeat ('' | diaria | semanal | mensual),
// prospectId, archived, private (true si está en un tablero personal).

import { arAddDays, arToday } from './ar-date.mjs';

export const WORK_BOARD = 'board-trabajo';
export const PERSONAL_BOARD = 'board-personal';

// Los 6 colores de etiqueta de siempre (verde, amarillo, naranja, rojo, violeta, azul) más gris.
export const LABEL_COLORS = {
  verde: '#4bce97', amarillo: '#f5cd47', naranja: '#fea362', rojo: '#f87168', violeta: '#9f8fef', azul: '#579dff', celeste: '#6cc3e0', gris: '#8c8f97',
};

export const REPEATS = [
  ['', 'No se repite'], ['diaria', 'Todos los días'], ['habil', 'Días hábiles (lun a vie)'], ['semanal', 'Cada semana'], ['mensual', 'Cada mes'],
];

const label = (board, id, color, name) => ({ id: `${board}-${id}`, color, name });

/** Tableros y listas de fábrica. Ids fijos: si la persona abre la app en dos equipos, no se duplican. */
export function defaultBoards(nowISO = new Date().toISOString()) {
  const boards = [
    {
      id: WORK_BOARD, name: 'Trabajo', private: false, order: 1, color: '#2563eb', createdAt: nowISO, updatedAt: nowISO,
      labels: [label('t', 'cliente', 'verde', 'Cliente'), label('t', 'prospecto', 'azul', 'Prospecto'), label('t', 'posventa', 'violeta', 'Posventa'),
        label('t', 'cobranza', 'naranja', 'Cobranza'), label('t', 'urgente', 'rojo', 'Urgente'), label('t', 'idea', 'amarillo', 'Idea')],
      rules: { posventa: true },
    },
    {
      id: PERSONAL_BOARD, name: 'Personal', private: true, order: 2, color: '#16a34a', createdAt: nowISO, updatedAt: nowISO,
      labels: [label('p', 'casa', 'verde', 'Casa'), label('p', 'salud', 'celeste', 'Salud'), label('p', 'familia', 'violeta', 'Familia'),
        label('p', 'plata', 'amarillo', 'Plata'), label('p', 'aprender', 'azul', 'Aprender'), label('p', 'urgente', 'rojo', 'Urgente')],
      rules: {},
    },
  ];
  const col = (boardId, key, name, order, role = '') => ({ id: `col-${boardId.replace('board-', '')}-${key}`, boardId, name, order, role, createdAt: nowISO, updatedAt: nowISO });
  const columns = [
    col(WORK_BOARD, 'bandeja', 'Bandeja de entrada', 1, 'inbox'),
    col(WORK_BOARD, 'hacer', 'Para hacer', 2),
    col(WORK_BOARD, 'hoy', 'Hoy', 3),
    col(WORK_BOARD, 'esperando', 'Esperando respuesta', 4),
    col(WORK_BOARD, 'hecho', 'Hecho', 5, 'done'),
    col(PERSONAL_BOARD, 'bandeja', 'Anotado', 1, 'inbox'),
    col(PERSONAL_BOARD, 'semana', 'Esta semana', 2),
    col(PERSONAL_BOARD, 'hoy', 'Hoy', 3),
    col(PERSONAL_BOARD, 'hecho', 'Hecho', 4, 'done'),
  ];
  return { boards, columns };
}

/** Suma los tableros de fábrica la primera vez (nunca pisa ni revive uno borrado). */
export function ensureBoards(state = {}, nowISO = new Date().toISOString()) {
  const deleted = new Set([...(state.deletedRecordIds?.boards || [])]);
  if ((state.boards || []).length || deleted.has(WORK_BOARD)) return state;
  const { boards, columns } = defaultBoards(nowISO);
  return { ...state, boards, boardColumns: [...(state.boardColumns || []), ...columns] };
}

export const liveBoards = (boards = []) => boards.filter((board) => board && !board.archived).sort((a, b) => (a.order || 0) - (b.order || 0) || String(a.name).localeCompare(String(b.name)));
export const boardColumnsOf = (columns = [], boardId) => columns.filter((column) => column && column.boardId === boardId && !column.archived).sort((a, b) => (a.order || 0) - (b.order || 0));

/** El tablero de una tarea: el suyo, o Trabajo para las tareas de siempre (las automáticas, las viejas). */
export function boardIdOf(task = {}, boards = []) {
  if (task.boardId && boards.some((board) => board.id === task.boardId && !board.archived)) return task.boardId;
  return WORK_BOARD;
}

/** La lista de una tarea dentro de su tablero: la suya; si no tiene, Hecho si está hecha y si no la Bandeja. */
export function listIdOf(task = {}, columns = []) {
  if (task.listId && columns.some((column) => column.id === task.listId)) return task.listId;
  const done = columns.find((column) => column.role === 'done');
  if (task.done && done) return done.id;
  return (columns.find((column) => column.role === 'inbox') || columns[0])?.id || '';
}

const DONE_VISIBLE_DAYS = 14;

/** Qué tarjetas se ven en el tablero: sin eventos del calendario, ni archivadas, ni lo que cerró el sistema solo; las hechas, 14 días. */
export function onBoard(task = {}, today = arToday()) {
  if (!task || task.kind === 'evento' || task.archived || task.deleted || task.autoClosed) return false;
  if (!task.done) return true;
  const doneDay = String(task.completedAt || task.updatedAt || '').slice(0, 10);
  return Boolean(doneDay) && doneDay >= addDays(today, -DONE_VISIBLE_DAYS);
}

export function addDays(date, days) {
  const time = Date.parse(`${date}T12:00:00Z`);
  if (!Number.isFinite(time)) return date;
  return new Date(time + days * 86400000).toISOString().slice(0, 10);
}

const cardOrder = (a, b) => {
  const pa = Number.isFinite(a.pos) ? a.pos : null;
  const pb = Number.isFinite(b.pos) ? b.pos : null;
  if (pa !== null && pb !== null && pa !== pb) return pa - pb;
  if (pa !== null && pb === null) return -1;
  if (pa === null && pb !== null) return 1;
  return Number(a.done) - Number(b.done) || String(a.dueDate || '9999').localeCompare(String(b.dueDate || '9999')) || String(a.createdAt || '').localeCompare(String(b.createdAt || ''));
};

export function matchesFilter(task, filter = {}, clientsById = null) {
  const query = String(filter.query || '').trim().toLowerCase();
  if (query) {
    const client = clientsById?.get(task.clientId);
    const text = `${task.title || ''} ${task.company || ''} ${task.description || ''} ${client?.company || ''} ${(task.checklist || []).map((item) => item.text).join(' ')}`.toLowerCase();
    if (!text.includes(query)) return false;
  }
  if (filter.label && !(task.labels || []).includes(filter.label)) return false;
  if (filter.due === 'vencidas' && dueState(task, filter.today || arToday()) !== 'overdue') return false;
  if (filter.due === 'hoy' && !['overdue', 'today'].includes(dueState(task, filter.today || arToday()))) return false;
  if (filter.due === 'semana' && !['overdue', 'today', 'soon'].includes(dueState(task, filter.today || arToday()))) return false;
  if (filter.due === 'sinfecha' && task.dueDate) return false;
  return true;
}

/** Lo que se dibuja: las listas del tablero con sus tarjetas en orden. */
export function boardView({ boards = [], columns = [], tasks = [], boardId = WORK_BOARD, today = arToday(), filter = {}, clientsById = null } = {}) {
  const board = boards.find((item) => item.id === boardId) || null;
  const lists = boardColumnsOf(columns, boardId);
  const byList = new Map(lists.map((column) => [column.id, []]));
  let hidden = 0;
  for (const task of tasks) {
    if (!onBoard(task, today) || boardIdOf(task, boards) !== boardId) continue;
    if (!matchesFilter(task, { ...filter, today }, clientsById)) { hidden += 1; continue; }
    const listId = listIdOf(task, lists);
    if (byList.has(listId)) byList.get(listId).push(task);
  }
  return { board, hidden, lists: lists.map((column) => ({ column, cards: (byList.get(column.id) || []).sort(cardOrder) })) };
}

/** Posición entre dos tarjetas (números con decimales: mover una no obliga a renumerar las demás). */
export function posBetween(before, after) {
  const a = Number.isFinite(before) ? before : null;
  const b = Number.isFinite(after) ? after : null;
  if (a === null && b === null) return 1000;
  if (a === null) return b - 1000;
  if (b === null) return a + 1000;
  return (a + b) / 2;
}

/** Posición nueva para soltar una tarjeta en `index` de `cards` (sin contar la que se mueve). */
export function posForIndex(cards = [], index = cards.length, movingId = '') {
  const others = cards.filter((card) => card.id !== movingId);
  const withPos = others.map((card, i) => (Number.isFinite(card.pos) ? card.pos : (i + 1) * 1000));
  const at = Math.max(0, Math.min(index, others.length));
  return posBetween(at > 0 ? withPos[at - 1] : null, at < others.length ? withPos[at] : null);
}

/** Mover una tarjeta: tablero, lista y posición. Pasar a «Hecho» la completa; sacarla de ahí la reabre. */
export function moveCard(task, { boardId, listId, pos }, { boards = [], columns = [], stamp = new Date().toISOString() } = {}) {
  const target = columns.find((column) => column.id === listId);
  const board = boards.find((item) => item.id === (boardId || target?.boardId));
  const next = { ...task, boardId: board?.id || boardId || task.boardId, listId, pos, private: Boolean(board?.private), updatedAt: stamp };
  if (target?.role === 'done' && !task.done) Object.assign(next, { done: true, completedAt: stamp });
  if (target && target.role !== 'done' && task.done) Object.assign(next, { done: false, completedAt: null });
  return next;
}

export function nextRepeatDate(date, repeat, today = arToday()) {
  const base = date && date > today ? date : today;
  if (repeat === 'diaria') return addDays(base, 1);
  if (repeat === 'habil') {
    let next = addDays(base, 1);
    while ([0, 6].includes(new Date(`${next}T12:00:00Z`).getUTCDay())) next = addDays(next, 1);
    return next;
  }
  if (repeat === 'semanal') return addDays(base, 7);
  if (repeat === 'mensual') {
    const [y, m, d] = base.split('-').map(Number);
    const month = new Date(Date.UTC(y, m, 1));
    const last = new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth() + 1, 0)).getUTCDate();
    return new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth(), Math.min(d, last))).toISOString().slice(0, 10);
  }
  return '';
}

/**
 * Completar o reabrir una tarjeta. Si se repite, al completarla nace la próxima (misma lista, checklist sin tildar).
 * Devuelve la lista de tareas nueva. Lo usa App.toggleTask, así repite igual desde el Inicio o el Calendario.
 */
export function toggleCardDone(tasks = [], id, { stamp = new Date().toISOString(), newId = () => globalThis.crypto.randomUUID(), today = arToday(), columns = [] } = {}) {
  const task = tasks.find((item) => item.id === id);
  if (!task) return tasks;
  const done = !task.done;
  const updated = { ...task, done, completedAt: done ? stamp : null, updatedAt: stamp };
  // Si estaba en «Hecho» y se reabre, vuelve a la primera lista de su tablero.
  const current = columns.find((column) => column.id === task.listId);
  if (!done && current?.role === 'done') {
    const first = columns.filter((column) => column.boardId === current.boardId && !column.archived && column.role !== 'done').sort((a, b) => (a.order || 0) - (b.order || 0))[0];
    if (first) updated.listId = first.id;
  }
  const next = tasks.map((item) => (item.id === id ? updated : item));
  if (!done || !task.repeat) return next;
  const repeatKey = `${task.repeatOf || task.id}:${nextRepeatDate(task.dueDate, task.repeat, today)}`;
  if (tasks.some((item) => item.repeatKey === repeatKey)) return next;
  const { completedAt, comments, ...rest } = task;
  const born = {
    ...rest,
    id: newId(), done: false, completedAt: null, createdAt: stamp, updatedAt: stamp,
    dueDate: nextRepeatDate(task.dueDate, task.repeat, today),
    checklist: (task.checklist || []).map((item) => ({ ...item, done: false })),
    repeatOf: task.repeatOf || task.id, repeatKey,
    listId: current?.role === 'done' ? '' : task.listId,
  };
  return [...next, born];
}

/** Estado del vencimiento, como en la tarjeta: vencida, hoy, en los próximos 3 días, más adelante. */
export function dueState(task = {}, today = arToday()) {
  if (!task.dueDate) return '';
  if (task.done) return 'done';
  if (task.dueDate < today) return 'overdue';
  if (task.dueDate === today) return 'today';
  if (task.dueDate <= addDays(today, 3)) return 'soon';
  return 'later';
}

export function checklistProgress(task = {}) {
  const items = (task.checklist || []).filter((item) => item && String(item.text || '').trim());
  return { done: items.filter((item) => item.done).length, total: items.length };
}

/** Nuevo texto anotado en una tarjeta (comentario/actividad). */
export function addComment(task, text, { stamp = new Date().toISOString(), id = () => globalThis.crypto.randomUUID(), by = '' } = {}) {
  const clean = String(text || '').trim();
  if (!clean) return task;
  return { ...task, comments: [...(task.comments || []), { id: id(), text: clean.slice(0, 4000), at: stamp, by }], updatedAt: stamp };
}

/** Una tarjeta nueva en una lista (al final). */
export function newCard({ title, boardId, listId, cards = [], boards = [], columns = [], stamp = new Date().toISOString(), id = () => globalThis.crypto.randomUUID(), extra = {} }) {
  const board = boards.find((item) => item.id === boardId);
  const column = columns.find((item) => item.id === listId);
  return {
    id: id(), title: String(title || '').trim().slice(0, 300), boardId, listId, pos: posForIndex(cards, cards.length),
    clientId: '', company: '', dueDate: '', priority: 'Media', cadence: 'Tablero', trigger: '',
    labels: [], checklist: [], comments: [], description: '', repeat: '',
    done: column?.role === 'done', completedAt: column?.role === 'done' ? stamp : null,
    private: Boolean(board?.private), createdAt: stamp, updatedAt: stamp, ...extra,
  };
}

// ---------- «Che Felipe»: el empujón del día ----------

/**
 * Resumen del día para arrancar: qué vence, qué está atrasado, qué espera respuesta hace días, qué quedó sin
 * ordenar en la Bandeja y qué posventa toca. Sin IA: solo cuenta lo que hay en sus tableros.
 */
export function dailyNudge({ tasks = [], boards = [], columns = [], today = arToday() } = {}) {
  const live = tasks.filter((task) => onBoard(task, today) && !task.done);
  const colById = new Map(columns.map((column) => [column.id, column]));
  const listOf = (task) => colById.get(listIdOf(task, boardColumnsOf(columns, boardIdOf(task, boards))));
  const overdue = live.filter((task) => dueState(task, today) === 'overdue');
  const dueToday = live.filter((task) => dueState(task, today) === 'today');
  const posventa = live.filter((task) => task.source === 'posventa' && (!task.dueDate || task.dueDate <= today));
  const waiting = live.filter((task) => /esperando/i.test(listOf(task)?.name || '') && String(task.updatedAt || task.createdAt || '').slice(0, 10) <= addDays(today, -3));
  const inbox = live.filter((task) => listOf(task)?.role === 'inbox');
  const stale = live.filter((task) => !task.dueDate && String(task.updatedAt || task.createdAt || '').slice(0, 10) <= addDays(today, -14));
  const byDue = (a, b) => String(a.dueDate || '').localeCompare(String(b.dueDate || ''));
  const items = [
    ...overdue.sort(byDue).map((task) => ({ task, why: `venció el ${shortDate(task.dueDate)}` })),
    ...dueToday.map((task) => ({ task, why: 'vence hoy' })),
    ...posventa.filter((task) => !overdue.includes(task) && !dueToday.includes(task)).map((task) => ({ task, why: 'posventa: llamalo' })),
    ...waiting.filter((task) => !overdue.includes(task) && !dueToday.includes(task)).map((task) => ({ task, why: 'esperando respuesta hace días: insistí' })),
  ];
  const seen = new Set();
  const unique = items.filter(({ task }) => (seen.has(task.id) ? false : seen.add(task.id)));
  return {
    counts: { overdue: overdue.length, today: dueToday.length, posventa: posventa.length, waiting: waiting.length, inbox: inbox.length, stale: stale.length },
    items: unique.slice(0, 8),
    more: Math.max(0, unique.length - 8),
    calm: !unique.length && !inbox.length,
  };
}

export function shortDate(date = '') {
  const [, m, d] = String(date).split('-');
  return d && m ? `${Number(d)}/${Number(m)}` : '';
}

export function nudgeTitle(nudge, name = '') {
  const who = String(name || '').trim().split(/\s+/)[0];
  const hi = who ? `Che ${who}` : 'Che';
  if (nudge.calm) return `${hi}, hoy no tenés nada vencido. Buen momento para prospectar o para ordenar la semana.`;
  const parts = [];
  if (nudge.counts.overdue) parts.push(`${nudge.counts.overdue} ${nudge.counts.overdue === 1 ? 'atrasada' : 'atrasadas'}`);
  if (nudge.counts.today) parts.push(`${nudge.counts.today} para hoy`);
  if (nudge.counts.posventa) parts.push(`${nudge.counts.posventa} de posventa`);
  if (nudge.counts.waiting) parts.push(`${nudge.counts.waiting} esperando respuesta`);
  if (!parts.length && nudge.counts.inbox) return `${hi}, tenés ${nudge.counts.inbox} ${nudge.counts.inbox === 1 ? 'cosa anotada' : 'cosas anotadas'} sin ordenar en la Bandeja: ponele fecha o pasala a una lista.`;
  return `${hi}, hoy tenés ${joinEs(parts)}.`;
}

const joinEs = (parts) => (parts.length < 2 ? parts.join('') : `${parts.slice(0, -1).join(', ')} y ${parts.at(-1)}`);

// ---------- Posventa automática después de una entrega ----------

const norm = (text = '') => String(text || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\b(s\.?a\.?|s\.?r\.?l\.?|sas)\b/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();
const digits = (text = '') => String(text || '').replace(/\D/g, '');

function businessDaysAfter(date, n) {
  let next = date;
  let left = n;
  while (left > 0) {
    next = addDays(next, 1);
    if (![0, 6].includes(new Date(`${next}T12:00:00Z`).getUTCDay())) left -= 1;
  }
  return next;
}

/**
 * Tarjetas de posventa para los pedidos que ya se entregaron (o salieron por expreso) en los últimos 10 días.
 * Una por cliente y semana (id fijo `posventa-<cliente>-<lunes>`): si la persona la borra, no vuelve (queda en
 * deletedRecordIds). Vence 3 días hábiles después de la entrega.
 */
export function posventaCards(pedidos = [], { tasks = [], deletedIds = [], clients = [], today = arToday(), stamp = new Date().toISOString(), columns = [] } = {}) {
  const have = new Set([...tasks.map((task) => task.id), ...deletedIds]);
  const inbox = boardColumnsOf(columns, WORK_BOARD).find((column) => column.role === 'inbox');
  const byCuit = new Map(clients.filter((client) => digits(client.cuit).length === 11).map((client) => [digits(client.cuit), client]));
  const byName = new Map(clients.map((client) => [norm(client.company), client]));
  const groups = new Map();
  for (const pedido of pedidos) {
    if (!['entregado', 'despachado'].includes(pedido.estado)) continue;
    const day = String(pedido.fecha_entrega || pedido.fecha_despacho || pedido.estado_desde || '').slice(0, 10);
    if (!day || day < addDays(today, -10) || day > today) continue;
    const who = digits(pedido.cuit).length === 11 ? `cuit${digits(pedido.cuit)}` : norm(pedido.cliente).replace(/ /g, '-').slice(0, 40);
    if (!who) continue;
    const monday = mondayOf(day);
    const id = `posventa-${who}-${monday}`;
    if (have.has(id)) continue;
    const entry = groups.get(id) || { id, pedidos: [], day };
    entry.pedidos.push(pedido);
    if (day > entry.day) entry.day = day;
    groups.set(id, entry);
  }
  return [...groups.values()].map(({ id, pedidos: list, day }) => {
    const first = list[0];
    const client = byCuit.get(digits(first.cuit)) || byName.get(norm(first.cliente)) || null;
    const remitos = list.map((pedido) => pedido.n_remito || pedido.codigo).filter(Boolean);
    return {
      id, source: 'posventa', boardId: WORK_BOARD, listId: inbox?.id || '', private: false,
      title: `Posventa: ${client?.company || first.cliente || 'cliente'}`,
      company: client?.company || first.cliente || '', clientId: client?.id || '',
      dueDate: businessDaysAfter(day, 3), priority: 'Media', cadence: 'Posventa',
      trigger: `Le ${first.estado === 'entregado' ? 'entregamos' : 'despachamos'} el ${shortDate(day)}${remitos.length ? ` (remito ${remitos.join(', ')})` : ''}. Un llamado corto después de la entrega fideliza y abre la próxima compra.`,
      description: [`Pedido ${first.estado === 'entregado' ? 'entregado' : 'despachado'} el ${shortDate(day)}.`, remitos.length ? `Remito: ${remitos.join(', ')}.` : '', first.telefono ? `Teléfono del pedido: ${first.telefono}.` : ''].filter(Boolean).join('\n'),
      labels: ['t-posventa'],
      checklist: [
        { id: `${id}-1`, text: '¿Llegó bien y completo?', done: false },
        { id: `${id}-2`, text: '¿Ya lo usó? ¿Cómo le fue?', done: false },
        { id: `${id}-3`, text: '¿Necesita algo más? ¿Cuándo vuelve a comprar?', done: false },
      ],
      comments: [], repeat: '', done: false, completedAt: null, createdAt: stamp, updatedAt: stamp,
    };
  });
}

function mondayOf(date) {
  const day = new Date(`${date}T12:00:00Z`).getUTCDay();
  return addDays(date, -((day + 6) % 7));
}

/** Las tareas que nunca salen del espacio de la persona hacia el asistente ni a otro lado: las de tableros personales. */
export const isPrivateTask = (task = {}, privateBoardIds = null) => Boolean(task.private) || Boolean(privateBoardIds && task.boardId && privateBoardIds.has(task.boardId));
export const privateBoardIds = (boards = []) => new Set(boards.filter((board) => board?.private).map((board) => board.id));

/** «Empezar de cero»: archiva las tareas viejas que no están en ningún tablero (no borra nada; se pueden recuperar). */
export function archiveLegacy(tasks = [], { stamp = new Date().toISOString() } = {}) {
  let count = 0;
  const next = tasks.map((task) => {
    if (task.boardId || task.archived || task.done || task.kind === 'evento') return task;
    count += 1;
    // Hecha + archivada: así tampoco aparece en el Inicio ni en el Calendario. autoClosed = no la cuenta el Cierre del día.
    return { ...task, archived: true, archivedAt: stamp, done: true, completedAt: stamp, autoClosed: true, updatedAt: stamp };
  });
  return { tasks: next, count };
}

export const legacyCount = (tasks = []) => tasks.filter((task) => !task.boardId && !task.archived && !task.done && task.kind !== 'evento').length;

export { arAddDays };
