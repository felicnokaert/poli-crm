// Preguntas para administración (04/12). Lo ven y responden los administradores y quien tenga Facturación (perfil
// Administrativo o Gerencia, o sumado a mano); preguntas nuevas y cerrar, solo administradores. Sin migración:
// crm_system_status key «preguntas-administracion» (escribe solo el servidor).
import { db } from './mercadolibre.mjs';
import { scopeFor, scopeHasModule } from './assistant-scope.mjs';
import { QUESTIONS_KEY, cleanAnswer, cleanQuestion, mergeQuestions, withAnswer } from '../src/admin-questions.mjs';

async function readDetail(store) {
  const rows = await store.select(`crm_system_status?select=detail&key=eq.${QUESTIONS_KEY}`).catch(() => []);
  return rows?.[0]?.detail && typeof rows[0].detail === 'object' ? rows[0].detail : {};
}
async function writeDetail(store, detail) {
  await store.upsert('crm_system_status', [{ key: QUESTIONS_KEY, ok: true, last_run_at: new Date().toISOString(), detail }]);
}

export async function adminQuestionsAdmin(request, environment = process.env, http = fetch, { authenticate, isAdmin, scope = scopeFor, now = () => new Date() } = {}) {
  const caller = await authenticate(request, environment, http);
  if (!caller?.id) return { status: 401, body: { error: 'Sesión no autorizada.' } };
  const admin = isAdmin(caller.email);
  if (!admin && !scopeHasModule(await scope(caller.email, environment, http), 'facturacion')) return { status: 403, body: { error: 'Las preguntas para administración las ven administración y los administradores.' } };
  const store = db(environment, http);
  const op = request.body?.op || 'list';
  const detail = await readDetail(store);
  const reply = (next) => ({ status: 200, body: { ok: true, admin, questions: mergeQuestions(next) } });
  if (op === 'list') return reply(detail);
  const id = String(request.body?.id || '');
  const exists = mergeQuestions(detail).some((question) => question.id === id);
  if (op === 'answer') {
    if (!exists) return { status: 404, body: { error: 'Esa pregunta ya no existe.' } };
    const { answer, error } = cleanAnswer(request.body, caller, now());
    if (error) return { status: 400, body: { error } };
    const next = withAnswer(detail, id, answer);
    await writeDetail(store, next);
    return reply(next);
  }
  if (!admin) return { status: 403, body: { error: 'Solo un administrador agrega o cierra preguntas.' } };
  if (op === 'ask') {
    const { question, error } = cleanQuestion(request.body, caller, now());
    if (error) return { status: 400, body: { error } };
    const next = { ...detail, extra: [...(Array.isArray(detail.extra) ? detail.extra : []), question].slice(-100) };
    await writeDetail(store, next);
    return reply(next);
  }
  if (op === 'close' || op === 'reopen') {
    if (!exists) return { status: 404, body: { error: 'Esa pregunta ya no existe.' } };
    const closed = { ...(detail.closed || {}) };
    if (op === 'close') closed[id] = now().toISOString(); else delete closed[id];
    const next = { ...detail, closed };
    await writeDetail(store, next);
    return reply(next);
  }
  return { status: 400, body: { error: 'Operación desconocida.' } };
}
