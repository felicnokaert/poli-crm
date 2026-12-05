// Entrenamiento etapa 2 «Expertos» (5/12), Coach y Mesa chica con profesores. Anthropic SIEMPRE simulado.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  EXPERT_FAMILIES, PROFESSOR_AREAS, expertUnits, expertsCostEstimate, familyOf, guidesForMesa, productFromDoc, expertProgress,
} from '../src/expert-curriculum.mjs';
import {
  EXPERT, applyReview, canRunExperts, docExpertPrompt, expertsRun, isKnown, parseExpertItems, readExperts,
} from '../lib/ai-experts.mjs';
import { trainingCron } from '../lib/ai-training.mjs';
import { COACH_PROMPT, asksCoach } from '../src/coach.mjs';
import { MESA_AREAS, MESA_AREA_IDS, SPECIALIST_PROMPT, specialistMessages, areaMessages, dailyCostEstimate } from '../src/mesa-chica.mjs';

const text = (n = 400) => 'Relación de mezcla 100 : 110 en peso. Tiempo de crema 8 s. '.repeat(Math.ceil(n / 50));
const DOCS = [
  { id: 'd1', family: 'PURMAC', title: 'Manual PM-1095', product: '', extracted_text: text() },
  { id: 'd2', family: 'Poliuretano', title: 'isoBUNKER 619-SP', product: '', extracted_text: text() },
  { id: 'd3', family: 'Poliuretano', title: 'Ficha ViscoPlast', product: '', extracted_text: text() },
  { id: 'd4', family: 'Resinplast', title: 'RESINA UV - FICHA ', product: '', extracted_text: text() },
  { id: 'd5', family: 'Otra', title: 'Agluplast_11289-FT', product: '', extracted_text: text() },
  { id: 'd6', family: 'Poliuretano', title: 'isoBUNKER 770-IR', product: '', extracted_text: text() },
  { id: 'corta', family: 'Poliuretano', title: 'Vacía', product: '', extracted_text: 'nada' },
];

test('cada ficha va al experto de su familia y con un nombre de producto limpio', () => {
  assert.deepEqual(DOCS.slice(0, 6).map(familyOf), ['maquinas', 'pu-proyectada', 'pu-flexible', 'resinas', 'adhesivos', 'pu-rigida']);
  assert.equal(familyOf({ family: 'Poliurea', title: 'Magic Coat® Imprimante-W' }), 'poliurea');
  assert.equal(familyOf({ family: 'Penosil', title: '4210_PENOSIL_Taco_Químico_TQ-15s_TDS_esp' }), 'penosil');
  assert.equal(familyOf({ family: 'Imperpur', title: 'Sistemas de Impermeabilizacion Roofing BlindaPRO® easy' }), 'imperpur');
  assert.equal(productFromDoc({ title: 'RESINA UV - FICHA ' }), 'RESINA UV');
  assert.equal(productFromDoc({ title: 'isoBUNKER 760-IR.docx' }), 'isoBUNKER 760-IR');
  assert.equal(productFromDoc({ title: 'x', product: '770-IR' }), '770-IR');
  // Las familias pedidas por Felipe están todas.
  for (const id of ['pu-rigida', 'pu-flexible', 'pu-proyectada', 'poliurea', 'resinas', 'prfv', 'gelcoat', 'siliconas', 'penosil', 'adhesivos', 'imperpur', 'pinturas', 'maquinas']) assert.ok(EXPERT_FAMILIES.some((row) => row.id === id), id);
});

test('unidades: 3 temas por ficha con texto, áreas intercaladas y familias alternadas; costo total acotado', () => {
  const units = expertUnits(DOCS);
  const docUnits = units.filter((unit) => unit.kind === 'doc');
  assert.equal(docUnits.length, 18, 'la ficha sin texto no entra');
  assert.ok(units.slice(0, 4).some((unit) => unit.kind === 'area'), 'un área cada tres fichas');
  assert.notEqual(units[0].family, units[1].family, 'no se gastan todas las de una familia primero');
  assert.equal(units.filter((unit) => unit.kind === 'area').length, PROFESSOR_AREAS.reduce((sum, row) => sum + row.topics.length, 0));
  // Con las 62 fichas reales (3 temas cada una) + las guías, el total estimado queda muy por debajo del crédito.
  const real = expertUnits(Array.from({ length: 62 }, (_, index) => ({ id: `r${index}`, family: 'Poliuretano', title: `Ficha ${index}`, extracted_text: text() })));
  const total = expertsCostEstimate(real);
  assert.ok(total < 30, `estimado ${total}`);
  // Mesa chica: ~US$ 3 por día real con 10 áreas (07/12: + Producción y Sistemas; salta corridas cuando el tablero no
  // cambió), del 6 al 24/12. Queda debajo de los ~US$ 100 de crédito; el tope diario (US$ 5) frena igual.
  assert.ok(total + dailyCostEstimate({ skipShare: 0.2 }) * 19 < 90, 'expertos + mesa chica hasta el 24/12 debajo de US$ 90');
  const progress = expertProgress(units, { done: [units[0].id], saved: { [units[0].family]: 2 } });
  assert.equal(progress.families.find((row) => row.id === units[0].family).done, 1);
});

test('lo que escribe el experto: sin precios ni links, y lo general marcado «Dato general»', () => {
  const parsed = parseExpertItems('ok {"producto":"770-IR","items":[{"tema":"mezcla","pregunta":"¿Por qué importa la relación de mezcla?","respuesta":"Si sobra isocianato la espuma queda frágil.","fuente":"general"},{"tema":"x","pregunta":"¿Cuánto sale el kit?","respuesta":"Sale $ 45.000 el kit completo.","fuente":"ficha"},{"pregunta":"¿Dónde veo más?","respuesta":"En https://x.com tenés todo el detalle.","fuente":"ficha"},{"tema":"mezcla","pregunta":"¿Cuál es la relación?","respuesta":"100 : 110 en peso según la ficha.","fuente":"ficha"}]}');
  assert.equal(parsed.items.length, 2);
  assert.equal(parsed.dropped, 2);
  assert.match(parsed.items[0].answer, /^Dato general: /);
  assert.equal(parsed.items[1].answer, '100 : 110 en peso según la ficha.');
  assert.deepEqual(parseExpertItems('nada').items, []);
});

test('el revisor: solo pasa lo aprobado (lo que no menciona no pasa) y puede corregir sin sumar precios', () => {
  const items = [{ question: 'a?', answer: 'uno largo de verdad', fuente: 'ficha' }, { question: 'b?', answer: 'dos largo de verdad', fuente: 'general' }, { question: 'c?', answer: 'tres', fuente: 'ficha' }];
  const review = applyReview(items, '{"revision":[{"i":0,"ok":true,"respuesta":"uno corregido y claro"},{"i":1,"ok":true,"respuesta":"cuesta $ 500 la unidad entera"},{"i":2,"ok":false,"motivo":"inventa"}]}');
  assert.equal(review.kept.length, 2);
  assert.equal(review.kept[0].answer, 'uno corregido y claro');
  assert.match(review.kept[1].answer, /^Dato general: dos largo/, 'la corrección con precio se ignora');
  assert.equal(applyReview(items, 'basura').ok, false);
  assert.equal(applyReview(items, '{"revision":[]}').kept.length, 0);
});

test('no repite lo que ya se sabe del mismo producto', () => {
  const known = [{ product: '770-IR', question: '¿Cuál es la relación de mezcla del 770-IR?' }];
  assert.ok(isKnown(known, '770-ir', '¿Cuál es la relación de mezcla del 770-IR?'));
  assert.ok(isKnown(known, '770-IR', 'Cuál es la relación de mezcla del 770 IR'));
  assert.ok(!isKnown(known, '770-IR', '¿Qué EPP hay que usar al aplicarlo?'));
  assert.ok(!isKnown(known, 'PU-46', '¿Cuál es la relación de mezcla del 770-IR?'));
});

test('frena: apagada por defecto, pausa global, fecha límite 24/12, tope diario y tope total', () => {
  const off = readExperts({});
  assert.equal(off.enabled, false, 'arranca apagada');
  assert.equal(off.until, '2026-12-24');
  assert.equal(off.dailyBudget, 8);
  const on = { ...off, enabled: true };
  assert.equal(canRunExperts(on, { today: '2026-12-06' }), '');
  assert.equal(canRunExperts(off, { today: '2026-12-06' }), 'apagado');
  assert.equal(canRunExperts(on, { today: '2026-12-06', paused: true }), 'pausa-global');
  assert.equal(canRunExperts(on, { today: '2026-12-25' }), 'terminado');
  assert.equal(canRunExperts({ ...on, days: { '2026-12-06': 8 } }, { today: '2026-12-06' }), 'tope-diario');
  assert.equal(canRunExperts({ ...on, days: { a: 20, b: 15 } }, { today: '2026-12-06' }), 'tope-total');
  assert.equal(canRunExperts(on, { today: '2026-12-06', hasKey: false }), 'falta-clave');
  assert.match(docExpertPrompt('pu-rigida', 'funciona'), /SOLO si están escritos en la ficha/);
  assert.match(docExpertPrompt('maquinas', 'fallas'), /máquina/);
});

function fakeStore({ experts, docs = DOCS, knowledge = [] }) {
  let detail = { enabled: false, experts };
  const inserted = [];
  const json = (body, status = 200) => ({ ok: status < 300, status, json: async () => body, text: async () => JSON.stringify(body), headers: { get: () => null } });
  const http = async (url, options = {}) => {
    if (String(url).includes('api.anthropic.com')) throw new Error('no debe llamar a Anthropic de verdad');
    const path = String(url).split('/rest/v1/')[1] || '';
    if (options.method === 'POST' && path.startsWith('assistant_knowledge')) { inserted.push(...JSON.parse(options.body)); return json(null, 201); }
    if (options.method === 'POST' && path.startsWith('crm_system_status')) { detail = JSON.parse(options.body)[0].detail; return json(null, 201); }
    if (path.startsWith('crm_system_status')) return json(path.includes('ai-training') ? [{ detail }] : []);
    if (path.startsWith('technical_documents')) return json(docs);
    if (path.startsWith('assistant_knowledge')) return json(path.includes('offset=0') ? knowledge : []);
    return json([]);
  };
  return { http, inserted, detail: () => detail, environment: { SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'k', ANTHROPIC_API_KEY: 'a' } };
}

function fakeCall(log) {
  return async ({ system, messages, model, effort }) => {
    log.push({ system, model, effort, content: messages[0].content });
    if (/revisor/.test(system)) return { ok: true, model, text: '{"revision":[{"i":0,"ok":true},{"i":1,"ok":false,"motivo":"inventa un tiempo"}]}', usage: { input_tokens: 5000, output_tokens: 300 } };
    if (/guías prácticas/.test(system)) return { ok: true, model, text: '{"items":[{"pregunta":"¿Cómo pido un pago vencido sin perder al cliente?","respuesta":"1. Llamá antes de mandar un mail. 2. Preguntá qué pasó. 3. Acordá fecha y monto."},{"pregunta":"¿Y si no contesta?","respuesta":"Mandá un recordatorio corto con la fecha acordada."}]}', usage: { input_tokens: 2000, output_tokens: 600 } };
    return { ok: true, model, text: '{"producto":"x","items":[{"tema":"mezcla","pregunta":"¿Por qué hay que respetar la relación de mezcla?","respuesta":"Porque la ficha indica 100 : 110 en peso y fuera de eso la espuma no cura bien.","fuente":"mixta"},{"tema":"curado","pregunta":"¿Cuánto tarda en curar?","respuesta":"Cura en 2 horas.","fuente":"ficha"}]}', usage: { input_tokens: 6000, output_tokens: 1500 } };
  };
}

test('una tanda genera con el experto (Opus, esfuerzo medio) y la siguiente revisa y guarda solo lo aprobado', async () => {
  const fake = fakeStore({ experts: { enabled: true, dailyBudget: 8, totalBudget: 35, until: '2099-12-31' } });
  const log = [];
  const first = await expertsRun(fake.environment, fake.http, { call: fakeCall(log), budgetMs: 52000 });
  assert.equal(first.ok, true);
  assert.equal(log.length, 4, '4 temas en paralelo');
  assert.ok(log.every((entry) => entry.model === 'claude-opus-5-5' && entry.effort === 'medium'));
  assert.ok(log.some((entry) => /FICHA TÉCNICA/.test(entry.content)));
  assert.equal(fake.inserted.length, 0, 'nada se guarda sin el revisor');
  assert.equal(fake.detail().experts.pending.length, 4);

  const second = await expertsRun(fake.environment, fake.http, { call: fakeCall(log), budgetMs: 52000 });
  assert.equal(second.ok, true);
  assert.ok(log.slice(4, 8).every((entry) => /revisor/.test(entry.system) && entry.effort === 'low'));
  assert.ok(fake.inserted.length >= 3, 'se guarda lo aprobado');
  assert.ok(fake.inserted.every((row) => row.created_by_email === EXPERT));
  assert.ok(!fake.inserted.some((row) => /2 horas/.test(row.answer)), 'lo que el revisor descartó no se guarda');
  assert.ok(fake.inserted.some((row) => /^Dato general: /.test(row.answer)), 'lo mixto queda marcado');
  assert.ok(fake.inserted.some((row) => row.product === 'Guía · Ventas consultivas' || row.product.startsWith('Guía · ')), 'también guías de área');
  const state = fake.detail().experts;
  assert.ok(state.done.length >= 4);
  assert.ok(Object.values(state.days)[0] > 0, 'anota lo gastado');
});

test('apagada o con tope total no llama a la IA', async () => {
  const log = [];
  const off = fakeStore({ experts: { enabled: false } });
  assert.equal((await expertsRun(off.environment, off.http, { call: fakeCall(log) })).skipped, 'apagado');
  const spent = fakeStore({ experts: { enabled: true, totalBudget: 1, days: { '2026-12-01': 1 } } });
  assert.equal((await expertsRun(spent.environment, spent.http, { call: fakeCall(log) })).skipped, 'tope-total');
  assert.equal(log.length, 0);
});

test('el cron de entrenamiento no corre a los expertos si están apagados (sigue el clásico)', async () => {
  const fake = fakeStore({ experts: { enabled: false } });
  const result = await trainingCron({}, fake.environment, fake.http);
  assert.equal(result.status, 200);
  assert.equal(result.body.experts, undefined);
  assert.equal(result.body.classic.skipped, 'apagado', 'ahora el cuerpo va por etapa (5/12)');
});

test('coach: detecta pedidos de organización y liderazgo, no preguntas de producto', () => {
  for (const question of ['ayudame a organizar mi día', 'cómo delego una tarea a mi equipo', 'me cuesta ser proactivo', '¿qué priorizo hoy?', 'cómo le doy feedback a alguien nuevo']) assert.ok(asksCoach(question), question);
  for (const question of ['¿cuánto rinde el Easyspray?', 'cuándo compró Thorne', 'como organizo las vacaciones del deposito']) assert.ok(!asksCoach(question), question);
  assert.match(COACH_PROMPT, /sueldos, evaluaciones/);
  assert.match(COACH_PROMPT, /3 piedras grandes/);
});

test('mesa chica: 10 profesores por área con método, químicos e ingenieros en ventas, compras y marketing, coaches en RRHH', () => {
  for (const area of MESA_AREA_IDS) {
    assert.equal(MESA_AREAS[area].length, 10, area);
    assert.ok(MESA_AREAS[area].every((row) => row.method && row.method.length > 10), `${area} con método`);
  }
  for (const area of ['ventas', 'compras', 'marketing']) assert.ok(MESA_AREAS[area].some((row) => /qu[ií]mico|ingeniero/i.test(row.name)), area);
  assert.ok(MESA_AREAS.rrhh.filter((row) => /coach/i.test(row.name)).length >= 3);
  assert.match(SPECIALIST_PROMPT, /mejor universidad/);
  const message = specialistMessages({ area: 'ventas', specialist: MESA_AREAS.ventas[7], board: 'b', guides: '- guía uno' })[0].content;
  assert.match(message, /TU MÉTODO: /);
  assert.match(message, /GUÍAS DE LOS PROFESORES[^\n]*\n- guía uno/);
  assert.doesNotMatch(areaMessages({ area: 'ventas', board: 'b' })[0].content, /GUÍAS/);
  assert.deepEqual(guidesForMesa('rrhh'), ['Guía · Liderazgo', 'Guía · Acompañamiento al equipo']);
});
