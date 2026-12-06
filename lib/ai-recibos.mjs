// Entrenamiento etapa 3 «Recibos» (5/12, Felipe: «dale con el entrenamiento en lo que es recibos, que lo necesitamos»).
// Entrena el LECTOR de comprobantes de pago (lib/recibos-lector.mjs) de dos maneras, en los mismos crons
// ?cron=entrenamiento-N y en el mismo estado (crm_system_status 'ai-training', dentro de detail.recibos):
//  1) REGLAS: un experto (Opus) escribe reglas cortas de lectura por tema (e-cheq, cheque físico, transferencias de cada
//     banco, órdenes de pago con retenciones, depósitos, lo que NO es un pago, formatos) y un SEGUNDO experto las revisa:
//     solo pasan las aprobadas. Se publican en crm_system_status 'recibos-reglas' y el lector suma, en cada lectura, solo
//     las generales y las que corresponden al archivo (src/recibos-reglas.mjs).
//  2) PRUEBA: vuelve a leer (SOLO LECTURA) los archivos de los pagos ya CONFIRMADOS con el lector actual y compara con lo
//     que confirmó administración (importe, fecha, forma de pago, moneda, Nº de operación y CUIT). Saca el acierto por
//     campo y guarda los errores como candidatos; con ellos el experto escribe reglas nuevas (tema «errores medidos»).
// REGLAS DURAS: nunca crea, cambia ni mueve pagos (solo GET al esquema recibos y bajar el archivo); no escribe en uso_ia
// (el gasto queda en su propio estado y no come el tope del lector). Frena con la pausa global, la fecha límite
// (24/12), el tope diario y el tope por tanda (US$ 2 por defecto). Arranca APAGADA.
import { db } from './mercadolibre.mjs';
import { readPause } from './automation-pause.mjs';
import { callModel, withDeadline } from './poli.mjs';
import { estimateUsd } from '../src/poli.mjs';
import { arToday } from '../src/ar-date.mjs';
import { similarity } from '../src/mesa-chica.mjs';
import {
  ERRORS_TOPIC, EVAL_FIELD_NAME, RECIBOS_RULES_KEY, RECIBOS_TOPICS, RECIBOS_TOPIC_BY_ID, accuracyByField, perfectShare,
} from '../src/recibos-reglas.mjs';
import {
  MIME_EXT, NO_PAGO, VERSION_LECTOR, baseRecibos, ejemplosParaLeer, fechaRecepcion, leerArchivo, olvidarReglasEnMemoria, reglasParaLeer,
  systemLector,
} from './recibos-lector.mjs';

export const RECIBOS_MODEL = 'claude-opus-5-5';
export const RECIBOS_DEFAULTS = { enabled: false, until: '2026-12-24', dailyBudget: 4, runBudget: 2 };
const CONFIRMADOS = ['confirmado', 'recibo_emitido', 'enviado'];
const GEN_MS = 26000;
const REVIEW_MS = 20000;
const READ_MS = 40000;
const EVAL_PARALLEL = 3;
const MAX_TRIES = 2;
const MAX_RULES = 160;
const NEW_CYCLE_DAYS = 3;

const clip = (text, max) => { const value = String(text ?? '').trim(); return value.length > max ? `${value.slice(0, max)}…` : value; };
const digits = (value) => String(value ?? '').replace(/\D/g, '');
const hasLink = (text = '') => /https?:\/\/|www\.|[\w.+-]+@[\w-]+\.[\w.-]+/i.test(String(text));

// --- Textos para la IA ---

export function rulesExpertPrompt(topic) {
  return [
    'Sos un experto en administración y cobranzas de empresas argentinas (tesorería, bancos y contador público) y entrenás a la IA que LEE comprobantes de pago que recibe Grupo Poliplast (transferencias, e-cheq, cheques en papel, depósitos, órdenes de pago de clientes, certificados de retención).',
    `Tema: ${topic.name} — ${topic.brief}.`,
    'Escribí hasta 6 REGLAS DE LECTURA cortas (hasta 35 palabras cada una), concretas y verificables mirando el archivo: dónde está cada dato, qué confusión es típica y qué hacer. Ejemplo de forma: «En e-cheq, la fecha del comprobante es la de EMISIÓN; la fecha de pago diferida va en el cheque».',
    'REGLAS DURAS: nada inventado ni dudoso; si no estás seguro de cómo es el comprobante de un banco, escribí reglas generales válidas para ese tipo de comprobante y no detalles de pantalla; sin links ni mails; sin números de cuenta, CBU o CUIT reales.',
    'Respetá estas reglas de la empresa: la COT es una VENTA sin factura y NO es un pago; facturas, notas de crédito, presupuestos, órdenes de compra, recibos ya emitidos y cuentas corrientes tampoco son pagos; en órdenes de pago el bruto = neto + retenciones y la orden más la transferencia que la paga son UN solo cobro; en e-cheq la fecha es la de emisión; en cheque físico el recibo es del día en que se recibe; importes argentinos con punto de miles y coma decimal.',
    'Contestá SOLO un JSON en una línea: {"reglas":["…","…"]}',
  ].join('\n');
}

export function errorsExpertPrompt() {
  return [
    'Sos un experto en administración y cobranzas de empresas argentinas. Te paso ERRORES REALES de la IA que lee comprobantes de pago de Grupo Poliplast: qué leyó y qué confirmó después una persona de administración.',
    'Escribí hasta 6 REGLAS DE LECTURA cortas (hasta 35 palabras) que eviten esos errores la próxima vez. Solo reglas que se desprendan de los errores (patrones), nunca sobre un cliente puntual, sin nombres, CUIT, CBU ni importes concretos.',
    'Si un error no enseña nada general (por ejemplo, la persona eligió otra fecha por un motivo de negocio), no escribas regla para él.',
    'Contestá SOLO un JSON en una línea: {"reglas":["…"]}',
  ].join('\n');
}

export const RULES_REVIEW_PROMPT = [
  'Sos un contador público y tesorero argentino, revisor exigente. Otro experto escribió reglas para que una IA LEA comprobantes de pago de una empresa argentina. Te paso el tema, las reglas YA APROBADAS y las nuevas, numeradas.',
  'Aprobá (ok:true) SOLO las reglas correctas, concretas y útiles para leer bien el comprobante. Descartá (ok:false) si: son falsas o dudosas; contradicen las reglas de la empresa (la COT es una venta sin factura y no es un pago; bruto = neto + retenciones; e-cheq = fecha de emisión; cheque físico = día en que se recibe); describen detalles de pantalla de un banco que no son seguros; repiten una ya aprobada; traen datos reales (CUIT, CBU, importes de un cliente); o son vagas.',
  'Podés devolver la «regla» con un ajuste chico. Ante la duda, descartá.',
  'Contestá SOLO un JSON: {"revision":[{"i":0,"ok":true,"motivo":"…","regla":""}]}',
].join('\n');

function parseLoose(text = '') {
  const value = String(text || '');
  const start = value.indexOf('{');
  const end = value.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try { return JSON.parse(value.slice(start, end + 1)); } catch { return null; }
}

/** Reglas propuestas, limpias: cortas, sin links ni números largos (CUIT/CBU/cuentas). */
export function parseRules(text = '') {
  const data = parseLoose(text);
  return (Array.isArray(data?.reglas) ? data.reglas : [])
    .map((rule) => clip(typeof rule === 'string' ? rule : rule?.regla, 320))
    .filter((rule) => rule.length > 15 && !hasLink(rule) && !/\d{8,}/.test(rule.replace(/[.\s-]/g, '')))
    .slice(0, 6);
}

/** Lo que dijo el revisor: solo pasan las aprobadas (lo que no menciona, no pasa). */
export function applyRulesReview(rules = [], text = '') {
  const data = parseLoose(text);
  if (!data || !Array.isArray(data.revision)) return { kept: [], rejected: rules.length, ok: false };
  const verdicts = new Map(data.revision.map((row) => [Number(row?.i), row]));
  const kept = [];
  rules.forEach((rule, index) => {
    const verdict = verdicts.get(index);
    if (verdict?.ok !== true) return;
    const fixed = clip(verdict.regla, 320);
    kept.push(fixed.length > 15 && !hasLink(fixed) ? fixed : rule);
  });
  return { kept, rejected: rules.length - kept.length, ok: true };
}

const isKnownRule = (rules, text) => rules.some((rule) => similarity(rule.text, text) >= 0.6);

// --- Comparación contra lo confirmado ---

const ref = (value) => String(value ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/^0+/, '');
const fechaCarga = (iso) => (iso ? new Date(Date.parse(iso) - 3 * 3600000).toISOString().slice(0, 10) : arToday());

/**
 * Lo que leyó la IA contra lo que confirmó administración. Devuelve [{ campo, ok, leido, confirmado }]; un campo que el
 * pago confirmado no tiene no se compara (no se puede saber si estaba bien). CUIT: el del cliente asignado (puede ser
 * un tercero el que paga: se muestra aparte).
 */
export function compareReading(datos, pago, { nombre = '' } = {}) {
  const noPago = !datos || (datos.documento && datos.documento in NO_PAGO);
  const tipo = noPago ? null : (datos.tipo ?? (datos.cheques?.length ? (datos.cheques[0].es_electronico ? 'echeq' : 'cheque') : null));
  const importe = noPago ? null : (datos.documento === 'orden_pago' ? (datos.importe_neto ?? datos.importe) : datos.importe);
  const fecha = noPago ? null : fechaRecepcion(tipo, datos.fecha_operacion, nombre, fechaCarga(pago.created_at));
  const fields = [];
  const add = (campo, ok, leido, confirmado) => fields.push({ campo, ok: Boolean(ok), leido: leido ?? null, confirmado: confirmado ?? null });
  if (pago.importe != null) add('importe', importe != null && Math.abs(Number(importe) - Number(pago.importe)) <= 0.01, importe, Number(pago.importe));
  if (pago.fecha_operacion) add('fecha', fecha === pago.fecha_operacion, fecha, pago.fecha_operacion);
  if (pago.tipo) add('tipo', tipo === pago.tipo, tipo, pago.tipo);
  if (pago.moneda && !noPago) add('moneda', (datos.moneda || 'ARS') === pago.moneda, datos.moneda || 'ARS', pago.moneda);
  if (ref(pago.referencia)) add('referencia', ref(datos?.referencia ?? datos?.nro_orden_pago) === ref(pago.referencia), datos?.referencia ?? null, pago.referencia);
  const cuit = digits(pago.cliente?.cuit);
  if (cuit.length === 11) {
    const leido = digits(datos?.pagador_cuit || datos?.librador_cuit);
    add('cuit', leido === cuit, leido || null, cuit);
  }
  return fields;
}

// --- Estado ---

export function readRecibosStage(detail = {}) {
  return { ...RECIBOS_DEFAULTS, days: {}, topicsDone: [], pending: [], tries: {}, counts: {}, cycle: null, history: [], candidates: [], candidatesUsed: 0, log: [], ...(detail.recibos || {}) };
}

export const recibosSpent = (state) => Object.values(state.days || {}).reduce((sum, value) => sum + (Number(value) || 0), 0);

/** ¿Puede correr? '' = sí. `manual`: «Probar ahora» corre aunque la etapa esté apagada (con la fecha, la pausa y el tope). */
export function canRunRecibos(state, { today, paused = false, hasKey = true, hasBase = true, manual = false } = {}) {
  if (!hasKey) return 'falta-clave';
  if (!hasBase) return 'sin-base';
  if (!state.enabled && !manual) return 'apagado';
  if (paused) return 'pausa-global';
  if (state.until && today > state.until) return 'terminado';
  if ((Number(state.days?.[today]) || 0) >= Number(state.dailyBudget || 0)) return 'tope-diario';
  return '';
}

async function readStatus(store, key) {
  const rows = await store.select(`crm_system_status?select=detail&key=eq.${key}`).catch(() => []);
  return rows?.[0]?.detail || {};
}

async function saveStage(store, key, stage) {
  // Se relee el estado completo para no pisar lo del entrenamiento clásico y de los expertos (mismo registro).
  const detail = await readStatus(store, key);
  const cycle = stage.cycle ? { ...stage.cycle, results: (stage.cycle.results || []).slice(-300) } : null;
  const clean = { ...stage, cycle, log: (stage.log || []).slice(-30), pending: (stage.pending || []).slice(0, 10), history: (stage.history || []).slice(-12), candidates: (stage.candidates || []).slice(-60) };
  await store.upsert('crm_system_status', [{ key, ok: true, last_run_at: new Date().toISOString(), detail: { ...detail, recibos: clean } }]);
}

export async function readPublished(store) {
  const detail = await readStatus(store, RECIBOS_RULES_KEY);
  return { rules: Array.isArray(detail.rules) ? detail.rules : [], eval: detail.eval || null, candidates: Array.isArray(detail.candidates) ? detail.candidates : [] };
}

async function publish(store, published) {
  await store.upsert('crm_system_status', [{ key: RECIBOS_RULES_KEY, ok: true, last_run_at: new Date().toISOString(), detail: { ...published, rules: published.rules.slice(-MAX_RULES), candidates: (published.candidates || []).slice(-40), updatedAt: new Date().toISOString() } }]);
  olvidarReglasEnMemoria();
}

/** Resumen de una vuelta de prueba (para guardar, mostrar y publicar). */
export function evalSummary(cycle) {
  const results = cycle?.results || [];
  return {
    startedAt: cycle?.startedAt || null, version: cycle?.version || VERSION_LECTOR, rules: cycle?.rules || 0,
    total: results.length, leidos: results.filter((row) => row.fields?.length).length, errores: results.filter((row) => row.error).length,
    porCampo: accuracyByField(results), perfectos: perfectShare(results), usd: Math.round((Number(cycle?.usd) || 0) * 100) / 100,
  };
}

const PAGO_COLS = 'id,estado,tipo,importe,moneda,fecha_operacion,referencia,archivo_path,created_at,extraccion_json,cliente:clientes(cuit)';

/** Pagos confirmados con archivo que sirven para la prueba (los separados de un archivo con varios pagos no: la IA lee el primero). */
export function evalCandidates(pagos = []) {
  return pagos.filter((pago) => CONFIRMADOS.includes(pago.estado) && pago.archivo_path && !pago.extraccion_json?._de_archivo_multiple && MIME_EXT[String(pago.archivo_path).split('.').pop().toLowerCase()]);
}

// --- Una tanda ---

/**
 * Una tanda de la etapa Recibos: revisa reglas pendientes, escribe las siguientes y prueba el lector contra los pagos
 * confirmados. `evalOnly`: solo la prueba («Probar ahora»). Nunca tira.
 */
export async function recibosRun(environment = process.env, http = fetch, { key = 'ai-training', now = Date.now, budgetMs = 52000, call = (args) => callModel({ ...args, http }), evalOnly = false, manual = false, base = null } = {}) {
  const started = now();
  const store = db(environment, http);
  const state = readRecibosStage(await readStatus(store, key));
  const today = arToday();
  const paused = (await readPause(environment, http)).paused;
  const blocked = canRunRecibos(state, { today, paused, manual, hasKey: Boolean(environment.ANTHROPIC_API_KEY), hasBase: Boolean(environment.SUPABASE_URL && environment.SUPABASE_SERVICE_ROLE_KEY) });
  if (blocked) return { ok: true, skipped: blocked };
  const recibos = base || baseRecibos(environment, http);
  const model = environment.RECIBOS_TRAINING_MODEL || RECIBOS_MODEL;
  const published = await readPublished(store);
  const counts = { ...state.counts };
  const tries = { ...state.tries };
  const topicsDone = new Set(state.topicsDone);
  const bump = (name, by = 1) => { counts[name] = (counts[name] || 0) + by; };
  let spent = 0;
  const runBudget = Math.max(0.2, Number(state.runBudget) || RECIBOS_DEFAULTS.runBudget);
  const timeLeft = () => budgetMs - (now() - started);
  const budgetLeft = () => Math.min(runBudget, Number(state.dailyBudget || 0) - (Number(state.days?.[today]) || 0)) - spent;
  const rules = [...published.rules];
  let pending = [...state.pending];
  let newRules = 0;

  // La vuelta de prueba: cubre todos los pagos confirmados; la siguiente empieza cuando cambiaron las reglas o pasaron 3 días.
  let cycle = state.cycle;
  const stale = cycle && (Date.parse(`${today}T12:00:00Z`) - Date.parse(`${String(cycle.startedAt).slice(0, 10)}T12:00:00Z`)) / 86400000 >= NEW_CYCLE_DAYS;
  if (!cycle || (cycle.finished && (cycle.rules !== rules.length || stale))) {
    if (cycle?.finished) state.history = [...(state.history || []), evalSummary(cycle)];
    cycle = { startedAt: new Date().toISOString(), version: VERSION_LECTOR, rules: rules.length, done: [], results: [], usd: 0, finished: '' };
  }
  // Una tanda hace UNA de las dos cosas (no entran las dos en el minuto del servidor): si hay trabajo de reglas y de
  // prueba, se alternan; «Probar ahora» solo prueba.
  const fresh = (state.candidates || []).slice(state.candidatesUsed || 0);
  const rulesWork = pending.length > 0 || fresh.length >= 3 || RECIBOS_TOPICS.some((topic) => !topicsDone.has(topic.id));
  const evalWork = !cycle.finished;
  const doRules = !evalOnly && rulesWork && (!evalWork || state.lastKind !== 'reglas');
  state.lastKind = doRules ? 'reglas' : 'prueba';

  if (doRules) {
    // 1) Revisar lo que escribió el experto en la tanda anterior (segundo experto).
    const toReview = pending.splice(0, 4);
    if (toReview.length && timeLeft() > REVIEW_MS + 2000 && budgetLeft() > 0.2) {
      const results = await Promise.all(toReview.map((item) => {
        const topic = item.topic === ERRORS_TOPIC.id ? ERRORS_TOPIC : RECIBOS_TOPIC_BY_ID[item.topic] || ERRORS_TOPIC;
        const approved = rules.filter((rule) => rule.topic === item.topic).map((rule) => `- ${rule.text}`).join('\n') || '(ninguna)';
        const content = `TEMA: ${topic.name} — ${topic.brief}\n\nREGLAS YA APROBADAS:\n${approved}\n\nREGLAS NUEVAS:\n${item.rules.map((rule, index) => `[${index}] ${rule}`).join('\n')}`;
        return withDeadline(call({ environment, model, system: RULES_REVIEW_PROMPT, messages: [{ role: 'user', content }], maxTokens: 3000, effort: 'low', timeoutMs: REVIEW_MS }), REVIEW_MS + 500, { ok: false, error: 'No llegó a tiempo.' })
          .then((result) => ({ item, result }));
      }));
      for (const { item, result } of results) {
        spent += estimateUsd(result.model || model, result.usage || {});
        const review = result.ok ? applyRulesReview(item.rules, result.text) : null;
        if (!review?.ok) {
          tries[item.id] = (tries[item.id] || 0) + 1;
          state.lastError = clip(result.error || 'El revisor no contestó en el formato esperado.', 200);
          bump('errores');
          if (tries[item.id] < MAX_TRIES) pending.push(item); else { topicsDone.add(item.id); bump('abandonadas'); }
          continue;
        }
        topicsDone.add(item.id);
        bump('reglas-rechazadas', review.rejected);
        for (const text of review.kept) {
          if (isKnownRule(rules, text)) { bump('repetidas'); continue; }
          rules.push({ id: `${item.topic}:${Date.now().toString(36)}:${newRules}`, topic: item.topic, text, at: new Date().toISOString() });
          newRules += 1;
          bump('reglas-aprobadas');
        }
      }
    }

    // 2) Escribir lo siguiente: los temas que faltan y, si hay errores medidos nuevos, reglas a partir de ellos.
    const pendingIds = new Set(pending.map((item) => item.id));
    const next = RECIBOS_TOPICS.filter((topic) => !topicsDone.has(topic.id) && !pendingIds.has(topic.id)).slice(0, 3).map((topic) => ({ id: topic.id, topic }));
    if (fresh.length >= 3 && next.length < 4) next.push({ id: `errores:${(state.candidatesUsed || 0) + fresh.length}`, topic: ERRORS_TOPIC, errors: fresh.slice(-20) });
    if (next.length && timeLeft() > GEN_MS + 2000 && budgetLeft() > 0.4) {
      const results = await Promise.all(next.map((unit) => {
        const isErrors = unit.topic.id === ERRORS_TOPIC.id;
        const system = isErrors ? errorsExpertPrompt() : rulesExpertPrompt(unit.topic);
        const content = isErrors
          ? `ERRORES MEDIDOS (qué leyó la IA → qué confirmó administración):\n${unit.errors.map((row) => `- ${row.tipo || row.documento || 'comprobante'}${row.banco ? ` de ${row.banco}` : ''} (${row.archivo}): ${EVAL_FIELD_NAME[row.campo] || row.campo} leído «${row.leido ?? 'vacío'}» → confirmado «${row.confirmado}»`).join('\n')}`
          : `Escribí las reglas para el tema «${unit.topic.name}».`;
        return withDeadline(call({ environment, model, system, messages: [{ role: 'user', content }], maxTokens: 3000, effort: 'medium', timeoutMs: GEN_MS }), GEN_MS + 500, { ok: false, error: 'No llegó a tiempo.' })
          .then((result) => ({ unit, result }));
      }));
      for (const { unit, result } of results) {
        spent += estimateUsd(result.model || model, result.usage || {});
        if (unit.topic.id === ERRORS_TOPIC.id) state.candidatesUsed = (state.candidatesUsed || 0) + fresh.length;
        if (!result.ok || result.cut) {
          tries[unit.id] = (tries[unit.id] || 0) + 1;
          state.lastError = clip(result.error || 'Respuesta cortada.', 200);
          bump('errores');
          if (tries[unit.id] >= MAX_TRIES) { topicsDone.add(unit.id); bump('abandonadas'); }
          continue;
        }
        const proposed = parseRules(result.text).filter((text) => !isKnownRule(rules, text));
        if (!proposed.length) { topicsDone.add(unit.id); bump('sin-material'); continue; }
        pending.push({ id: unit.id, topic: unit.topic.id, rules: proposed });
        bump('reglas-escritas', proposed.length);
      }
    }
    if (newRules) await publish(store, { ...published, rules });
  }

  // 3) Probar el lector contra los pagos confirmados (solo lectura).
  let evaluated = 0;
  const mismatches = [];
  if (!doRules && !cycle.finished && timeLeft() > READ_MS + 3000 && budgetLeft() > 0.15) {
    let pagos = [];
    let readOk = false;
    try {
      pagos = evalCandidates(await recibos.get(`pagos?select=${PAGO_COLS}&estado=in.(${CONFIRMADOS.join(',')})&archivo_path=not.is.null&order=created_at.desc&limit=200`));
      readOk = true;
    } catch (error) { state.lastError = clip(`No se pudieron leer los pagos: ${error?.message || error}`, 200); bump('errores'); }
    const done = new Set(cycle.done);
    const todo = pagos.filter((pago) => !done.has(pago.id));
    while (todo.length && timeLeft() > READ_MS + 3000 && budgetLeft() > 0.15) {
      const batch = todo.splice(0, EVAL_PARALLEL);
      const results = await Promise.all(batch.map(async (pago) => {
        const ext = String(pago.archivo_path).split('.').pop().toLowerCase();
        const mime = MIME_EXT[ext];
        const nombre = String(pago.archivo_path).split('/').pop();
        let bytes;
        try { bytes = await recibos.bajar(pago.archivo_path); } catch { return { pago, error: 'sin-archivo', usd: 0 }; }
        // Mismas condiciones que una lectura nueva: reglas por nombre y tipo de archivo, y ejemplos del equipo SIN las
        // correcciones de este mismo pago (sería pasarle la respuesta).
        const [ejemplos, reglas] = await Promise.all([
          ejemplosParaLeer(recibos, nombre, { excluirPagoId: pago.id }).catch(() => ''),
          reglasParaLeer(environment, http, { nombre, mime }).catch(() => ({ texto: '' })),
        ]);
        const lectura = await withDeadline(leerArchivo({ environment, http, mime, data: bytes.toString('base64'), nombre, now: Date.parse(pago.created_at) || Date.now(), system: systemLector({ ejemplos, reglas: reglas.texto }), timeoutMs: READ_MS - 2000 }), READ_MS, { error: 'No llegó a tiempo.', usd: 0 });
        if (lectura.error) return { pago, error: clip(lectura.error, 120), usd: lectura.usd || 0 };
        return { pago, nombre, fields: compareReading(lectura.datos, pago, { nombre }), datos: lectura.datos, usd: lectura.usd || 0 };
      }));
      for (const row of results) {
        spent += row.usd;
        cycle.usd = (Number(cycle.usd) || 0) + row.usd;
        cycle.done = [...cycle.done, row.pago.id];
        if (row.error) { bump(row.error === 'sin-archivo' ? 'sin-archivo' : 'errores-lectura'); if (row.error !== 'sin-archivo') cycle.results = [...cycle.results, { id: row.pago.id, error: row.error }]; continue; }
        evaluated += 1;
        bump('pagos-probados');
        cycle.results = [...cycle.results, { id: row.pago.id, fields: row.fields.map(({ campo, ok }) => ({ campo, ok })) }];
        for (const field of row.fields.filter((entry) => !entry.ok)) {
          mismatches.push({ pago_id: row.pago.id, campo: field.campo, leido: field.leido == null ? null : clip(field.leido, 60), confirmado: clip(field.confirmado, 60), archivo: clip(row.nombre, 80), tipo: row.pago.tipo || null, documento: row.datos?.documento || null, banco: clip(row.datos?.banco_emisor, 40) || null, at: new Date().toISOString() });
        }
      }
    }
    if (!todo.length && readOk) cycle.finished = today;
  }
  // Candidatos para aprender: los errores de lectura (el CUIT del cliente no: puede pagar un tercero).
  const learnable = mismatches.filter((row) => row.campo !== 'cuit');
  const candidates = [...(state.candidates || []), ...learnable].slice(-60);
  if (candidates.length < (state.candidates || []).length + learnable.length) state.candidatesUsed = Math.max(0, (state.candidatesUsed || 0) - ((state.candidates || []).length + learnable.length - candidates.length));
  const summary = evalSummary(cycle);
  if (evaluated) await publish(store, { ...published, rules, eval: summary, candidates: [...(published.candidates || []), ...mismatches].slice(-40) });

  const days = { ...state.days, [today]: Math.round(((Number(state.days?.[today]) || 0) + spent) * 10000) / 10000 };
  const log = [...(state.log || []), { at: new Date().toISOString(), reglas: newRules, probados: evaluated, errores: mismatches.length, spent: Math.round(spent * 10000) / 10000 }];
  const left = RECIBOS_TOPICS.filter((topic) => !topicsDone.has(topic.id)).length;
  await saveStage(store, key, { ...state, days, counts, tries, topicsDone: [...topicsDone], pending, cycle, candidates, log, lastRunAt: new Date().toISOString(), topicsLeft: left });
  return { ok: true, reglas: newRules, probados: evaluated, errores: mismatches.length, spent, topicsLeft: left, pending: pending.length, evalDone: Boolean(cycle.finished), idle: !newRules && !evaluated && !pending.length && left === 0 && Boolean(cycle.finished) };
}

/** Lo que muestra la pantalla (Configuración → Asistente → Entrenamiento intensivo → Recibos). */
export async function recibosSummary(store, key = 'ai-training') {
  const state = readRecibosStage(await readStatus(store, key));
  const published = await readPublished(store);
  const cycle = state.cycle;
  const byTopic = [...RECIBOS_TOPICS, ERRORS_TOPIC].map((topic) => ({ id: topic.id, name: topic.name, rules: published.rules.filter((rule) => rule.topic === topic.id).length, done: state.topicsDone.includes(topic.id) || (topic.id === ERRORS_TOPIC.id && published.rules.some((rule) => rule.topic === topic.id)) }));
  return {
    enabled: state.enabled, until: state.until, dailyBudget: state.dailyBudget, runBudget: state.runBudget,
    spentToday: Number(state.days?.[arToday()]) || 0, spentTotal: Math.round(recibosSpent(state) * 100) / 100,
    rules: published.rules.length, topics: RECIBOS_TOPICS.length, topicsDone: RECIBOS_TOPICS.filter((topic) => state.topicsDone.includes(topic.id)).length,
    byTopic, pending: state.pending.length, counts: state.counts,
    eval: cycle ? { ...evalSummary(cycle), finished: cycle.finished || '' } : null,
    history: (state.history || []).slice(-6).reverse(),
    candidates: (published.candidates || []).slice(-12).reverse(),
    log: (state.log || []).slice(-6).reverse(), lastError: state.lastError || '',
  };
}

export async function setRecibos(store, key, { enabled, dailyBudget, runBudget, by }) {
  const state = readRecibosStage(await readStatus(store, key));
  const daily = Math.max(1, Math.min(60, Number(dailyBudget) || state.dailyBudget));
  const perRun = Math.max(0.5, Math.min(10, Number(runBudget) || state.runBudget));
  await saveStage(store, key, { ...state, enabled: enabled === true, dailyBudget: daily, runBudget: Math.min(perRun, daily), by });
}

/** Borra las reglas aprendidas (el lector vuelve a leer sin ellas) y apaga la etapa. La prueba no se toca. */
export async function undoRecibos(store, key) {
  const published = await readPublished(store);
  await publish(store, { ...published, rules: [] });
  const state = readRecibosStage(await readStatus(store, key));
  await saveStage(store, key, { ...state, enabled: false, topicsDone: [], pending: [], tries: {}, candidatesUsed: 0, undoneAt: new Date().toISOString() });
}
