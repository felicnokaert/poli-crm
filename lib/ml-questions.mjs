// Responder preguntas de Mercado Libre desde la app (04/12, hoja de ruta: «sin ir a Administrado; las atiende Brenda»).
// action 'ml-preguntas' de /api/admin-users. Solo para quien tiene Mercado Libre → Preguntas (mercadolibre.preguntas:
// administradores y perfil Comercial de fábrica; a otros se les tilda en «Qué ve»). Expedición nunca.
//  - op 'list': las pendientes de las 6 cuentas con los datos de su publicación. Sin la tabla (migración sin aplicar),
//    las trae EN VIVO de Mercado Libre (needsTable: true, la pantalla avisa «falta activar»).
//  - op 'refresh': vuelve a leer de Mercado Libre las pendientes de todas las cuentas y las guarda.
//  - op 'answer': POST /answers con el token de la cuenta dueña. Antes relee la pregunta (si ya la respondieron desde
//    otro lado, no se manda dos veces) y valida el texto. Queda registrado quién respondió y cuándo (en la tabla y en
//    crm_system_status «ml-answers-log», últimas 300).
// Es lo ÚNICO que este módulo escribe en Mercado Libre.
import { db, freshToken } from './mercadolibre.mjs';
import { scopeAllows, scopeFor } from './assistant-scope.mjs';
import { roleChildAllows } from '../src/poliplast-app-plan.mjs';
import { MAX_ANSWER, PENDING_TABLE, QUESTIONS_PERMISSION, answerProblems, pendingRow } from '../src/ml-question-rules.mjs';
import { fetchUnanswered, isMissingTable, syncPendingQuestions } from './ml-questions-sync.mjs';

const API = 'https://api.mercadolibre.com';
export const ANSWER_LOG_KEY = 'ml-answers-log';
// 04/12 (test dirigido): última vez que se releyeron las pendientes de todas las cuentas. Mientras Mercado Libre no
// mande avisos (falta configurar la URL de notificaciones) la tabla solo se llenaba con el cron diario o el botón
// «Actualizar»: al abrir la pantalla se veía «Todas respondidas» aunque hubiera preguntas. Ahora, si la última lectura
// tiene más de SYNC_MAX_AGE_MS (o nunca se hizo), 'list' relee de Mercado Libre antes de mostrar.
export const SYNC_KEY = 'ml-questions-sync';
export const SYNC_MAX_AGE_MS = 15 * 60000;

async function lastSyncAt(store) {
  try {
    const rows = await store.select(`crm_system_status?select=key,last_run_at&key=eq.${SYNC_KEY}`);
    const row = (rows || []).find((item) => item?.key === SYNC_KEY);
    const at = Date.parse(row?.last_run_at || '');
    return Number.isFinite(at) ? at : 0;
  } catch { return 0; }
}

async function markSynced(store, at, detail) {
  try { await store.upsert('crm_system_status', [{ key: SYNC_KEY, ok: true, last_run_at: at, detail }]); } catch { /* sin marca: la próxima vez relee */ }
}
const ITEM_COLUMNS = 'id,seller_id,title,permalink,status,price,currency,available_quantity,thumbnail,sku';

/** ¿Puede ver y responder las preguntas? Administrador, o Mercado Libre + la pestaña Preguntas (perfil o tildada). */
export function scopeCanAnswer(scope) {
  if (!scope) return false;
  if (scope.admin) return true;
  if (!scope.known) return false;
  if (scope.denied?.has('mercadolibre') || scope.denied?.has(QUESTIONS_PERMISSION)) return false;
  if (scope.granted?.has(QUESTIONS_PERMISSION)) return true;
  if (!scope.role || !scopeAllows(scope, 'mercadolibre')) return false;
  return roleChildAllows(scope.role, QUESTIONS_PERMISSION, scope.roleChanges || {});
}

async function mlJson(http, path, token, init = {}) {
  const response = await http(`${API}${path}`, { ...init, headers: { Authorization: `Bearer ${token}`, Accept: 'application/json', ...(init.headers || {}) }, signal: AbortSignal.timeout(15000) });
  let body = null;
  try { body = await response.json(); } catch { body = null; }
  return { ok: response.ok, status: response.status, body };
}

// Mensaje de Mercado Libre en palabras simples (sin el token ni nada interno).
export function mlAnswerError(status, body) {
  const raw = String(body?.message || body?.error || '').slice(0, 200);
  if (/contact|phone|mail|link|url|forbidden_words|moderat/i.test(raw)) return 'Mercado Libre no aceptó la respuesta: parece tener datos de contacto o un link. Sacalos y probá de nuevo.';
  if (/already|answered|ya fue/i.test(raw)) return 'Esa pregunta ya estaba respondida.';
  if (status === 401 || status === 403) return 'Mercado Libre no dejó responder con esta cuenta (falta el permiso de escritura o hay que reconectarla).';
  if (status === 404) return 'La pregunta ya no existe (la borraron o la cerró Mercado Libre).';
  if (status === 429) return 'Mercado Libre pidió esperar un momento. Probá de nuevo en un minuto.';
  return `Mercado Libre no aceptó la respuesta (HTTP ${status}${raw ? `: ${raw}` : ''}).`;
}

async function itemsFor(store, ids) {
  const out = {};
  const unique = [...new Set(ids.filter((id) => /^MLA\d+$/.test(id)))];
  for (let index = 0; index < unique.length; index += 100) {
    const rows = await store.select(`ml_items?select=${ITEM_COLUMNS}&id=in.(${unique.slice(index, index + 100).join(',')})`).catch(() => []);
    for (const row of rows || []) out[row.id] = row;
  }
  return out;
}

async function appendLog(store, entry) {
  try {
    const current = (await store.select(`crm_system_status?select=detail&key=eq.${ANSWER_LOG_KEY}`))?.[0]?.detail || {};
    const log = [entry, ...(Array.isArray(current.log) ? current.log : [])].slice(0, 300);
    await store.upsert('crm_system_status', [{ key: ANSWER_LOG_KEY, ok: true, last_run_at: entry.at, detail: { log } }]);
  } catch { /* el registro no frena la respuesta (igual queda en la tabla) */ }
}

/** Pendientes en vivo de todas las cuentas (cuando la tabla no existe). */
async function liveRows(accounts, environment, http, store) {
  const rows = [];
  const errors = [];
  for (const account of accounts) {
    try {
      const token = await freshToken(account, environment, http, store);
      const { questions } = await fetchUnanswered(account, token, http);
      rows.push(...questions.map((question) => pendingRow({ ...question, status: question.status || 'UNANSWERED' }, account.seller_id)).filter((row) => row?.status === 'pendiente'));
    } catch (error) {
      errors.push(`${account.nickname || account.seller_id}: ${String(error?.message || error).slice(0, 140)}`);
    }
  }
  return { rows, errors };
}

export async function mlQuestionsAdmin(request, environment = process.env, http = fetch, { authenticate, scope: scopeOf = scopeFor, store: injectedStore = null, now = () => new Date().toISOString() } = {}) {
  const caller = await authenticate(request, environment, http);
  if (!caller?.id) return { status: 401, body: { error: 'Sesión no autorizada.' } };
  const scope = await scopeOf(caller.email, environment, http);
  if (!scopeCanAnswer(scope)) return { status: 403, body: { error: 'Preguntas de Mercado Libre: no está habilitado para tu cuenta.' } };
  if (!environment.ML_CLIENT_ID || !environment.ML_CLIENT_SECRET) return { status: 503, body: { error: 'Falta la conexión con Mercado Libre.' } };
  const store = injectedStore || db(environment, http);
  const op = request.body?.op || 'list';
  try {
    const accounts = await store.select('ml_accounts?select=*&order=nickname');
    const nicknames = Object.fromEntries(accounts.map((account) => [String(account.seller_id), account.nickname || String(account.seller_id)]));

    if (op === 'list' || op === 'refresh') {
      const errors = [];
      let needsTable = false;
      let rows = [];
      const stale = op === 'list' && Date.parse(now()) - (await lastSyncAt(store)) > SYNC_MAX_AGE_MS;
      if (op === 'refresh' || stale) {
        let synced = 0;
        for (const account of accounts) {
          try {
            const token = await freshToken(account, environment, http, store);
            await syncPendingQuestions(account, token, { http, store, now });
            synced += 1;
          } catch (error) {
            if (isMissingTable(error)) { needsTable = true; break; }
            errors.push(`${account.nickname || account.seller_id}: ${String(error?.message || error).slice(0, 140)}`);
          }
        }
        if (!needsTable && synced) await markSynced(store, now(), { accounts: synced, errors: errors.length });
      }
      if (!needsTable) {
        try {
          rows = await store.select(`${PENDING_TABLE}?select=id,seller_id,item_id,question,asked_at,status&status=eq.pendiente&order=asked_at.asc&limit=500`);
        } catch (error) {
          if (!isMissingTable(error)) throw error;
          needsTable = true;
        }
      }
      if (needsTable) {
        const live = await liveRows(accounts, environment, http, store);
        rows = live.rows;
        errors.push(...live.errors);
      }
      const items = await itemsFor(store, rows.map((row) => row.item_id));
      return { status: 200, body: { ok: true, rows, items, nicknames, needsTable, errors } };
    }

    if (op === 'answer') {
      const questionId = String(request.body?.questionId || '');
      const text = String(request.body?.text || '').trim();
      if (!/^\d{3,20}$/.test(questionId)) return { status: 400, body: { error: 'Pregunta inválida.' } };
      const problems = answerProblems(text);
      if (problems.length) return { status: 400, body: { error: problems[0], problems } };
      // La cuenta dueña: la de la tabla o la que manda la pantalla (siempre una de las nuestras).
      let sellerId = String(request.body?.sellerId || '');
      try {
        const saved = await store.select(`${PENDING_TABLE}?select=seller_id&id=eq.${questionId}`);
        if (saved?.[0]?.seller_id) sellerId = String(saved[0].seller_id);
      } catch (error) { if (!isMissingTable(error)) throw error; }
      const account = accounts.find((row) => String(row.seller_id) === sellerId);
      if (!account) return { status: 404, body: { error: 'No encontré la cuenta de esa pregunta.' } };
      const token = await freshToken(account, environment, http, store);
      // Se relee la pregunta: si ya la respondieron (desde ML, Administrado u otra persona), no se manda dos veces.
      const current = await mlJson(http, `/questions/${questionId}?api_version=4`, token);
      if (!current.ok) return { status: 502, body: { error: mlAnswerError(current.status, current.body) } };
      if (String(current.body?.seller_id || sellerId) !== sellerId) return { status: 403, body: { error: 'Esa pregunta no es de esta cuenta.' } };
      if (current.body?.answer?.text || String(current.body?.status || '').toUpperCase() !== 'UNANSWERED') {
        await store.patch(PENDING_TABLE, `id=eq.${questionId}&status=eq.pendiente`, { status: current.body?.answer?.text ? 'respondida' : 'cerrada', answer: current.body?.answer?.text ? String(current.body.answer.text).slice(0, 4000) : null, answered_via: 'ml', synced_at: now() }).catch(() => null);
        return { status: 409, body: { error: current.body?.answer?.text ? 'Esa pregunta ya la respondieron (desde Mercado Libre o por otra persona).' : 'Mercado Libre ya cerró esa pregunta.', answered: true } };
      }
      const sent = await mlJson(http, '/answers', token, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ question_id: Number(questionId), text: text.slice(0, MAX_ANSWER) }) });
      if (!sent.ok) {
        console.error('ml-answer', sent.status, String(sent.body?.message || sent.body?.error || '').slice(0, 160));
        return { status: 502, body: { error: mlAnswerError(sent.status, sent.body) } };
      }
      const at = now();
      const by = String(caller.email || '').toLowerCase();
      const itemId = String(current.body?.item_id || '');
      // Queda registrado quién y cuándo (la tabla puede no existir todavía: el registro de crm_system_status igual queda).
      await store.patch(PENDING_TABLE, `id=eq.${questionId}`, { status: 'respondida', answer: text.slice(0, 4000), answered_at: at, answered_by_email: by, answered_via: 'app', synced_at: at }).catch(() => null);
      // También al conocimiento del asistente (ml_questions guarda las respondidas).
      await store.upsert('ml_questions', [{ id: questionId, seller_id: sellerId, item_id: itemId, question: String(current.body?.text || '').slice(0, 4000), answer: text.slice(0, 4000), asked_at: current.body?.date_created || null, answered_at: at, synced_at: at }]).catch(() => null);
      await appendLog(store, { id: questionId, seller: nicknames[sellerId] || sellerId, item: itemId, by, at, chars: text.length });
      return { status: 200, body: { ok: true, id: questionId, answeredAt: at, by } };
    }

    if (op === 'log') {
      const detail = (await store.select(`crm_system_status?select=detail&key=eq.${ANSWER_LOG_KEY}`).catch(() => []))?.[0]?.detail || {};
      return { status: 200, body: { ok: true, log: Array.isArray(detail.log) ? detail.log.slice(0, 100) : [] } };
    }

    return { status: 400, body: { error: 'Operación desconocida.' } };
  } catch (error) {
    return { status: 502, body: { error: `No se pudo completar: ${String(error?.message || error).slice(0, 180)}` } };
  }
}
