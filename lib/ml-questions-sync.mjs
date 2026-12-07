// Preguntas de Mercado Libre SIN responder (04/12): copia en ml_questions_pending (una fila por pregunta, sin quién preguntó).
// La llenan el aviso en tiempo real (lib/ml-notifications.mjs, tema questions), el refresco diario por cuenta
// (dailyMercadoLibreRefresh) y el botón «Actualizar» de la pantalla. ml_questions sigue guardando SOLO las respondidas
// (es el conocimiento del asistente): las pendientes van aparte para no ensuciarlo.
// Sin imports del resto de lib/ a propósito (lo importan mercadolibre.mjs y ml-notifications.mjs sin ciclos).
import { PENDING_TABLE, pendingRow } from '../src/ml-question-rules.mjs';

const API = 'https://api.mercadolibre.com';
const PAGE = 50;
const MAX_PAGES = 10;

/** ¿El error es porque la tabla todavía no existe (migración sin aplicar)? */
export const isMissingTable = (error) => /ml_questions_pending|42P01|PGRST205|does not exist|schema cache/i.test(String(error?.message || error || ''));

async function getJson(http, path, token) {
  const response = await http(`${API}${path}`, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' }, signal: AbortSignal.timeout(12000) });
  if (!response.ok) {
    let detail = '';
    try { detail = (await response.text()).slice(0, 160); } catch { /* sin detalle */ }
    throw new Error(`Mercado Libre (${path.split('?')[0].replace(/\d{5,}/g, '…')}): HTTP ${response.status} ${detail}`.trim());
  }
  return response.json();
}

/** Todas las preguntas sin responder de una cuenta, en vivo (hasta 500). { questions, complete }. */
export async function fetchUnanswered(account, token, http) {
  const questions = [];
  let complete = false;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const body = await getJson(http, `/questions/search?seller_id=${encodeURIComponent(account.seller_id)}&status=UNANSWERED&sort_fields=date_created&sort_types=ASC&limit=${PAGE}&offset=${page * PAGE}&api_version=4`, token);
    const list = Array.isArray(body?.questions) ? body.questions : [];
    questions.push(...list);
    const total = Number(body?.total ?? body?.paging?.total);
    if (list.length < PAGE || (Number.isFinite(total) && questions.length >= total)) { complete = true; break; }
  }
  return { questions, complete };
}

/** Ids (de los pedidos) que alguien sacó a mano de la lista: answered_via 'a-mano'. Si la consulta falla, ninguno. */
export async function closedByHand(store, ids = []) {
  const valid = ids.map(String).filter((id) => /^\d{3,20}$/.test(id));
  const out = new Set();
  for (let index = 0; index < valid.length; index += 100) {
    try {
      const saved = await store.select(`${PENDING_TABLE}?select=id&answered_via=eq.a-mano&id=in.(${valid.slice(index, index + 100).join(',')})`);
      for (const row of saved || []) out.add(String(row.id));
    } catch { /* sin dato: sigue como siempre */ }
  }
  return out;
}

/**
 * Sincroniza las pendientes de una cuenta: guarda las nuevas y, si la lista vino completa, marca como respondidas las que
 * ya no están (las contestaron desde Mercado Libre o Administrado). Lanza si la tabla no existe (el llamador decide).
 */
export async function syncPendingQuestions(account, token, { http, store, now = () => new Date().toISOString(), recheckMax = 15, deadline = 0 }) {
  const { questions, complete } = await fetchUnanswered(account, token, http);
  const all = questions.map((question) => pendingRow({ ...question, status: question.status || 'UNANSWERED' }, account.seller_id, now())).filter((row) => row && row.status === 'pendiente');
  // 7/12 (Felipe: «esa pregunta está respondida»): las que alguien sacó a mano de la lista (respondidas por otro lado)
  // no vuelven aunque Mercado Libre las siga dando como sin responder.
  const handled = await closedByHand(store, all.map((row) => row.id));
  const rows = all.filter((row) => !handled.has(row.id));
  if (rows.length) await store.upsert(PENDING_TABLE, rows);
  let closed = 0;
  if (complete) {
    const live = new Set(rows.map((row) => row.id));
    const saved = await store.select(`${PENDING_TABLE}?select=id&status=eq.pendiente&seller_id=eq.${encodeURIComponent(account.seller_id)}&limit=1000`);
    const gone = (saved || []).map((row) => String(row.id)).filter((id) => !live.has(id));
    for (let index = 0; index < gone.length; index += 100) {
      await store.patch(PENDING_TABLE, `id=in.(${gone.slice(index, index + 100).join(',')})&status=eq.pendiente`, { status: 'respondida', answered_via: 'ml', synced_at: now() });
    }
    closed = gone.length;
  }
  const rechecked = await recheckOldPending(account, token, { http, store, now, max: recheckMax, deadline });
  return { pending: rows.length - rechecked.closed, closed: closed + rechecked.closed, complete, rechecked: rechecked.checked };
}

/**
 * 6/12 (Felipe: «siguen trayendo preguntas viejas»): las pendientes de más de 24 h se vuelven a leer UNA por UNA
 * (GET /questions/{id}). Si ya tienen respuesta (Brenda desde ML o Administrado), si las cerraron, las borraron o Mercado
 * Libre las sacó de la publicación, dejan de estar pendientes. Las más viejas primero; como mucho `max` por cuenta.
 */
export async function recheckOldPending(account, token, { http, store, now = () => new Date().toISOString(), max = 15, deadline = 0, minAgeMs = 24 * 3600000 } = {}) {
  const out = { checked: 0, closed: 0 };
  if (!max) return out;
  const before = new Date(Date.parse(now()) - minAgeMs).toISOString();
  let saved = [];
  try {
    saved = await store.select(`${PENDING_TABLE}?select=id&status=eq.pendiente&seller_id=eq.${encodeURIComponent(account.seller_id)}&asked_at=lt.${encodeURIComponent(before)}&order=asked_at.asc&limit=${max}`);
  } catch { return out; }
  for (const { id } of saved || []) {
    if (deadline && Date.now() > deadline) break;
    if (!/^\d{3,20}$/.test(String(id))) continue;
    let response;
    try {
      response = await http(`${API}/questions/${id}?api_version=4`, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' }, signal: AbortSignal.timeout(10000) });
    } catch { continue; }
    out.checked += 1;
    if (response.status === 404) {
      await store.patch(PENDING_TABLE, `id=eq.${id}&status=eq.pendiente`, { status: 'cerrada', synced_at: now() }).catch(() => null);
      out.closed += 1;
      continue;
    }
    if (!response.ok) continue;
    let question = null;
    try { question = await response.json(); } catch { continue; }
    const state = await saveQuestionState({ ...question, id: question?.id || id }, account.seller_id, store, now()).catch(() => 'error');
    if (state === 'respondida' || state === 'cerrada') out.closed += 1;
  }
  return out;
}

/**
 * Aviso en tiempo real de una pregunta (ya leída con /questions/{id}): si sigue sin responder queda pendiente; si ya
 * tiene respuesta (o la cerraron) deja de estar pendiente y el aviso de la campanita se va solo.
 * Devuelve 'pendiente' | 'respondida' | 'cerrada' | 'sin tabla'.
 */
export async function saveQuestionState(question, sellerId, store, now = new Date().toISOString()) {
  const row = pendingRow(question, sellerId, now);
  if (!row) return 'sin dato';
  try {
    if (row.status === 'pendiente') {
      if ((await closedByHand(store, [row.id])).has(row.id)) return 'cerrada';
      await store.upsert(PENDING_TABLE, [row]);
    } else {
      const values = { status: row.status, synced_at: now };
      if (question?.answer?.text) Object.assign(values, { answer: String(question.answer.text).slice(0, 4000), answered_at: question.answer.date_created || now, answered_via: 'ml' });
      // Solo si estaba pendiente: si se respondió desde la app, ya quedó con quién y cuándo (no se pisa).
      await store.patch(PENDING_TABLE, `id=eq.${encodeURIComponent(row.id)}&status=eq.pendiente`, values);
    }
    return row.status;
  } catch (error) {
    if (isMissingTable(error)) return 'sin tabla';
    throw error;
  }
}
