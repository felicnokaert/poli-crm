// Entrenamiento etapa 2 «Expertos» (5/12, crédito de Anthropic hasta el 24/12; Felipe: «no por la cantidad, sino por la
// calidad»). Corre SOLO en el servidor, en los mismos crons ?cron=entrenamiento-N y en el mismo estado (crm_system_status
// 'ai-training', dentro de detail.experts), con su propio tope diario y un tope total.
// Dos tipos de trabajo (el programa está en src/expert-curriculum.mjs):
//  1) FICHAS: un químico o ingeniero de la familia del producto lee la ficha técnica vigente y escribe preguntas y respuestas
//     PROFUNDAS (cómo funciona, fallas y superficies, seguridad y cómo explicarlo). Números, tiempos, proporciones y datos del
//     producto SOLO de la ficha; lo químico general se permite marcado «Dato general»; sin precios.
//  2) ÁREAS: un «profesor» escribe guías prácticas cortas aplicadas a Poliplast (ventas, cobranzas, compras, administración,
//     logística, marketing, liderazgo y acompañamiento) para Poli y la Mesa chica.
// Todo pasa por un SEGUNDO experto (revisor) que descarta lo dudoso o lo que contradice la ficha o lo validado por Felipe.
// Las tandas van en cadena para entrar en el minuto de Vercel: en cada corrida primero se revisa lo generado en la corrida
// anterior y después se genera lo siguiente. Lo aprobado se guarda en assistant_knowledge con created_by_email 'ia-experto'
// («aprendido solo, sin revisar»: lo de Felipe siempre manda) y se puede deshacer de una vez.
// REGLA: solo escribe en assistant_knowledge y en su estado. Arranca APAGADO.
import { db } from './mercadolibre.mjs';
import { readPause } from './automation-pause.mjs';
import { callModel, withDeadline } from './poli.mjs';
import { estimateUsd } from '../src/poli.mjs';
import { arToday } from '../src/ar-date.mjs';
import { similarity } from '../src/mesa-chica.mjs';
import { OBJECTIONS, ECERA } from '../src/commercial-knowledge.mjs';
import {
  AREA_BY_ID, DOC_GROUP_BY_ID, FAMILY_BY_ID, expertProgress, expertUnits, expertsCostEstimate,
} from '../src/expert-curriculum.mjs';

export const EXPERT = 'ia-experto';
export const EXPERT_MODEL = 'claude-opus-5-5';
export const EXPERT_DEFAULTS = { enabled: false, until: '2026-12-24', dailyBudget: 8, totalBudget: 28 };
const GEN_MS = 27000;
const REVIEW_MS = 20000;
const GEN_PARALLEL = 4;
const REVIEW_PARALLEL = 4;
const MAX_TRIES = 2;
const DOC_CHARS = 22000;

const clip = (text, max) => { const value = String(text || '').trim(); return value.length > max ? `${value.slice(0, max)}…` : value; };
const norm = (text = '') => String(text).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
export const hasPrice = (text = '') => /\$\s?\d|\bU\$?S\$?\s?\d|\b(ars|usd)\s?\d|\bpesos\b|\bd[oó]lares\b/i.test(String(text));
const hasLink = (text = '') => /https?:\/\/|www\.|[\w.+-]+@[\w-]+\.[\w.-]+/i.test(String(text));

// Breve de la empresa para los profesores (sin nombres de personas, sin clientes, sin números internos).
export const COMPANY_BRIEF = [
  'Grupo Poliplast (Argentina, base en Villa Domínico y depósito en Mar del Plata) es un grupo de varias empresas que fabrica y revende:',
  'sistemas de poliuretano (espuma rígida para inyección y paneles, proyectada para aislación, flexible para colchones y sillones), poliurea,',
  'resinas epoxi, UV y poliéster con fibra de vidrio (marca Resinplast), impermeabilizantes (Imperpur), espumas y selladores Penosil (distribuidor oficial),',
  'adhesivos (Adheplast), máquinas proyectoras PURMAC y repuestos, baldes plásticos y EPP. Vende en directo (aplicadores, fabricantes, revendedores,',
  'constructoras, carrozados), por Mercado Libre (varias cuentas) y por su tienda Shopify. Factura con Contabilium. Tiene una red de aplicadores (RAPYP).',
  'Roles: dueño, gerente general y de operaciones (máquinas y sistemas), jefa de ventas, comerciales por marca, administración y cobranzas, compras, expedición y depósito, marketing.',
  'Cultura: respuestas simples y concretas, nada se le promete al cliente sin confirmar stock, precio o plazo; el precio sale del cotizador.',
].join('\n');

// --- Textos para la IA ---

export function docExpertPrompt(familyId, groupId) {
  const fam = FAMILY_BY_ID[familyId] || FAMILY_BY_ID['pu-rigida'];
  const group = DOC_GROUP_BY_ID[groupId] || DOC_GROUP_BY_ID.funciona;
  const topics = familyId === 'maquinas' ? group.machineTopics : group.topics;
  return [
    `Sos ${fam.expert}, con el nivel de un profesor de la mejor universidad del mundo en ${fam.discipline}. Le enseñás al equipo de ventas y atención de Grupo Poliplast (Argentina) a entender a fondo un producto que venden.`,
    `Te paso el TEXTO de su ficha técnica vigente y lo que Felipe (el dueño del conocimiento) ya validó. Hoy el tema es: ${topics}.`,
    'Escribí hasta 4 preguntas que haría un vendedor o un cliente, con respuestas PROFUNDAS pero claras: el porqué, no solo el qué. Pensá como en tu disciplina (mecanismo → causa → consecuencia → qué hacer).',
    'REGLAS DURAS:',
    '- Números, tiempos, proporciones, temperaturas, densidades, rendimientos, presentaciones y cualquier dato de ESTE producto: SOLO si están escritos en la ficha. Nunca los deduzcas ni los completes.',
    '- Podés explicar química o ingeniería general (cómo funciona una reacción, por qué falla algo en general), pero esa parte empieza con «Dato general:» y nunca contradice la ficha ni lo validado por Felipe.',
    '- Sin precios, sin links, sin mails, sin nombrar competidores ni otras marcas. Si la ficha no alcanza para un tema, no lo inventes: escribí menos preguntas.',
    '- Español rioplatense simple, como le hablarías a un vendedor nuevo. Cada respuesta hasta 110 palabras.',
    'Contestá SOLO un JSON en una línea: {"producto":"nombre corto o código","items":[{"tema":"quimica|curado|mezcla|temperatura|fallas|sustratos|preparacion|compatibilidad|seguridad|almacenamiento|explicar-cliente","pregunta":"…","respuesta":"…","fuente":"ficha|general|mixta"}]}',
  ].join('\n');
}

export function docReviewPrompt(familyId) {
  const fam = FAMILY_BY_ID[familyId] || FAMILY_BY_ID['pu-rigida'];
  return [
    `Sos ${fam.reviewer}, revisor exigente. Otro experto escribió preguntas y respuestas sobre un producto de Grupo Poliplast. Te paso la FICHA técnica, lo VALIDADO POR FELIPE (manda siempre) y las respuestas numeradas.`,
    'Aprobá (ok:true) SOLO las respuestas correctas y útiles para vender o atender. Descartá (ok:false) si:',
    '- trae un número, tiempo, proporción, temperatura, densidad, rendimiento o dato del producto que NO está escrito en la ficha;',
    '- contradice la ficha o lo validado por Felipe;',
    '- da conocimiento general sin marcarlo «Dato general», o el dato general es dudoso o incorrecto;',
    '- tiene precios, links, competidores u otras marcas; o es vaga, repetida o no le sirve a nadie.',
    'Si una respuesta es buena y solo necesita un ajuste chico (sin agregar datos), aprobala y devolvé la «respuesta» corregida. Ante la duda, descartá.',
    'Contestá SOLO un JSON: {"revision":[{"i":0,"ok":true,"motivo":"…","respuesta":""}]}',
  ].join('\n');
}

export function areaExpertPrompt(areaId) {
  const row = AREA_BY_ID[areaId];
  return [
    `Sos ${row?.professor || 'profesor'}, con el nivel de la mejor universidad del mundo en tu materia. Escribís guías prácticas para el equipo de Grupo Poliplast, aplicadas a su realidad (no teoría de manual).`,
    'Usá el método de tu disciplina y bajalo a pasos concretos que una persona pueda hacer mañana.',
    'REGLAS DURAS: no inventes números de la empresa, clientes, proveedores, precios, sueldos ni nombres de personas; no hables de evaluaciones de desempeño ni de datos personales;',
    'si citás una norma, alícuota o plazo legal argentino, que sea de conocimiento general firme y agregá «confirmalo con el contador»; nada de promesas al cliente sin confirmar stock, precio o plazo.',
    'Escribí hasta 3 guías: cada una es una pregunta como la haría alguien del equipo y una respuesta de hasta 160 palabras, con pasos numerados o viñetas «- ». Español rioplatense simple.',
    'Contestá SOLO un JSON en una línea: {"items":[{"pregunta":"…","respuesta":"…"}]}',
  ].join('\n');
}

export const AREA_REVIEW_PROMPT = [
  'Sos un segundo profesor, revisor exigente. Otro profesor escribió guías prácticas para el equipo de Grupo Poliplast. Te paso cómo es la empresa, lo VALIDADO POR FELIPE (manda) y las guías numeradas.',
  'Aprobá (ok:true) solo las guías correctas, aplicables a una pyme industrial argentina y accionables. Descartá (ok:false) si inventan datos de la empresa, nombres, precios o sueldos;',
  'si dan una cifra legal o impositiva dudosa; si hablan de evaluar o juzgar a personas; si contradicen lo validado; si son genéricas o no sirven. Podés devolver la «respuesta» con un ajuste chico. Ante la duda, descartá.',
  'Contestá SOLO un JSON: {"revision":[{"i":0,"ok":true,"motivo":"…","respuesta":""}]}',
].join('\n');

function parseLoose(text = '') {
  const value = String(text || '');
  const start = value.indexOf('{');
  const end = value.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try { return JSON.parse(value.slice(start, end + 1)); } catch { return null; }
}

const TEMAS = new Set(['quimica', 'curado', 'mezcla', 'temperatura', 'fallas', 'sustratos', 'preparacion', 'compatibilidad', 'seguridad', 'almacenamiento', 'explicar-cliente']);

/** Lo que escribió el experto, limpio: sin precios ni links, y lo general marcado «Dato general». */
export function parseExpertItems(text = '', { max = 4, maxAnswer = 900 } = {}) {
  const data = parseLoose(text);
  if (!data) return { product: '', items: [], dropped: 0 };
  let dropped = 0;
  const items = [];
  for (const raw of Array.isArray(data.items) ? data.items : []) {
    const question = clip(raw?.pregunta, 300);
    let answer = clip(raw?.respuesta, maxAnswer);
    if (question.length < 8 || answer.length < 12) { dropped += 1; continue; }
    if (hasPrice(answer) || hasLink(answer) || hasLink(question)) { dropped += 1; continue; }
    const fuente = ['ficha', 'general', 'mixta'].includes(raw?.fuente) ? raw.fuente : 'ficha';
    if (fuente !== 'ficha' && !/dato general/i.test(answer)) answer = `Dato general: ${answer}`;
    items.push({ question, answer, tema: TEMAS.has(raw?.tema) ? raw.tema : '', fuente });
    if (items.length >= max) break;
  }
  return { product: clip(data.producto, 120), items, dropped };
}

/** Lo que dijo el revisor: solo pasan las aprobadas (lo que no menciona, no pasa). */
export function applyReview(items = [], text = '') {
  const data = parseLoose(text);
  if (!data || !Array.isArray(data.revision)) return { kept: [], rejected: items.length, ok: false };
  const verdicts = new Map(data.revision.map((row) => [Number(row?.i), row]));
  const kept = [];
  items.forEach((item, index) => {
    const verdict = verdicts.get(index);
    if (verdict?.ok !== true) return;
    const fixed = clip(verdict.respuesta, 900);
    const answer = fixed.length > 12 && !hasPrice(fixed) && !hasLink(fixed) ? fixed : item.answer;
    kept.push({ ...item, answer: item.fuente !== 'ficha' && !/dato general/i.test(answer) ? `Dato general: ${answer}` : answer });
  });
  return { kept, rejected: items.length - kept.length, ok: true };
}

/** ¿Ya sabemos esto? Mismo producto y pregunta igual o muy parecida (producto + tema). */
export function isKnown(known = [], product, question) {
  const key = norm(product);
  return known.some((row) => norm(row.product) === key && (norm(row.question) === norm(question) || similarity(row.question, question) >= 0.6));
}

const validatedFor = (rows, product) => {
  const words = norm(product).split(' ').filter((word) => word.length > 2);
  return rows.filter((row) => !/^ia-/.test(String(row.created_by_email || '')) && row.product !== 'regla' && words.some((word) => norm(`${row.product} ${row.question}`).includes(word))).slice(0, 12);
};
const validatedText = (rows) => rows.map((row) => `- P: ${clip(row.question, 200)} | R: ${clip(row.answer, 300)}`).join('\n') || '(nada validado todavía)';
const itemsText = (items) => items.map((item, index) => `[${index}] P: ${item.question}\nR: ${item.answer}`).join('\n\n');

function areaContext(areaId) {
  if (areaId === 'ventas') {
    return `MÉTODO DE OBJECIONES DE LA EMPRESA (E-C-E-R-A): ${ECERA.map((step) => `${step.label}: ${step.guidance}`).join(' · ')}\nOBJECIONES FRECUENTES:\n${OBJECTIONS.map((row) => `- ${row.label}: ${row.meaning} Pregunta para explorar: ${row.explore}`).join('\n')}`;
  }
  return '';
}

export function genMessages(unit, doc, validated) {
  if (unit.kind === 'doc') {
    return [{ role: 'user', content: `PRODUCTO: ${unit.product}\nFICHA TÉCNICA (${clip(doc?.title, 160)}):\n${String(doc?.extracted_text || '').slice(0, DOC_CHARS)}\n\nLO VALIDADO POR FELIPE (manda):\n${validatedText(validated)}` }];
  }
  return [{ role: 'user', content: `CÓMO ES LA EMPRESA:\n${COMPANY_BRIEF}\n${areaContext(unit.area) ? `\n${areaContext(unit.area)}\n` : ''}\nTEMA DE LA GUÍA: ${unit.topic}\n\nLO VALIDADO POR FELIPE (manda):\n${validatedText(validated)}` }];
}

export function reviewMessages(pending, doc, validated) {
  const head = pending.kind === 'doc'
    ? `PRODUCTO: ${pending.product}\nFICHA TÉCNICA:\n${String(doc?.extracted_text || '').slice(0, DOC_CHARS)}`
    : `CÓMO ES LA EMPRESA:\n${COMPANY_BRIEF}\nTEMA: ${pending.topic || ''}`;
  return [{ role: 'user', content: `${head}\n\nLO VALIDADO POR FELIPE (manda):\n${validatedText(validated)}\n\nRESPUESTAS A REVISAR:\n${itemsText(pending.items)}` }];
}

// --- Estado ---

export function readExperts(detail = {}) {
  return { ...EXPERT_DEFAULTS, days: {}, done: [], pending: [], tries: {}, saved: {}, counts: {}, log: [], ...(detail.experts || {}) };
}

export function expertsSpent(state) {
  return Object.values(state.days || {}).reduce((sum, value) => sum + (Number(value) || 0), 0);
}

export function canRunExperts(state, { today, paused = false, hasKey = true } = {}) {
  if (!hasKey) return 'falta-clave';
  if (!state.enabled) return 'apagado';
  if (paused) return 'pausa-global';
  if (state.until && today > state.until) return 'terminado';
  if ((Number(state.days?.[today]) || 0) >= Number(state.dailyBudget || 0)) return 'tope-diario';
  if (expertsSpent(state) >= Number(state.totalBudget || 0)) return 'tope-total';
  return '';
}

async function readStatus(store, key) {
  const rows = await store.select(`crm_system_status?select=detail&key=eq.${key}`).catch(() => []);
  return rows?.[0]?.detail || {};
}

async function saveExperts(store, key, experts) {
  // Se relee el estado completo para no pisar lo del entrenamiento clásico (mismo registro).
  const detail = await readStatus(store, key);
  const clean = { ...experts, log: (experts.log || []).slice(-30), done: (experts.done || []).slice(-2000), pending: (experts.pending || []).slice(0, 12) };
  await store.upsert('crm_system_status', [{ key, ok: true, last_run_at: new Date().toISOString(), detail: { ...detail, experts: clean } }]);
}

async function readAll(store, path, pages = 5) {
  const out = [];
  for (let page = 0; page < pages; page += 1) {
    const rows = await store.select(`${path}&limit=1000&offset=${page * 1000}`).catch(() => []);
    out.push(...rows);
    if (rows.length < 1000) break;
  }
  return out;
}

const DOC_LIST = 'technical_documents?select=id,title,product,family,extracted_text&status=eq.vigente&order=updated_at.desc&limit=300';

/** Una tanda de expertos: primero revisa lo pendiente, después genera lo siguiente. Nunca tira. */
export async function expertsRun(environment = process.env, http = fetch, { key = 'ai-training', now = Date.now, budgetMs = 52000, call = (args) => callModel({ ...args, http }) } = {}) {
  const started = now();
  const store = db(environment, http);
  const state = readExperts(await readStatus(store, key));
  const today = arToday();
  const paused = (await readPause(environment, http)).paused;
  const blocked = canRunExperts(state, { today, paused, hasKey: Boolean(environment.ANTHROPIC_API_KEY) });
  if (blocked) return { ok: true, skipped: blocked };
  const model = environment.ASSISTANT_EXPERT_MODEL || EXPERT_MODEL;
  const effort = ['low', 'medium', 'high'].includes(environment.ASSISTANT_EXPERT_EFFORT) ? environment.ASSISTANT_EXPERT_EFFORT : 'medium';
  const [docs, knowledge] = await Promise.all([
    store.select(DOC_LIST).catch(() => []),
    readAll(store, 'assistant_knowledge?select=question,product,answer,created_by_email&order=id'),
  ]);
  const units = expertUnits(docs);
  const docById = Object.fromEntries(docs.map((doc) => [doc.id, doc]));
  const done = new Set(state.done);
  const counts = { ...state.counts };
  const saved = { ...state.saved };
  const tries = { ...state.tries };
  const bump = (name, by = 1) => { counts[name] = (counts[name] || 0) + by; };
  let spent = 0;
  const rows = [];
  const timeLeft = () => budgetMs - (now() - started);
  const budgetLeft = () => Math.min(Number(state.dailyBudget || 0) - (Number(state.days?.[today]) || 0), Number(state.totalBudget || 0) - expertsSpent(state)) - spent;
  const fail = (unitId, error) => {
    tries[unitId] = (tries[unitId] || 0) + 1;
    state.lastError = clip(error, 200);
    bump('errores');
    if (tries[unitId] >= MAX_TRIES) { done.add(unitId); bump('abandonadas'); return true; }
    return false;
  };

  // 1) Revisar lo que se generó en la corrida anterior (el segundo experto).
  let pending = [...state.pending];
  const toReview = pending.splice(0, REVIEW_PARALLEL);
  if (toReview.length && timeLeft() > REVIEW_MS + 2000 && budgetLeft() > 0.2) {
    const results = await Promise.all(toReview.map((item) => {
      const doc = item.kind === 'doc' ? docById[item.docId] : null;
      const system = item.kind === 'doc' ? docReviewPrompt(item.family) : AREA_REVIEW_PROMPT;
      return withDeadline(call({ environment, model, system, messages: reviewMessages(item, doc, validatedFor(knowledge, item.product)), maxTokens: 5000, effort: 'low', timeoutMs: REVIEW_MS }), REVIEW_MS + 500, { ok: false, error: 'No llegó a tiempo.' })
        .then((result) => ({ item, result }));
    }));
    for (const { item, result } of results) {
      spent += estimateUsd(result.model || model, result.usage || {});
      const review = result.ok ? applyReview(item.items, result.text) : null;
      if (!review?.ok) {
        if (!fail(item.id, result.error || 'El revisor no contestó en el formato esperado.')) pending.push(item); // vuelve a la cola
        continue;
      }
      done.add(item.id);
      bump('rechazadas-revisor', review.rejected);
      for (const entry of review.kept) {
        if (isKnown([...knowledge, ...rows], item.product, entry.question)) { bump('repetidas'); continue; }
        rows.push({ product: clip(item.product, 120), question: clip(entry.question, 300), answer: clip(entry.answer, 1200), created_by_email: EXPERT, updated_at: new Date().toISOString() });
        const savedKey = item.kind === 'doc' ? item.family : `area:${item.area}`;
        saved[savedKey] = (saved[savedKey] || 0) + 1;
        bump('guardadas');
      }
    }
  }

  // 2) Generar lo siguiente (el experto de la familia o el profesor del área).
  const pendingIds = new Set(pending.map((item) => item.id));
  const next = units.filter((unit) => !done.has(unit.id) && !pendingIds.has(unit.id)).slice(0, GEN_PARALLEL);
  if (next.length && timeLeft() > GEN_MS + 2000 && budgetLeft() > 0.5) {
    const results = await Promise.all(next.map((unit) => {
      const doc = unit.kind === 'doc' ? docById[unit.docId] : null;
      const system = unit.kind === 'doc' ? docExpertPrompt(unit.family, unit.group) : areaExpertPrompt(unit.area);
      return withDeadline(call({ environment, model, system, messages: genMessages(unit, doc, validatedFor(knowledge, unit.product)), maxTokens: 8000, effort, timeoutMs: GEN_MS }), GEN_MS + 500, { ok: false, error: 'No llegó a tiempo.' })
        .then((result) => ({ unit, result }));
    }));
    for (const { unit, result } of results) {
      spent += estimateUsd(result.model || model, result.usage || {});
      if (!result.ok || result.cut) { fail(unit.id, result.error || 'Respuesta cortada.'); continue; }
      const parsed = parseExpertItems(result.text, unit.kind === 'doc' ? {} : { max: 3, maxAnswer: 1200 });
      bump('descartadas-filtro', parsed.dropped);
      const fresh = parsed.items.filter((item) => !isKnown([...knowledge, ...rows], unit.product, item.question));
      bump('repetidas', parsed.items.length - fresh.length);
      if (!fresh.length) { done.add(unit.id); bump('sin-material'); continue; }
      pending.push({ ...unit, items: fresh });
      bump('generadas', fresh.length);
    }
  }

  for (let index = 0; index < rows.length; index += 100) await store.insert('assistant_knowledge', rows.slice(index, index + 100));
  const days = { ...state.days, [today]: Math.round(((Number(state.days?.[today]) || 0) + spent) * 10000) / 10000 };
  const left = units.filter((unit) => !done.has(unit.id)).length;
  const log = [...(state.log || []), { at: new Date().toISOString(), saved: rows.length, spent: Math.round(spent * 10000) / 10000, left }];
  await saveExperts(store, key, { ...state, days, done: [...done], pending, tries, saved, counts, log, lastRunAt: new Date().toISOString(), finished: left === 0 ? today : '' });
  return { ok: true, saved: rows.length, spent, left, pending: pending.length };
}

/** Lo que muestra la pantalla: avance por familia y área, gasto y estimado. */
export async function expertsSummary(store, key = 'ai-training') {
  const state = readExperts(await readStatus(store, key));
  const docs = await store.select(DOC_LIST).catch(() => []);
  const units = expertUnits(docs);
  const progress = expertProgress(units, { done: state.done, saved: state.saved });
  const learned = await store.count(`assistant_knowledge?select=id&created_by_email=eq.${EXPERT}`).catch(() => null);
  const leftUnits = units.filter((unit) => !state.done.includes(unit.id));
  return {
    enabled: state.enabled, until: state.until, dailyBudget: state.dailyBudget, totalBudget: state.totalBudget,
    spentToday: Number(state.days?.[arToday()]) || 0, spentTotal: Math.round(expertsSpent(state) * 100) / 100,
    estimateLeft: expertsCostEstimate(leftUnits), estimateTotal: expertsCostEstimate(units),
    units: units.length, done: units.length - leftUnits.length, pending: state.pending.length,
    families: progress.families, areas: progress.areas, counts: state.counts, learned,
    log: (state.log || []).slice(-6).reverse(), lastError: state.lastError || '', finished: state.finished || '',
  };
}

export async function setExperts(store, key, { enabled, dailyBudget, by }) {
  const state = readExperts(await readStatus(store, key));
  const budget = Math.max(1, Math.min(100, Number(dailyBudget) || state.dailyBudget));
  await saveExperts(store, key, { ...state, enabled: enabled === true, dailyBudget: budget, by });
}

export async function undoExperts(store, key) {
  await store.remove('assistant_knowledge', `created_by_email=eq.${EXPERT}`);
  const state = readExperts(await readStatus(store, key));
  await saveExperts(store, key, { ...state, enabled: false, done: [], pending: [], tries: {}, saved: {}, counts: {}, undoneAt: new Date().toISOString() });
}
