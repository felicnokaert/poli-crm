// Poli en el servidor (3/12): las fichas de la Mesa de agentes como «sombrero» del asistente, la ARENA (3 a 5 agentes
// contestan en paralelo y un juez arma UNA respuesta) y el registro del costo. Todo con la clave de Anthropic del
// servidor (nunca va al navegador). La ficha de RRHH y lo de sueldos solo llegan a quien puede verlos (agentAllowed).
// Vercel Hobby corta a los 60 s: los agentes tienen tope propio y el que no llega se deja afuera; el juez usa lo que queda.
import { db } from './mercadolibre.mjs';
import { arToday } from '../src/ar-date.mjs';
import { AGENT_BY_ID } from '../src/agent-desk.mjs';
import { agentAllowed, agentLabel, answersText, arenaAgents, estimateUsd, fichaText, pickAgents } from '../src/poli.mjs';
import { scopeAllows } from './assistant-scope.mjs';
import { areaAgentIds, memoryText, mesaAreaFor, mesaPoliContext, relevantMemory } from '../src/mesa-chica.mjs';

export const POLI_MODEL = 'claude-sonnet-5-5';
export const POLI_JUDGE_MODEL = 'claude-opus-5-5';
const API = 'https://api.anthropic.com/v1/messages';
export const ARENA_BUDGET_MS = 54000; // margen para responder antes de los 60 s de Vercel
export const AGENT_TIMEOUT_MS = 24000;
export const MIN_JUDGE_MS = 9000;
const USAGE_KEY = 'poli-usage';

export const poliModel = (environment = {}) => environment.POLI_MODEL || POLI_MODEL;
export const poliJudgeModel = (environment = {}) => environment.POLI_JUDGE_MODEL || POLI_JUDGE_MODEL;

const clip = (text, max) => { const value = String(text || ''); return value.length > max ? `${value.slice(0, max)}…` : value; };

/** Fichas de la Mesa (service_role; la tabla es solo de administradores). Sin tabla, sin fichas: Poli sigue igual. */
export async function loadDesk(environment = process.env, http = fetch) {
  try {
    const store = db(environment, http);
    const [profiles, answers, minutes, memory] = await Promise.all([
      store.select('agent_profiles?select=agente,ficha,activo,lectores'),
      store.select('agent_items?select=agente,tipo,estado,titulo,respuesta&tipo=eq.pregunta&estado=eq.respondido&limit=400').catch(() => []),
      // Mesa chica (5/12): el acta más reciente y la memoria de los agentes. Sin las tablas, Poli sigue igual.
      store.select('agent_minutes?select=dia,acta&order=dia.desc&limit=1').catch(() => []),
      store.select('agent_memory?select=agente,hecho,fuente,confianza,creado,vence,obsoleto&obsoleto=eq.false&order=creado.desc&limit=300').catch(() => []),
    ]);
    const acta = minutes?.[0] ? { dia: minutes[0].dia, ...(minutes[0].acta || {}) } : null;
    return { profiles: Object.fromEntries((profiles || []).map((row) => [row.agente, row])), answers: answers || [], mesa: { acta, memory: memory || [] } };
  } catch {
    return { profiles: {}, answers: [], mesa: { acta: null, memory: [] } };
  }
}

/** Quién pregunta, en la forma que entiende agentAllowed (src/poli.mjs). */
export function whoFrom(caller = {}, scope = null, profiles = {}) {
  return {
    email: String(caller.email || '').toLowerCase(),
    admin: Boolean(scope?.admin),
    role: scope?.role || null,
    allows: (module) => scopeAllows(scope, module),
    rrhhReaders: profiles.rrhh?.lectores || [],
  };
}

/** Instrucciones de un agente: quién es, qué vigila y lo que sabe (ficha + respuestas del banco de preguntas). */
export function agentBrief(agentId, desk = {}) {
  const agent = AGENT_BY_ID[agentId];
  if (!agent) return '';
  const ficha = fichaText(desk.profiles?.[agentId]?.ficha);
  const answers = answersText(desk.answers || [], agentId);
  // Mesa chica (5/12): lo que este agente aprendió solo de la empresa (con su fuente), sin revisar.
  // 5/12: 'administracion' quedó dentro de Administración y finanzas ('tesorero'): lee la memoria del área entera.
  const area = mesaAreaFor(agentId);
  const pool = area ? (desk.mesa?.memory || []).filter((row) => areaAgentIds(area).includes(row.agente)).map((row) => ({ ...row, agente: area })) : [];
  const learned = area ? memoryText(relevantMemory(pool, { agente: area, today: arToday(), limit: 8 })) : '';
  return [
    `SOMBRERO: ${agent.id === 'asistente' ? 'Poli, asistente general' : `${agent.name} (${agent.role})`}. Vigila: ${agent.watches}`,
    ficha ? `LO QUE SABE ESTE AGENTE (ficha de la Mesa, escrita por Felipe; manda sobre tu conocimiento general):\n${ficha}` : '',
    answers ? `RESPUESTAS DE FELIPE A SUS PREGUNTAS:\n${answers}` : '',
    learned ? `LO QUE ESTE AGENTE APRENDIÓ SOLO EN LA MESA CHICA (sin revisar por una persona; manda lo de Felipe):\n${learned}` : '',
  ].filter(Boolean).join('\n');
}

/** Lo que se suma al prompt del chat en modo Poli: el o los sombreros elegidos (y lo que piensa la mesa chica, si hay `who`). */
export function poliSystemAddon(agentIds = [], desk = {}, { who = null, question = '' } = {}) {
  const briefs = agentIds.filter((id) => id !== 'asistente').map((id) => agentBrief(id, desk)).filter(Boolean);
  const head = 'Sos POLI, el asistente de Grupo Poliplast. Contestás con el sombrero del agente de la Mesa que corresponde al tema y seguís sus reglas; no menciones «sombrero» ni «ficha», contestá como alguien del equipo que sabe del tema. Si la pregunta es una decisión difícil, al final sugerí en una línea «Si querés, lo pienso con la mesa».';
  // Mesa chica (5/12): el acta y la memoria, SOLO de las áreas que esta persona puede usar (RRHH solo Felipe y sus lectores;
  // expedición nada). Va marcado «sin revisar».
  const mesa = who && desk?.mesa ? mesaPoliContext({ acta: desk.mesa.acta, memory: [], agentIds: [], allowed: (area) => agentAllowed(area, who, desk.profiles || {}), admin: Boolean(who.admin), today: arToday(), question }) : '';
  return `${briefs.length ? `\n\n${head}\n${briefs.join('\n\n')}` : `\n\n${head}`}${mesa}`;
}

/** Elige los sombreros del modo normal y arma lo que se suma al prompt. */
export function poliRoute(question, { caller, scope, desk, history = [] } = {}) {
  const who = whoFrom(caller, scope, desk?.profiles || {});
  const agents = pickAgents(question, who, { history, profiles: desk?.profiles || {} });
  return { who, agents, addon: poliSystemAddon(agents, desk, { who, question }), labels: agents.map(agentLabel) };
}

// --- Arena ---

export const ARENA_AGENT_PROMPT = [
  'Sos uno de los agentes de la Mesa de Grupo Poliplast (Argentina) y te preguntan tu mirada sobre un tema. Otros agentes contestan lo mismo desde su área y después un juez arma una respuesta final.',
  'Contestá desde TU área y con TU ficha, en español rioplatense, concreto: tu recomendación en la primera línea, después 2 a 5 viñetas con el porqué, los riesgos y qué dato falta. Hasta unas 180 palabras.',
  'Usá primero el CONTEXTO de la app y tu ficha (son de Poliplast y mandan). Si usás conocimiento general, marcalo «(dato general)». Nunca inventes precios, saldos, stock, plazos ni datos de clientes o personas.',
  'Justificá tu recomendación con una métrica: cuál mueve, su valor de hoy si está en el contexto, el objetivo y cómo se mide.',
  'Si el tema no es de tu área, decilo en una línea y aportá solo lo que tu área ve. No propongas enviar mensajes ni cambiar nada solo: todo lo decide una persona.',
].join('\n');

export const JUDGE_PROMPT = [
  'Sos el juez de la Mesa de agentes de Grupo Poliplast. Recibís una pregunta del equipo y lo que contestó cada agente desde su área.',
  'Armá UNA respuesta final para la persona que preguntó, en español rioplatense, clara y accionable, usando lo mejor de cada agente (no inventes datos que ningún agente ni el contexto traen).',
  'Formato exacto:',
  'Primera línea: **la recomendación concreta** en negrita.',
  'Después, si suma, 2 a 4 viñetas con el porqué y los pasos.',
  '**En qué coinciden:** una línea.',
  '**Dónde no coinciden:** una o dos líneas nombrando a los agentes (o «En nada importante»).',
  '**Qué falta saber:** una línea, solo si falta un dato clave.',
  'Hasta unas 250 palabras. Nada se envía ni se cambia solo: si hay que hacer algo, decí quién lo hace.',
].join('\n');

export function buildArenaAgentMessages({ question, context = '', history = [] }) {
  const earlier = history.filter((turn) => turn && turn.text).slice(-4).map((turn) => `${turn.role === 'user' ? 'Persona' : 'Poli'}: ${clip(turn.text, 600)}`).join('\n');
  return [{ role: 'user', content: `CONTEXTO DE LA APP:\n${clip(context, 9000) || '(sin datos de la app)'}\n\n${earlier ? `CHARLA ANTERIOR:\n${earlier}\n\n` : ''}PREGUNTA: ${clip(question, 3000)}` }];
}

export function buildJudgeMessages({ question, answers = [] }) {
  const parts = answers.map((answer) => `### ${answer.name}\n${clip(answer.text, 2500)}`).join('\n\n');
  return [{ role: 'user', content: `PREGUNTA: ${clip(question, 3000)}\n\nRESPUESTAS DE LA MESA:\n${parts}\n\nArmá la respuesta final.` }];
}

/** Arma lo mismo que el juez si el juez no llegó: cada agente con su respuesta, para no perder el trabajo. */
export function fallbackSynthesis(answers = []) {
  if (!answers.length) return '';
  return [
    '**La mesa contestó, pero el juez no llegó a tiempo: acá va lo de cada agente.**',
    ...answers.map((answer) => `**${answer.name}:** ${String(answer.text).trim()}`),
  ].join('\n\n');
}

function headersFor(environment, model) {
  const headers = { 'Content-Type': 'application/json', 'x-api-key': environment.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' };
  if (environment.ANTHROPIC_WORKSPACE_ID) headers['anthropic-workspace-id'] = environment.ANTHROPIC_WORKSPACE_ID;
  // Si el modelo rechaza la pregunta por seguridad, Anthropic reintenta solo con el modelo de respaldo que corresponde.
  if (/^claude-(sonnet|opus)-5-5/.test(model) && environment.POLI_FALLBACKS !== 'off') headers['anthropic-beta'] = 'server-side-fallback-2026-07-01';
  return headers;
}

/** Una llamada a Anthropic con tope de tiempo. Devuelve { ok, text, usage, model, error }. Nunca tira. */
export async function callModel({ environment, http = fetch, model, system, messages, maxTokens = 1500, effort = 'low', timeoutMs = AGENT_TIMEOUT_MS }) {
  const payload = { model, max_tokens: maxTokens, system, messages, output_config: { effort } };
  if (/^claude-(sonnet|opus)-5-5/.test(model) && environment.POLI_FALLBACKS !== 'off') payload.fallbacks = 'default';
  try {
    const response = await http(API, { method: 'POST', headers: headersFor(environment, model), body: JSON.stringify(payload), signal: AbortSignal.timeout(timeoutMs) });
    const body = await response.json().catch(() => null);
    if (!response.ok) return { ok: false, model, error: String(body?.error?.message || `HTTP ${response.status}`).slice(0, 300), status: response.status };
    if (body?.stop_reason === 'refusal') return { ok: false, model, error: 'El modelo no quiso responder esta pregunta.', usage: body?.usage };
    const text = (body?.content || []).filter((part) => part?.type === 'text').map((part) => part.text).join('\n').trim();
    if (!text) return { ok: false, model, error: `Respuesta vacía (${body?.stop_reason || 'sin motivo'}).`, usage: body?.usage };
    return { ok: true, model: body?.model || model, text, usage: body?.usage || {}, cut: body?.stop_reason === 'max_tokens' };
  } catch (error) {
    return { ok: false, model, error: /abort|timeout/i.test(String(error?.name || error?.message)) ? 'No llegó a tiempo.' : 'Sin conexión con la IA.', timeout: true };
  }
}

/** Corre una promesa con tope: si no llega, devuelve `fallback`. */
export function withDeadline(promise, ms, fallback) {
  let timer;
  return Promise.race([promise, new Promise((resolve) => { timer = setTimeout(() => resolve(fallback), Math.max(0, ms)); })]).finally(() => clearTimeout(timer));
}

/**
 * La arena: agentes en paralelo (tope AGENT_TIMEOUT_MS cada uno, el que no llega queda afuera) y el juez con el tiempo
 * que queda. `call` se inyecta en las pruebas (sin Anthropic). Devuelve { ok, text, agents, judge, usd, ms }.
 */
export async function runArena({ question, context = '', history = [], agentIds = [], desk = {}, environment = {}, call = callModel, now = Date.now, budgetMs = ARENA_BUDGET_MS, agentTimeoutMs = AGENT_TIMEOUT_MS }) {
  const started = now();
  const model = poliModel(environment);
  const judgeModel = poliJudgeModel(environment);
  const messages = buildArenaAgentMessages({ question, context, history });
  const agentWait = Math.min(agentTimeoutMs, budgetMs - MIN_JUDGE_MS);
  const results = await Promise.all(agentIds.map((id) => withDeadline(
    call({ environment, model, system: `${ARENA_AGENT_PROMPT}\n\n${agentBrief(id, desk)}`, messages, maxTokens: 1500, effort: 'low', timeoutMs: agentWait }),
    agentWait + 500,
    { ok: false, error: 'No llegó a tiempo.', timeout: true },
  ).then((result) => ({ id, ...agentLabel(id), ...result }))));
  let usd = results.reduce((sum, result) => sum + estimateUsd(result.model || model, result.usage || {}), 0);
  const answered = results.filter((result) => result.ok);
  const agents = results.map((result) => ({ id: result.id, name: result.name, color: result.color, ok: result.ok, text: result.ok ? result.text : '', error: result.ok ? '' : result.error }));
  if (!answered.length) return { ok: false, error: 'Ningún agente de la mesa llegó a contestar. Probá de nuevo.', agents, usd, ms: now() - started };
  const left = budgetMs - (now() - started);
  if (answered.length === 1 || left < MIN_JUDGE_MS) {
    return { ok: true, text: answered.length === 1 ? answered[0].text : fallbackSynthesis(answered), agents, judge: null, usd, ms: now() - started };
  }
  const judged = await withDeadline(
    call({ environment, model: judgeModel, system: JUDGE_PROMPT, messages: buildJudgeMessages({ question, answers: answered }), maxTokens: 3000, effort: 'low', timeoutMs: left - 500 }),
    left,
    { ok: false, error: 'El juez no llegó a tiempo.', timeout: true },
  );
  usd += estimateUsd(judged.model || judgeModel, judged.usage || {});
  if (!judged.ok) return { ok: true, text: fallbackSynthesis(answered), agents, judge: null, judgeError: judged.error, usd, ms: now() - started };
  return { ok: true, text: judged.text, agents, judge: judged.model || judgeModel, usd, ms: now() - started };
}

/** Elige la mesa para esta persona (vacía si no le corresponde: expedición, o menos de 2 agentes habilitados). */
export function arenaFor(question, { caller, scope, desk, history = [] } = {}) {
  const who = whoFrom(caller, scope, desk?.profiles || {});
  return arenaAgents(question, who, { history, profiles: desk?.profiles || {} });
}

/** Historial de la arena en agent_items (solo administradores lo ven; si participó RRHH, queda como de RRHH). */
export async function saveArena(entry, environment = process.env, http = fetch, { nowIso = new Date().toISOString() } = {}) {
  try {
    const store = db(environment, http);
    const rrhh = entry.agents.some((agent) => agent.id === 'rrhh');
    await store.upsert('agent_items?on_conflict=clave', [{
      agente: rrhh ? 'rrhh' : 'asistente', tipo: 'hecho', grupo: 'arena', estado: 'resuelto', prioridad: 'baja',
      clave: `arena:${nowIso}:${Math.random().toString(36).slice(2, 8)}`,
      titulo: clip(entry.question, 240), detalle: clip(entry.text, 6000), para_quien: entry.by || null, creado: nowIso,
      datos: { agents: entry.agents.map((agent) => ({ id: agent.id, name: agent.name, ok: agent.ok, text: clip(agent.text, 2500), error: agent.error || '' })), judge: entry.judge || null, usd: Number((entry.usd || 0).toFixed(4)), ms: entry.ms || 0, by: entry.by || '' },
    }]);
    return true;
  } catch { return false; }
}

/** Costo aproximado por persona y por día (crm_system_status key poli-usage). Si falla, no frena a nadie. */
export async function recordPoliCost(email, usd, { arena = false } = {}, environment = process.env, http = fetch) {
  try {
    const store = db(environment, http);
    const day = arToday();
    const month = day.slice(0, 7);
    const rows = await store.select(`crm_system_status?select=detail&key=eq.${USAGE_KEY}`);
    const detail = rows?.[0]?.detail || {};
    const people = detail.day === day ? { ...(detail.people || {}) } : {};
    const mine = people[email] || { n: 0, arenas: 0, usd: 0 };
    people[email] = { n: mine.n + 1, arenas: mine.arenas + (arena ? 1 : 0), usd: Number((mine.usd + usd).toFixed(4)) };
    const next = {
      day, people,
      dayUsd: Number(((detail.day === day ? detail.dayUsd || 0 : 0) + usd).toFixed(4)),
      month, monthUsd: Number(((detail.month === month ? detail.monthUsd || 0 : 0) + usd).toFixed(4)),
      monthQueries: (detail.month === month ? detail.monthQueries || 0 : 0) + 1,
      monthArenas: (detail.month === month ? detail.monthArenas || 0 : 0) + (arena ? 1 : 0),
    };
    await store.upsert('crm_system_status', [{ key: USAGE_KEY, ok: true, last_run_at: new Date().toISOString(), detail: next }]);
    return next;
  } catch { return null; }
}

/**
 * Mesa chica (5/12, «que ayuden a Poli»): si Poli no supo contestar algo, la pregunta queda para que el área la investigue
 * en su próxima corrida (agent_items tipo 'pregunta-poli'). Sin la migración o si falla, no frena a nadie.
 */
export async function askMesa({ question, agentId, email = '' }, environment = process.env, http = fetch, { nowIso = new Date().toISOString() } = {}) {
  const area = mesaAreaFor(agentId) || 'lider';
  const text = clip(String(question || '').trim(), 400);
  if (text.length < 8) return false;
  const slug = text.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').slice(0, 100);
  try {
    const result = await db(environment, http).insert('agent_items', [{
      agente: area, tipo: 'pregunta-poli', clave: `poli:${area}:${slug}`, titulo: text, para_quien: 'mesa chica', prioridad: 'baja', grupo: 'poli',
      estado: 'pendiente', datos: { by: String(email || '').split('@')[0] }, creado: nowIso,
    }]);
    return !result?.conflict;
  } catch { return false; }
}
