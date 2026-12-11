// Responder preguntas de Mercado Libre desde la app (04/12, hoja de ruta: «sin ir a Administrado; las atiende Brenda»).
// action 'ml-preguntas' de /api/admin-users. Solo para quien tiene Mercado Libre → Preguntas (mercadolibre.preguntas:
// administradores y perfil Comercial de fábrica; a otros se les tilda en «Qué ve»). Expedición nunca.
//  - op 'list': las pendientes de las 6 cuentas con los datos de su publicación. Sin la tabla (migración sin aplicar),
//    las trae EN VIVO de Mercado Libre (needsTable: true, la pantalla avisa «falta activar»).
//  - op 'refresh': vuelve a leer de Mercado Libre las pendientes de todas las cuentas y las guarda.
//  - op 'answer': POST /answers con el token de la cuenta dueña. Antes relee la pregunta (si ya la respondieron desde
//    otro lado, no se manda dos veces) y valida el texto. Queda registrado quién respondió y cuándo (en la tabla y en
//    crm_system_status «ml-answers-log», últimas 300).
//  - op 'history': historial con filtros y paginado (respondidas en ML + desde la app, y pendientes). Ver historyQuestions.
// Es lo ÚNICO que este módulo escribe en Mercado Libre.
import { db, freshToken } from './mercadolibre.mjs';
import { scopeAllows, scopeFor } from './assistant-scope.mjs';
import { roleChildAllows } from '../src/poliplast-app-plan.mjs';
import { BLOCKED_ANSWERS_KEY, MAX_ANSWER, PENDING_TABLE, QUESTIONS_PERMISSION, answerPermissionMessage, answerProblems, pendingRow, scopeAbilities } from '../src/ml-question-rules.mjs';
import { answerKey } from '../src/ml-question-suggest.mjs';
import { RULES_KEY, cleanRules } from '../src/ml-keyword-replies.mjs';
import { isAdminEmail } from './admin-users.mjs';
import { fetchUnanswered, isMissingTable, syncPendingQuestions } from './ml-questions-sync.mjs';
import { HISTORY_PAGE, cleanHistoryFilters, mergeByDate } from '../src/ml-question-history.mjs';

const API = 'https://api.mercadolibre.com';
export const ANSWER_LOG_KEY = 'ml-answers-log';
// 04/12 (test dirigido): última vez que se releyeron las pendientes de todas las cuentas. Mientras Mercado Libre no
// mande avisos (falta configurar la URL de notificaciones) la tabla solo se llenaba con el cron diario o el botón
// «Actualizar»: al abrir la pantalla se veía «Todas respondidas» aunque hubiera preguntas. Ahora, si la última lectura
// tiene más de SYNC_MAX_AGE_MS (o nunca se hizo), 'list' relee de Mercado Libre antes de mostrar.
export const SYNC_KEY = 'ml-questions-sync';
// 6/12: 3 min (antes 15): al abrir Preguntas se relee de Mercado Libre si pasaron más de 3 minutos.
export const SYNC_MAX_AGE_MS = 3 * 60000;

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
// 6/12: con 401/403 dice QUÉ cuenta y el paso concreto (según los permisos guardados de esa cuenta).
export function mlAnswerError(status, body, { nickname = '', abilities = null } = {}) {
  const raw = String(body?.message || body?.error || '').slice(0, 200);
  if (/contact|phone|mail|link|url|forbidden_words|moderat/i.test(raw)) return 'Mercado Libre no aceptó la respuesta: parece tener datos de contacto o un link. Sacalos y probá de nuevo.';
  if (/already|answered|ya fue/i.test(raw)) return 'Esa pregunta ya estaba respondida.';
  if (status === 401 || status === 403) return answerPermissionMessage(nickname, abilities || {});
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

export const ANSWER_ERRORS_KEY = 'ml-answers-errors';

/** Permisos guardados de cada cuenta (crm_system_status «ml-scope:<id>», se anotan al renovar el acceso). */
async function abilitiesBySeller(store) {
  try {
    const rows = await store.select('crm_system_status?select=key,detail&key=like.ml-scope:*');
    return Object.fromEntries((rows || []).map((row) => [String(row.key).slice('ml-scope:'.length), scopeAbilities(row?.detail?.scopes || [])]));
  } catch { return {}; }
}

/** Cuando Mercado Libre niega una respuesta, queda anotado (cuenta, paso, código y motivo; nunca el token). */
async function appendError(store, entry) {
  try {
    const current = (await store.select(`crm_system_status?select=detail&key=eq.${ANSWER_ERRORS_KEY}`))?.[0]?.detail || {};
    const log = [entry, ...(Array.isArray(current.log) ? current.log : [])].slice(0, 50);
    await store.upsert('crm_system_status', [{ key: ANSWER_ERRORS_KEY, ok: false, last_run_at: entry.at, detail: { log } }]);
  } catch { /* el registro no frena nada */ }
}

/** Claves de las respuestas marcadas «Esta respuesta está mal: no usarla». */
async function keywordRules(store) {
  try { return cleanRules((await store.select(`crm_system_status?select=detail&key=eq.${RULES_KEY}`))?.[0]?.detail?.rules || []); } catch { return []; }
}

async function blockedEntries(store) {
  try {
    const detail = (await store.select(`crm_system_status?select=detail&key=eq.${BLOCKED_ANSWERS_KEY}`))?.[0]?.detail || {};
    return Array.isArray(detail.entries) ? detail.entries : [];
  } catch { return []; }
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

const ANSWERED_COLUMNS = 'id,seller_id,item_id,question,answer,asked_at,answered_at';
const PENDING_COLUMNS = 'id,seller_id,item_id,question,answer,asked_at,answered_at,answered_by_email,answered_via,status';

/** Publicaciones que coinciden con «publicación o SKU»: MLA exacto, SKU o título que lo contienen, o SKU de variación. */
async function itemIdsFor(store, query) {
  if (/^MLA\d+$/i.test(query)) return [query.toUpperCase()];
  const like = encodeURIComponent(`*${query.replace(/\s+/g, '*')}*`);
  const ids = new Set();
  const rows = await store.select(`ml_items?select=id&or=(sku.ilike.${like},title.ilike.${like})&limit=300`).catch(() => []);
  for (const row of rows || []) ids.add(row.id);
  if (!/\s/.test(query)) {
    const variation = await store.select(`ml_items?select=id&variation_skus=cs.${encodeURIComponent(JSON.stringify([{ sku: query.toUpperCase() }]))}&limit=100`).catch(() => []);
    for (const row of variation || []) ids.add(row.id);
  }
  return [...ids].slice(0, 300);
}

function filterPath({ from, to, seller, text }, ids) {
  const parts = [];
  if (from) parts.push(`asked_at=gte.${encodeURIComponent(from)}`);
  if (to) parts.push(`asked_at=lt.${encodeURIComponent(to)}`);
  if (seller) parts.push(`seller_id=eq.${seller}`);
  if (ids) parts.push(`item_id=in.(${ids.join(',')})`);
  if (text) {
    const like = encodeURIComponent(`*${text.replace(/\s+/g, '*')}*`);
    parts.push(`or=(question.ilike.${like},answer.ilike.${like})`);
  }
  return parts.join('&');
}

const ORDER = 'order=asked_at.desc.nullslast,id.desc';

/**
 * Historial de preguntas: respondidas (ml_questions: lo respondido en Mercado Libre, en Administrado o desde la app) y
 * sin responder (ml_questions_pending). Filtros: fechas (preguntadas en el rango), cuenta, publicación o SKU, estado,
 * quién respondió (desde la app = ml_questions_pending con answered_via 'app'; Mercado Libre = el resto) y texto.
 */
export async function historyQuestions(store, input = {}) {
  const filters = cleanHistoryFilters(input);
  const { page, status, by } = filters;
  const size = HISTORY_PAGE;
  const upto = (page + 1) * size;
  let ids = null;
  if (filters.item) {
    ids = await itemIdsFor(store, filters.item);
    if (!ids.length) return { rows: [], total: 0, page, pageSize: size, filters, needsTable: false, responders: [] };
  }
  const base = filterPath(filters, ids);
  let needsTable = false;
  const safePending = async (path) => {
    try { return await store.select(path); } catch (error) { if (isMissingTable(error)) { needsTable = true; return []; } throw error; }
  };
  const safeCount = async (path) => {
    try { return await store.count(path); } catch (error) { if (isMissingTable(error)) { needsTable = true; return 0; } throw error; }
  };
  // Lo respondido desde la app (con quién): lo da la tabla de pendientes y, de respaldo, el registro de respuestas.
  const log = ((await store.select(`crm_system_status?select=detail&key=eq.${ANSWER_LOG_KEY}`).catch(() => []))?.[0]?.detail?.log) || [];
  const logBy = new Map((Array.isArray(log) ? log : []).filter((entry) => entry?.id && entry?.by).map((entry) => [String(entry.id), String(entry.by)]));
  const responders = [...new Set([...logBy.values()])].sort();

  let rows = [];
  let total = 0;
  if (by === 'app' || (by && by !== 'ml')) {
    const who = by === 'app' ? '' : `&answered_by_email=eq.${encodeURIComponent(by)}`;
    const path = `${PENDING_TABLE}?select=${PENDING_COLUMNS}&status=eq.respondida&answered_via=eq.app${who}${base ? `&${base}` : ''}`;
    rows = (await safePending(`${path}&${ORDER}&limit=${size}&offset=${page * size}`)).map((row) => ({ ...row, status: 'respondida', by: row.answered_by_email || '', via: 'app' }));
    total = await safeCount(path);
    // Sin la tabla: el registro de respuestas (sin texto de la pregunta) no alcanza para filtrar; se avisa needsTable.
  } else if (status === 'pendientes') {
    const path = `${PENDING_TABLE}?select=${PENDING_COLUMNS}&status=eq.pendiente${base ? `&${base}` : ''}`;
    rows = (await safePending(`${path}&${ORDER}&limit=${size}&offset=${page * size}`)).map((row) => ({ ...row, status: 'pendiente', by: '', via: '' }));
    total = await safeCount(path);
  } else {
    let notApp = '';
    if (by === 'ml') {
      const appIds = (await safePending(`${PENDING_TABLE}?select=id&answered_via=eq.app&order=answered_at.desc&limit=1000`)).map((row) => row.id).concat([...logBy.keys()]);
      const unique = [...new Set(appIds)].filter((id) => /^\d+$/.test(id)).slice(0, 1000);
      if (unique.length) notApp = `&id=not.in.(${unique.join(',')})`;
    }
    const answeredPath = `ml_questions?select=${ANSWERED_COLUMNS}${notApp}${base ? `&${base}` : ''}`;
    const pendingPath = `${PENDING_TABLE}?select=${PENDING_COLUMNS}&status=eq.pendiente${base ? `&${base}` : ''}`;
    if (status === 'todas') {
      const [answered, pending, answeredCount, pendingCount] = await Promise.all([
        store.select(`${answeredPath}&${ORDER}&limit=${upto}`),
        safePending(`${pendingPath}&${ORDER}&limit=${upto}`),
        store.count(answeredPath),
        safeCount(pendingPath),
      ]);
      const merged = mergeByDate(answered.map((row) => ({ ...row, status: 'respondida' })), pending.map((row) => ({ ...row, status: 'pendiente', by: '', via: '' })));
      rows = merged.slice(page * size, upto);
      total = answeredCount + pendingCount;
    } else {
      rows = (await store.select(`${answeredPath}&${ORDER}&limit=${size}&offset=${page * size}`)).map((row) => ({ ...row, status: 'respondida' }));
      total = await store.count(answeredPath);
    }
    // Quién respondió las que se mandaron desde la app.
    const answeredIds = rows.filter((row) => row.status === 'respondida' && /^\d+$/.test(row.id)).map((row) => row.id);
    const fromApp = answeredIds.length ? await safePending(`${PENDING_TABLE}?select=id,answered_by_email&answered_via=eq.app&id=in.(${answeredIds.join(',')})`) : [];
    const appBy = new Map(fromApp.map((row) => [String(row.id), String(row.answered_by_email || '')]));
    rows = rows.map((row) => {
      if (row.status !== 'respondida') return row;
      const who = appBy.get(String(row.id)) || logBy.get(String(row.id)) || '';
      return { ...row, by: who, via: who || appBy.has(String(row.id)) ? 'app' : 'ml' };
    });
  }
  const clean = rows.map(({ answered_by_email: _email, answered_via: _via, ...row }) => row);
  return { rows: clean, total, page, pageSize: size, filters, needsTable, responders };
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
        const syncDeadline = Date.now() + 40000;
        for (const account of accounts) {
          try {
            const token = await freshToken(account, environment, http, store);
            await syncPendingQuestions(account, token, { http, store, now, deadline: syncDeadline });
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
      const [abilities, blocked, rules] = await Promise.all([abilitiesBySeller(store), blockedEntries(store), keywordRules(store)]);
      return { status: 200, body: { ok: true, rows, items, nicknames, needsTable, errors, abilities, blocked: blocked.map((entry) => entry.key).filter(Boolean), keywordRules: rules, canEditRules: isAdminEmail(caller.email) } };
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
      const denied = async (step, result) => {
        const nickname = nicknames[sellerId] || sellerId;
        const abilities = (await abilitiesBySeller(store))[sellerId] || null;
        await appendError(store, { at: now(), seller: nickname, step, status: result.status, ml: String(result.body?.message || result.body?.error || '').slice(0, 160), answerScope: abilities?.answer ?? null, by: String(caller.email || '').toLowerCase() });
        return { status: 502, body: { error: mlAnswerError(result.status, result.body, { nickname, abilities }), account: nickname, step } };
      };
      if (!current.ok) return denied('leer la pregunta', current);
      if (String(current.body?.seller_id || sellerId) !== sellerId) return { status: 403, body: { error: 'Esa pregunta no es de esta cuenta.' } };
      if (current.body?.answer?.text || String(current.body?.status || '').toUpperCase() !== 'UNANSWERED') {
        await store.patch(PENDING_TABLE, `id=eq.${questionId}&status=eq.pendiente`, { status: current.body?.answer?.text ? 'respondida' : 'cerrada', answer: current.body?.answer?.text ? String(current.body.answer.text).slice(0, 4000) : null, answered_via: 'ml', synced_at: now() }).catch(() => null);
        return { status: 409, body: { error: current.body?.answer?.text ? 'Esa pregunta ya la respondieron (desde Mercado Libre o por otra persona).' : 'Mercado Libre ya cerró esa pregunta.', answered: true } };
      }
      const sent = await mlJson(http, '/answers', token, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ question_id: Number(questionId), text: text.slice(0, MAX_ANSWER) }) });
      if (!sent.ok) {
        console.error('ml-answer', sent.status, String(sent.body?.message || sent.body?.error || '').slice(0, 160));
        return denied('mandar la respuesta', sent);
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

    // 7/12 (Felipe: «esa pregunta está respondida»): Mercado Libre sigue dando algunas como sin responder aunque ya se
    // atendieron por otro lado (mensajes de posventa, WhatsApp, Administrado). «Ya está respondida» la saca de la lista
    // para todos y la sincronización no la vuelve a traer (answered_via 'a-mano'). No manda nada a Mercado Libre.
    if (op === 'dismiss') {
      const questionId = String(request.body?.questionId || '');
      if (!/^\d{3,20}$/.test(questionId)) return { status: 400, body: { error: 'Pregunta inválida.' } };
      const at = now();
      try {
        await store.patch(PENDING_TABLE, `id=eq.${questionId}&status=eq.pendiente`, { status: 'cerrada', answered_at: at, answered_by_email: String(caller.email || '').toLowerCase(), answered_via: 'a-mano', synced_at: at });
      } catch (error) {
        if (isMissingTable(error)) return { status: 409, body: { error: 'Falta la tabla de preguntas pendientes.' } };
        throw error;
      }
      return { status: 200, body: { ok: true, id: questionId } };
    }

    // 6/12 (Felipe): «Esta respuesta está mal: no usarla». Queda en la lista de bloqueadas y «Sugerir» no la vuelve a
    // proponer (ni como repetida ni como ejemplo para Poli). Lo enseñado (assistant_knowledge) lo borra la pantalla con la
    // sesión de un administrador (la base solo deja borrar a administradores).
    // 11/12: respuestas por palabra clave (las arma un administrador; nunca se mandan solas).
    if (op === 'keyword-rules-save') {
      if (!isAdminEmail(caller.email)) return { status: 403, body: { error: 'Las reglas las edita un administrador.' } };
      const rules = cleanRules(request.body?.rules || []);
      const bad = rules.find((rule) => answerProblems(rule.respuesta).length);
      if (bad) return { status: 400, body: { error: `La respuesta de «${bad.palabras.join(', ')}»: ${answerProblems(bad.respuesta)[0]}` } };
      await store.upsert('crm_system_status', [{ key: RULES_KEY, ok: true, last_run_at: now(), detail: { rules, by: String(caller.email || '').toLowerCase(), at: now() } }]);
      return { status: 200, body: { ok: true, keywordRules: rules } };
    }

    if (op === 'block-answer') {
      const text = String(request.body?.text || '').trim();
      const key = answerKey(text);
      if (!key || key.length < 8) return { status: 400, body: { error: 'Falta la respuesta a marcar.' } };
      const entries = await blockedEntries(store);
      if (!entries.some((entry) => entry.key === key)) {
        entries.unshift({ key, text: text.slice(0, 600), itemId: String(request.body?.itemId || '').slice(0, 20), question: String(request.body?.question || '').slice(0, 300), source: String(request.body?.source || '').slice(0, 20), by: String(caller.email || '').toLowerCase(), at: now() });
        await store.upsert('crm_system_status', [{ key: BLOCKED_ANSWERS_KEY, ok: true, last_run_at: now(), detail: { entries: entries.slice(0, 500) } }]);
      }
      return { status: 200, body: { ok: true, key, blocked: entries.map((entry) => entry.key) } };
    }

    if (op === 'history') {
      const result = await historyQuestions(store, request.body?.filters || {});
      const items = await itemsFor(store, result.rows.map((row) => row.item_id));
      return { status: 200, body: { ok: true, ...result, items, nicknames } };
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
