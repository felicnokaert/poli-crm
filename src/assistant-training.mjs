// Prueba del asistente con preguntas reales de Mercado Libre (21/10, pedido de Felipe: "probá y entrená a la
// IA con las mismas preguntas de Mercado Libre"). Se toma una pregunta ya respondida, se le pasa a la IA lo
// que el equipo respondió en OTRAS preguntas de esa misma publicación (la respuesta real queda afuera) y se
// compara con lo que respondimos de verdad. Si la IA le erra, Felipe le enseña la respuesta correcta.
import { buildAiContext, cleanAnswer, detectIntent, guideFacts, listingContext, quantities, teamAnswer } from './assistant-answer.mjs';

// Mezcla estable (la misma semilla da el mismo orden) para no repetir siempre las mismas preguntas.
function shuffle(list, seed) {
  const copy = [...list];
  let state = (Math.abs(Math.floor(seed)) % 2147483646) + 1;
  for (let index = copy.length - 1; index > 0; index -= 1) {
    state = (state * 16807) % 2147483647;
    const other = state % (index + 1);
    [copy[index], copy[other]] = [copy[other], copy[index]];
  }
  return copy;
}

// 6/12: preguntas que no miden lo que sabe el asistente: la respuesta real depende del momento (stock, precio, costo de envío,
// un link de compra) o la pregunta es una continuación sin contexto («1 metro aproximadamente»). La IA no puede ni debe
// saberlo: en el examen bajaban el puntaje sin enseñar nada.
const TIME_BOUND = /\$\s*\d|\b(sin stock|no (tenemos|hay|contamos con) stock|no tenemos (en )?stock|stock disponible|nos ingresa|ingresa(n)? (la|el|en)|semana (pr[oó]xima|que viene)|el (costo|valor) (del|de) env[ií]o|env[ií]o (te )?(sale|cuesta|tiene un costo)|aproximadamente \$)/i;
export function examinable(row = {}) {
  const question = String(row.question || '').replace(/\s+/g, ' ').trim();
  const answer = String(row.answer || '');
  if (TIME_BOUND.test(answer)) return false;
  const plainAnswer = answer.replace(/https?:\/\/\S+/g, '').replace(/\s+/g, ' ').trim();
  if (/https?:\/\//.test(answer) && plainAnswer.length < 90) return false; // la respuesta es casi solo un link
  if (/^\d/.test(question) && question.split(' ').length <= 4) return false; // continuación de otra pregunta
  return true;
}

// Preguntas con un tema reconocible (rendimiento, tiempos, mezcla…), una por publicación, de publicaciones
// con 3 o más preguntas (ahí hay respuesta del equipo para comparar).
export function pickQuestions(questions = [], titles = {}, { count = 10, seed = Date.now() } = {}) {
  const perItem = new Map();
  for (const row of questions) {
    if (!row?.item_id || !String(row.answer || '').trim()) continue;
    perItem.set(row.item_id, (perItem.get(row.item_id) || 0) + 1);
  }
  const candidates = shuffle(questions.filter((row) => row?.item_id && perItem.get(row.item_id) >= 3 && String(row.answer || '').trim()
    && detectIntent(row.question) && examinable(row)), seed);
  const used = new Set();
  const picked = [];
  for (const row of candidates) {
    if (used.has(row.item_id)) continue;
    used.add(row.item_id);
    picked.push({ ...row, title: titles[row.item_id] || '', intent: detectIntent(row.question) });
    if (picked.length >= count) break;
  }
  return shuffle(picked, seed + 1);
}

// La pregunta tal como la haría alguien del equipo: con el producto (el título de la publicación).
export function trainingQuestion(row) {
  const question = String(row.question || '').replace(/\s+/g, ' ').trim();
  return row.title ? `Un cliente pregunta por "${row.title}": ${question}` : question;
}

// Contexto para la IA sin la respuesta real: las demás preguntas de la publicación, las guías y lo enseñado.
// 3/11: respuestas del equipo en OTRAS publicaciones de la misma familia de producto (ej. Poxiplast 150 g, 750 g, 3 kg): muchas
// "sin dato" tenían la respuesta en la publicación hermana. Primero las del mismo tema, hasta `max`.
export function familySiblings(row, questions = [], titles = {}, { max = 12 } = {}) {
  const family = shortProduct(titles[row.item_id] || row.title || '');
  if (!family) return [];
  const intent = row.intent || detectIntent(row.question);
  const pool = questions.filter((other) => other.item_id !== row.item_id && String(other.answer || '').trim() && shortProduct(titles[other.item_id] || '') === family);
  const sameTopic = intent ? pool.filter((other) => (other.intent || detectIntent(other.question)) === intent) : [];
  const rest = pool.filter((other) => !sameTopic.includes(other));
  return [...sameTopic, ...rest].slice(0, max).map((other) => ({ ...other, family: titles[other.item_id] || '' }));
}

export function trainingContext(row, siblings = [], { guides = [], taught = [], listing = null, family = [] } = {}) {
  const others = [...siblings, ...family].filter((other) => other.id !== row.id && String(other.answer || '').trim())
    .map((other) => ({ kind: 'pregunta', body: `${other.family ? `[Otra publicación de la familia: ${String(other.family).slice(0, 80)}] ` : ''}Pregunta: ${other.question}\nRespuesta: ${other.answer}` }));
  const intent = row.intent || detectIntent(row.question);
  const team = intent ? teamAnswer(others, intent) : null;
  const facts = intent ? guideFacts(guides, `${row.title} ${row.question}`, intent) : [];
  return { team, context: buildAiContext({ intent, facts, team, mlRows: others, taught, listing: listing ? listingContext(listing) : '', query: row.question }) };
}

export const realAnswer = (row) => cleanAnswer(row.answer || '') || String(row.answer || '');

// Respuestas sugeridas para enseñarle (21/10): por publicación y tema, la respuesta que el equipo repitió
// en 3 o más preguntas. Felipe las revisa y aprueba; nada se guarda solo.
const GENERIC = new Set(['resina', 'resinas', 'epoxi', 'epoxy', 'kit', 'kg', 'kgs', 'kilo', 'kilos', 'litro', 'litros', 'gr', 'grs', 'por', 'para', 'con', 'de', 'la', 'el', 'x', 'y', 'cristal', 'transparente', 'poliplast', 'envio', 'gratis', 'pack', 'unidad', 'unidades', 'espuma', 'espumas', 'poliuretano', 'expandido', 'aerosol', 'placa', 'lamina', 'vidrio', 'liquido', 'color', 'artesanias', 'joya', 'mualidades', 'manualidades', 'plastico', 'reforzado', 'fibra', 'proyectable', 'aislante', 'termoacustica', 'original', 'oferta', 'promo']);

export function shortProduct(title = '') {
  const words = String(title).split(/\s+/).filter((word) => word.length > 2 && !/\d/.test(word) && !GENERIC.has(word.toLowerCase()));
  return words.slice(0, 2).join(' ');
}

// Respuestas que no sirven para enseñar: de 4 palabras o menos y sin ningún número («Si le sirve perfectamente») o que son casi solo un link.
export function worthTeaching(text = '') {
  const plain = String(text).replace(/https?:\/\/\S+/g, '').replace(/\s+/g, ' ').trim();
  const hadLink = /https?:\/\//.test(String(text));
  if (plain.split(' ').filter(Boolean).length < 5 && !/\d/.test(plain)) return false; // corta y sin ningún dato (número): no enseña nada
  if (hadLink && plain.length < 60) return false;
  return true;
}

export function suggestTeachings(questions = [], titles = {}, { taught = [], minUses = 3, max = 30 } = {}) {
  const byItem = new Map();
  for (const row of questions) {
    if (!row?.item_id || !String(row.answer || '').trim()) continue;
    if (!byItem.has(row.item_id)) byItem.set(row.item_id, []);
    byItem.get(row.item_id).push(row);
  }
  const known = new Set(taught.map((entry) => `${String(entry.product || '').toLowerCase()}|${String(entry.question || '').toLowerCase()}`));
  const out = [];
  for (const [itemId, rows] of byItem) {
    if (rows.length < minUses) continue;
    const byIntent = new Map();
    for (const row of rows) {
      const intent = detectIntent(row.question);
      if (!intent) continue;
      if (!byIntent.has(intent.key)) byIntent.set(intent.key, { intent, rows: [] });
      byIntent.get(intent.key).rows.push({ kind: 'pregunta', body: `Pregunta: ${row.question}\nRespuesta: ${row.answer}` });
    }
    for (const { intent, rows: asked } of byIntent.values()) {
      const team = teamAnswer(asked, intent);
      if (!team || team.varied || team.uses < minUses) continue;
      if (!worthTeaching(team.text)) continue;
      const product = shortProduct(titles[itemId] || '') || baseProduct([titles[itemId] || '']);
      const question = `${intent.label} (${intent.search.join(', ')})`;
      const key = `${product.toLowerCase()}|${question.toLowerCase()}`;
      if (!product || known.has(key)) continue;
      out.push({ id: `${itemId}-${intent.key}`, title: titles[itemId] || '', titles: [titles[itemId] || ''], product, question, answer: team.text, uses: team.uses, total: team.total, signature: `${intent.key}|${answerSignature(team.text)}` });
    }
  }
  // 22/10 (Felipe: "la resina epoxi rinde lo que rinde, pero me aparece en 700 g, 450 g y 25 kg"): la misma
  // respuesta del mismo tema en variantes de un producto (otro peso, otro tamaño) se muestra una sola vez.
  const groups = new Map();
  for (const entry of out) {
    const group = groups.get(entry.signature);
    if (!group) { groups.set(entry.signature, { ...entry }); continue; }
    group.titles.push(...entry.titles);
    group.uses += entry.uses;
    group.total += entry.total;
    if (entry.answer.length < group.answer.length) group.answer = entry.answer;
  }
  return [...groups.values()].map(({ signature, ...entry }) => {
    if (entry.titles.length < 2) return entry;
    const product = baseProduct(entry.titles) || entry.product;
    return { ...entry, product, title: `${entry.titles.length} variantes: ${entry.titles.slice(0, 3).join(' · ')}${entry.titles.length > 3 ? '…' : ''}` };
  })
    .filter((entry) => !known.has(`${entry.product.toLowerCase()}|${entry.question.toLowerCase()}`))
    .sort((a, b) => b.uses - a.uses).slice(0, max);
}

// Mismo dato aunque esté escrito distinto: los números con su unidad, o el texto sin signos.
function answerSignature(text = '') {
  const numbers = quantities(text).join(' | ');
  return numbers || String(text).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
}

// Lo que comparten los títulos de las variantes, sin pesos ni medidas ("Resina Epoxi Cristal 700 Gr" y
// "Resina Epoxi Cristal 25 Kg" → "Resina Epoxi Cristal"). Con un solo título, sus primeras palabras.
const SIZE_WORD = /\d|^(x|kg|kgs|kilos?|gr|grs|gramos|g|lt|lts|litros?|ml|cc|cm|mm|m2|mts?|unidades?|pack|kit|de|con|por|para|envio|gratis)$/i;
export function baseProduct(titleList = []) {
  const lists = titleList.map((title) => String(title).split(/\s+/).filter((word) => word && !SIZE_WORD.test(word)));
  if (!lists.length || !lists[0].length) return '';
  const common = [];
  for (let index = 0; index < 3; index += 1) {
    const word = lists[0][index];
    if (!word || !lists.every((list) => (list[index] || '').toLowerCase() === word.toLowerCase())) break;
    common.push(word);
  }
  if (common.length) return common.join(' ');
  const shared = lists[0].filter((word) => lists.every((list) => list.some((other) => other.toLowerCase() === word.toLowerCase())));
  return shared.slice(0, 3).join(' ');
}

// "Respuestas que no coinciden" (22/10): mismo producto y tema, pero el equipo respondió con números distintos
// en Mercado Libre (ej. "rinde 2 m² a 2 cm" y "rinde 1,5 m² a 2 cm"). Felipe elige la correcta y queda enseñada.
// Solo temas con números (rendimiento, tiempos, mezcla, espesor, temperatura). Sin IA ni costo.
const NUMERIC = new Set(['rendimiento', 'tiempos', 'mezcla', 'espesor', 'temperatura']);
const flat = (text) => String(text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const splitSentences = (text) => String(text).split(/(?<=[.!?])\s+/).map((part) => part.trim()).filter((part) => part.length > 8);

export function conflictingAnswers(questions = [], titles = {}, { taught = [], minUses = 2, max = 25 } = {}) {
  const groups = new Map();
  for (const row of questions) {
    if (!row?.item_id || !String(row.answer || '').trim()) continue;
    const intent = detectIntent(row.question);
    if (!intent || !NUMERIC.has(intent.key)) continue;
    const title = titles[row.item_id] || '';
    const product = shortProduct(title) || baseProduct([title]);
    if (!product) continue;
    const key = `${product.toLowerCase()}|${intent.key}`;
    if (!groups.has(key)) groups.set(key, { product, intent, titles: new Set(), answers: [] });
    const group = groups.get(key);
    group.titles.add(title);
    group.answers.push({ question: row.question, answer: cleanAnswer(row.answer) });
  }
  const isTaught = (product, intent) => taught.some((entry) => flat(entry.product) === flat(product) && detectIntent(entry.question)?.key === intent.key);
  const out = [];
  for (const group of groups.values()) {
    if (isTaught(group.product, group.intent)) continue;
    const options = new Map();
    for (const { question, answer } of group.answers) {
      const parts = splitSentences(answer).filter((sentence) => group.intent.line.some((word) => flat(` ${sentence} `).includes(flat(word))));
      const signature = quantities(parts.join(' ')).join(' | ');
      if (!signature) continue;
      const option = options.get(signature) || { signature, uses: 0, texts: [], question };
      option.uses += 1;
      option.texts.push(parts.join(' '));
      options.set(signature, option);
    }
    const kept = [...options.values()].filter((option) => option.uses >= minUses).sort((a, b) => b.uses - a.uses);
    if (kept.length < 2) continue;
    out.push({
      id: `${group.product}-${group.intent.key}`,
      product: group.product,
      intent: group.intent.label,
      question: `${group.intent.label} (${group.intent.search.join(', ')})`,
      titles: [...group.titles].slice(0, 4),
      options: kept.slice(0, 4).map((option) => ({ signature: option.signature, uses: option.uses, text: option.texts.sort((a, b) => a.length - b.length)[0] })),
      total: kept.reduce((sum, option) => sum + option.uses, 0),
    });
  }
  return out.sort((a, b) => b.total - a.total).slice(0, max);
}

// "Preguntas sin buena respuesta" (22/10, Felipe: "que el sistema aprenda de sí mismo"): si la IA contesta
// que no tiene el dato, deriva a alguien o usa conocimiento general, se anota sola para que Felipe la
// enseñe. Así lo que falta cargar aparece sin esperar a que alguien vote 👎.
const GAP = [
  /dato general/i,
  /no (lo )?(tengo|tenemos|encuentro|encontr[eé]|figura|aparece|est[aá] (cargad|en el contexto)|hay (datos?|informaci))/i,
  /(el contexto|el crm) no (trae|tiene|incluye|dice)/i,
  /(consult[aá]|preguntale|confirm[aá]) (con|a) (juan|ezequiel|brenda|yuliani|david)/i,
];
export function answerHasGap(text = '') {
  return GAP.some((pattern) => pattern.test(String(text)));
}

// Evaluación automática (3/11): resumen de una tanda con veredicto del juez por pregunta.
// results: [{ intent: { label }, verdict: 'correcta' | 'parcial' | 'incorrecta' | 'sin-dato' }]
export const VERDICT_LABEL = { correcta: 'Correcta', parcial: 'Parcial', incorrecta: 'Incorrecta', 'sin-dato': 'Sin dato' };

export function evalSummary(results = []) {
  const done = (results || []).filter((row) => row?.verdict);
  const count = (verdict) => done.filter((row) => row.verdict === verdict).length;
  const pct = (n, total) => (total ? Math.round((n / total) * 100) : 0);
  const byIntent = new Map();
  for (const row of done) {
    const label = row.intent?.label || 'Otro';
    const entry = byIntent.get(label) || { label, n: 0, ok: 0 };
    entry.n += 1; if (row.verdict === 'correcta') entry.ok += 1;
    byIntent.set(label, entry);
  }
  return {
    total: done.length, correcta: count('correcta'), parcial: count('parcial'), incorrecta: count('incorrecta'), sinDato: count('sin-dato'),
    pct: pct(count('correcta'), done.length),
    // «Sirve» = correcta o parcial: el cliente igual recibe lo principal.
    pctServe: pct(count('correcta') + count('parcial'), done.length),
    byIntent: [...byIntent.values()].map((entry) => ({ label: entry.label, n: entry.n, pct: pct(entry.ok, entry.n) })).sort((a, b) => a.pct - b.pct || b.n - a.n),
  };
}

// Historial de tandas para ver si el asistente mejora (se guarda en el navegador de Felipe; últimas 20).
export function appendEvalHistory(history = [], summary = {}, { now = new Date().toISOString(), tokens = 0 } = {}) {
  if (!summary.total) return Array.isArray(history) ? history : [];
  const entry = { at: now, total: summary.total, pct: summary.pct, pctServe: summary.pctServe, incorrecta: summary.incorrecta, sinDato: summary.sinDato, tokens };
  return [entry, ...(Array.isArray(history) ? history : [])].slice(0, 20);
}
