// Historial de preguntas de Mercado Libre (04/12, pedido de Felipe): las respondidas en Mercado Libre (ml_questions,
// también las que se mandan desde la app) y las pendientes (ml_questions_pending), con filtros y paginado.
// Reglas compartidas por la pantalla (src/MlQuestionsHistory.jsx) y el servidor (lib/ml-questions.mjs op 'history').
// Sin imports a propósito: lo usan el navegador y el servidor.

export const HISTORY_PAGE = 25;
export const HISTORY_MAX_PAGES = 40; // 1.000 preguntas por búsqueda: para más, achicar el rango.

export const RANGES = [
  { id: 'hoy', label: 'Hoy' },
  { id: '7dias', label: 'Últimos 7 días' },
  { id: 'semana-pasada', label: 'Semana pasada' },
  { id: 'mes', label: 'Este mes' },
  { id: 'mes-pasado', label: 'Mes pasado' },
  { id: 'todo', label: 'Todo' },
  { id: 'fechas', label: 'Elegir fechas' },
];

export const STATUSES = [
  { id: 'todas', label: 'Todas' },
  { id: 'respondidas', label: 'Respondidas' },
  { id: 'pendientes', label: 'Sin responder' },
];

// Argentina no tiene horario de verano: siempre UTC−3.
const AR_OFFSET = 3 * 3600000;
const arDay = (ms) => new Date(ms - AR_OFFSET).toISOString().slice(0, 10);
const arMidnight = (day) => new Date(`${day}T00:00:00-03:00`).toISOString();
const addDays = (day, days) => arDay(Date.parse(`${day}T12:00:00-03:00`) + days * 86400000);
const validDay = (value) => /^\d{4}-\d{2}-\d{2}$/.test(String(value || '')) && Number.isFinite(Date.parse(`${value}T00:00:00-03:00`));

/** Rango de fechas (horario argentino) → { from, to } en ISO; to es exclusivo. 'todo' → sin límites. */
export function rangeDates(range = '7dias', now = Date.now(), { from: fromDay = '', to: toDay = '' } = {}) {
  const today = arDay(now);
  const end = arMidnight(addDays(today, 1));
  if (range === 'hoy') return { from: arMidnight(today), to: end };
  if (range === '7dias') return { from: arMidnight(addDays(today, -6)), to: end };
  if (range === 'semana-pasada') {
    const weekday = (new Date(`${today}T12:00:00-03:00`).getUTCDay() + 6) % 7; // lunes = 0
    const monday = addDays(today, -weekday);
    return { from: arMidnight(addDays(monday, -7)), to: arMidnight(monday) };
  }
  if (range === 'mes') return { from: arMidnight(`${today.slice(0, 7)}-01`), to: end };
  if (range === 'mes-pasado') {
    const first = `${today.slice(0, 7)}-01`;
    const previous = addDays(first, -1).slice(0, 7);
    return { from: arMidnight(`${previous}-01`), to: arMidnight(first) };
  }
  if (range === 'fechas') {
    const from = validDay(fromDay) ? arMidnight(fromDay) : '';
    const to = validDay(toDay) ? arMidnight(addDays(toDay, 1)) : '';
    return { from, to };
  }
  return { from: '', to: '' };
}

/** Texto de búsqueda seguro para un filtro ilike de PostgREST (sin comas, paréntesis, comillas ni comodines). */
export function safeSearch(text = '', max = 80) {
  return String(text || '').replace(/[,()*"'\\%:;.]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

/** Filtros normalizados (lo que manda la pantalla y valida el servidor). */
export function cleanHistoryFilters(input = {}) {
  const status = STATUSES.some((entry) => entry.id === input.status) ? input.status : 'todas';
  const by = /^(app|ml)$/.test(String(input.by || '')) ? input.by : /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(String(input.by || '')) ? String(input.by).toLowerCase() : '';
  const fromOk = input.from && Number.isFinite(Date.parse(input.from));
  const toOk = input.to && Number.isFinite(Date.parse(input.to));
  return {
    from: fromOk ? new Date(input.from).toISOString() : '',
    to: toOk ? new Date(input.to).toISOString() : '',
    seller: /^\d{1,20}$/.test(String(input.seller || '')) ? String(input.seller) : '',
    item: String(input.item || '').replace(/[^A-Za-z0-9 ._/-]/g, '').trim().slice(0, 60),
    status: by && status === 'todas' ? 'respondidas' : by && status === 'pendientes' ? 'pendientes' : status,
    by,
    text: safeSearch(input.text),
    page: Math.max(0, Math.min(HISTORY_MAX_PAGES - 1, Number.parseInt(input.page, 10) || 0)),
  };
}

/** Une dos listas ya ordenadas por asked_at (más nuevas primero). */
export function mergeByDate(a = [], b = []) {
  const date = (row) => Date.parse(row?.asked_at || row?.answered_at || '') || 0;
  return [...a, ...b].sort((x, y) => date(y) - date(x) || String(y.id).localeCompare(String(x.id)));
}

/** «Respondió Brenda», «Mercado Libre», «Sin responder». */
export function responderLabel(row = {}, names = {}) {
  if (row.status === 'pendiente') return 'Sin responder';
  if (row.by) return names[row.by] || String(row.by).split('@')[0].replace(/^./, (letter) => letter.toUpperCase());
  return 'Mercado Libre';
}

/** Fecha y hora cortas en horario argentino: «04/12 14:35». */
export function shortDate(iso = '') {
  const at = Date.parse(iso || '');
  if (!Number.isFinite(at)) return '';
  const local = new Date(at - AR_OFFSET).toISOString();
  return `${local.slice(8, 10)}/${local.slice(5, 7)}/${local.slice(2, 4)} ${local.slice(11, 16)}`;
}
