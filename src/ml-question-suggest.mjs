// «Sugerir» respuesta a una pregunta de Mercado Libre (04/12, pedido de Felipe: «ilimitada, no como Real Trends con 5
// por día»). Reglas sin IA, compartidas por la pantalla (src/MlQuestions.jsx) y las pruebas:
//  1. Respuestas nuestras a preguntas PARECIDAS en ESA publicación y en el mismo producto (mismo SKU en otras
//     publicaciones o cuentas). Si una se repitió 3 o más veces, se muestra al instante («Respuesta que ya usamos N
//     veces») y NO se llama a la IA.
//  2. Si no hay una repetida, la IA (modo ml-pregunta) recibe, en este orden: esas respuestas, la ficha técnica del
//     producto, los datos de la publicación (título, atributos, descripción) y el envío.
//  3. Envío: el CRM no sabe en qué zonas el envío es gratis (Mercado Libre lo calcula por código postal). Si la pregunta
//     es de envío o nombra un lugar, la sugerencia nunca promete envío gratis ni un costo: dice que lo ve en la
//     publicación poniendo su código postal.
// Sin imports a propósito de cosas del servidor: lo usa el navegador.

export const MIN_REPEATS = 3;

const STOP = new Set(('hola buen buenas buenos dia dias tarde tardes noche noches como esta estan saludos gracias consulta consulto pregunta '
  + 'quisiera queria quiero saber puede pueden podes podria tiene tienen tenes viene vienen sirve para por con sin del las los una uno unos unas '
  + 'que cual cuales cuanto cuanta cuantos cuantas donde cuando esto este esta eso ese esa hay muy mas pero desde hasta sobre otro otra '
  + 'producto articulo publicacion favor mucho tambien algo ustedes usted vos ese sus son ser era fue estar').split(' '));

export const plainText = (value = '') => String(value || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

/** Palabras con contenido (sin saludos ni relleno), con un recorte simple de plurales. */
export function keywords(text = '') {
  return [...new Set(plainText(text).replace(/https?:\/\/\S+/g, ' ').split(/[^a-z0-9ñ]+/).filter((word) => (word.length >= 3 || (/\d/.test(word) && /[a-z]/.test(word))) && !STOP.has(word))
    .map((word) => (word.length > 4 && /es$/.test(word) ? word.slice(0, -2) : word.length > 3 && /s$/.test(word) ? word.slice(0, -1) : word)))];
}

/** Parecido entre dos preguntas: parte de las palabras con contenido que comparten (0 a 1). */
export function similarity(a = '', b = '') {
  const left = keywords(a);
  const right = new Set(keywords(b));
  if (!left.length || !right.size) return 0;
  const shared = left.filter((word) => right.has(word)).length;
  return shared / Math.min(left.length, right.size);
}

// «Hola», «Buenas», «Buen día», «Buenas tardes» al principio (dos veces: «Hola, buenas tardes!»).
const GREETING = /^\s*(hola|buen(os|as)?( (dias?|tardes?|noches?))?)\b[\s!,.]*/;

/** Clave de una respuesta para contar repeticiones: sin saludo, despedida, signos ni mayúsculas. */
export function answerKey(text = '') {
  // 6/12: «Hola ESGA3225222 …» lleva el apodo del comprador: sin sacarlo, la misma respuesta a 3 compradores distintos
  // no contaba como repetida.
  return plainText(String(text || '').replace(/^\s*[Hh]ola\s+[A-Z0-9_.-]{4,}(?![a-záéíóúñ])/, 'hola '))
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(GREETING, '').replace(GREETING, '')
    .replace(/(saludos|muchas gracias|gracias por (tu|su) (consulta|pregunta)|quedamos a (tu|su) disposicion|te esperamos)[^.!?]*[.!?]*\s*$/g, '')
    .replace(/[^a-z0-9ñ]+/g, ' ')
    .trim();
}

/**
 * 6/12 (Felipe: «borrar una respuesta aprendida mal»): saca las respuestas que alguien marcó «Esta respuesta está mal: no
 * usarla». `blocked` = claves (answerKey) o un Set de claves. Sin bloqueadas devuelve la misma lista.
 */
export function withoutBlocked(rows = [], blocked = null) {
  const keys = blocked instanceof Set ? blocked : new Set(Array.isArray(blocked) ? blocked : []);
  if (!keys.size) return rows || [];
  return (rows || []).filter((row) => !keys.has(answerKey(row?.answer || '')));
}

// Respuestas cortas sin ningún dato («Hola, sí») no cuentan como «la que ya usamos».
const worthReusing = (text = '') => {
  const words = answerKey(text).split(' ').filter(Boolean);
  return words.length >= 5 || (/\d/.test(text) && words.length >= 2);
};

// ¿La pregunta es de envío? (costo, plazo, retiro, código postal, «llega a…»).
const SHIPPING_WORDS = /\b(env[ií]o|envios|env[ií]an|envias|mand[aá]n|mandas|despach|llega|llegan|llegaria|flete|correo|retir(o|ar|an)|c[oó]digo postal|\bcp\b|gratis|full|colecta|demora|tarda)/i;
// Provincias, ciudades grandes y formas comunes de nombrar un lugar.
const PLACES = /\b(caba|capital federal|capital|gba|amba|conurbano|zona (norte|sur|oeste)|provincia|interior|buenos aires|bs\.? ?as|la plata|mar del plata|bah[ií]a blanca|c[oó]rdoba|rosario|santa fe|mendoza|tucum[aá]n|salta|jujuy|neuqu[eé]n|r[ií]o negro|chubut|santa cruz|tierra del fuego|ushuaia|la pampa|san luis|san juan|catamarca|la rioja|santiago del estero|chaco|formosa|misiones|corrientes|entre r[ií]os|paran[aá]|posadas|resistencia|comodoro|bariloche|neuquen|mi (ciudad|localidad|pueblo|zona)|localidad|pueblo)\b/i;

export const isShippingQuestion = (question = '') => SHIPPING_WORDS.test(String(question || ''));
export const mentionsPlace = (question = '') => PLACES.test(String(question || ''));
/** El lugar que nombra la pregunta («Santa Cruz», «Rosario»), tal como lo escribió. '' si no nombra ninguno. */
export function placeNamed(question = '') {
  const match = String(question || '').match(PLACES);
  return match ? match[0].trim() : '';
}
// AMBA: donde suelen valer los envíos gratis o en el día (Flex). Fuera de acá conviene aclarar que el gratis puede no valer.
const AMBA = /\b(caba|capital federal|capital|gba|amba|conurbano|zona (norte|sur|oeste)|buenos aires|bs\.? ?as|la plata)\b/i;
export const outsideAmba = (question = '') => mentionsPlace(question) && !AMBA.test(String(question || ''));
/** La pregunta toca el envío (de palabra o nombrando un lugar): ahí no se promete envío gratis. */
export const shippingSensitive = (question = '') => isShippingQuestion(question) || mentionsPlace(question);
/** ¿El texto promete envío gratis? */
export const promisesFreeShipping = (text = '') => /(envio|envios|llega|te llega|sin cargo|costo)[^.!?]{0,40}gratis|gratis[^.!?]{0,30}(envio|todo el pais)|sin costo de envio|envio sin cargo/.test(plainText(text));

/** Frase segura para el envío (la usa la IA como guía y la pantalla como aviso). */
export const SHIPPING_SAFE_LINE = 'El costo y el plazo de envío los ves en la publicación poniendo tu código postal.';

/**
 * Respuesta ya usada 3+ veces para una pregunta parecida. Primero en ESTA publicación; si no llega, sumando las del mismo
 * producto (mismo SKU en otras publicaciones o cuentas).
 * rows: [{ question, answer, answered_at, item_id }]. Devuelve { text, count, scope: 'publicacion'|'producto' } o null.
 */
export function repeatedAnswer(question = '', { sameItem = [], sameProduct = [], minRepeats = MIN_REPEATS, minSimilarity = 0.5, blocked = null } = {}) {
  const sensitive = shippingSensitive(question);
  const pick = (rows, scope) => {
    const groups = new Map();
    for (const row of withoutBlocked(rows, blocked)) {
      if (!row?.question || !String(row.answer || '').trim()) continue;
      if (similarity(question, row.question) < minSimilarity) continue;
      if (!worthReusing(row.answer)) continue;
      // Envío: una respuesta vieja que promete envío gratis no sirve si la pregunta es de envío o nombra otro lugar.
      if (sensitive && promisesFreeShipping(row.answer)) continue;
      const key = answerKey(row.answer);
      if (!key) continue;
      const group = groups.get(key) || { count: 0, text: '', at: '' };
      group.count += 1;
      const at = String(row.answered_at || '');
      if (!group.text || at > group.at) { group.text = String(row.answer).trim(); group.at = at; }
      groups.set(key, group);
    }
    const best = [...groups.values()].sort((a, b) => b.count - a.count || (b.at > a.at ? 1 : -1))[0];
    return best && best.count >= minRepeats ? { text: best.text, count: best.count, scope } : null;
  };
  return pick(sameItem, 'publicacion') || (sameProduct?.length ? pick([...(sameItem || []), ...sameProduct], 'producto') : null);
}

/** Respuestas parecidas (para el contexto de la IA): las más parecidas primero, sin repetir el mismo texto. */
export function similarAnswers(question = '', rows = [], { max = 8, minSimilarity = 0.25 } = {}) {
  const seen = new Set();
  return (rows || [])
    .filter((row) => row?.question && String(row.answer || '').trim())
    .map((row) => ({ row, score: similarity(question, row.question) }))
    .filter((entry) => entry.score >= minSimilarity)
    .sort((a, b) => b.score - a.score)
    .filter(({ row }) => { const key = answerKey(row.answer); if (seen.has(key)) return false; seen.add(key); return true; })
    .slice(0, max)
    .map(({ row }) => row);
}

const LOGISTIC = { fulfillment: 'Full (sale desde el depósito de Mercado Libre)', self_service: 'Flex (envío en el día en algunas zonas)', cross_docking: 'Mercado Envíos (colecta)', drop_off: 'Mercado Envíos (se despacha en correo)', xd_drop_off: 'Mercado Envíos (se despacha en correo)' };

/** Lo que se sabe del envío de la publicación, sin inventar. Siempre dice que el costo lo calcula ML por código postal. */
export function shippingContext(item = {}, question = '') {
  const shipping = item?.shipping && typeof item.shipping === 'object' ? item.shipping : {};
  const logistic = item?.logistic_type || shipping.logistic_type || '';
  const lines = ['ENVÍO (lo que figura en la publicación):'];
  if (LOGISTIC[logistic]) lines.push(`- Tipo de envío: ${LOGISTIC[logistic]}.`);
  if (shipping.local_pick_up === true) lines.push('- Acepta retiro en persona.');
  if (shipping.free_shipping === true) lines.push('- La publicación tiene envío gratis en ALGUNAS zonas o condiciones: no sabemos si aplica al comprador.');
  lines.push(`- Costo y plazo: Mercado Libre los calcula por código postal. NUNCA prometas envío gratis, un costo ni un plazo. Si preguntan por el envío o nombran un lugar, decí: "${SHIPPING_SAFE_LINE}"`);
  if (mentionsPlace(question)) lines.push(`- La pregunta nombra un lugar${placeNamed(question) ? ` («${placeNamed(question)}»)` : ''}: no confirmes que el envío a ese lugar es gratis ni cuánto sale.`);
  // 5/12 (Felipe: «envío gratis solo CABA: si el cliente es de Santa Cruz, aclararlo»).
  if (shipping.free_shipping === true && outsideAmba(question)) lines.push(`- La publicación tiene envío gratis en algunas zonas y el comprador nombra un lugar fuera de CABA/GBA: ACLARÁ en la respuesta que el envío gratis puede no valer para ${placeNamed(question) || 'su zona'} y que el costo lo ve poniendo su código postal.`);
  return lines.join('\n');
}

/** El pedacito de la ficha técnica que habla de lo que preguntan (por palabras), con tope de largo. */
export function fichaSnippet(text = '', question = '', { max = 1500 } = {}) {
  const clean = String(text || '').replace(/https?:\/\/\S+/g, '').replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '').replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  const words = keywords(question);
  const sentences = clean.split(/(?<=[.;!?])\s+/).filter(Boolean);
  const scored = sentences.map((sentence, index) => ({ sentence, index, score: words.filter((word) => plainText(sentence).includes(word)).length }));
  const hits = scored.filter((entry) => entry.score > 0).sort((a, b) => b.score - a.score || a.index - b.index);
  const chosen = (hits.length ? hits : scored.slice(0, 6)).slice(0, 12).sort((a, b) => a.index - b.index).map((entry) => entry.sentence);
  return chosen.join(' ').slice(0, max);
}

/** Contexto completo para la IA, en el orden que pidió Felipe. */
export function suggestionPrompt({ item = {}, question = '', sameItem = [], sameProduct = [], ficha = null, listing = '', knowledge = '', rejected = [] } = {}) {
  const parts = [];
  const head = ['PUBLICACIÓN (único dato válido de precio y stock):'];
  if (item.title) head.push(`- Título: ${item.title}`);
  if (typeof item.price === 'number') head.push(`- Precio publicado: ${item.currency === 'USD' ? 'US$' : '$'} ${item.price.toLocaleString('es-AR', { maximumFractionDigits: 2 })}`);
  if (typeof item.available_quantity === 'number') head.push(`- Stock disponible en la publicación: ${item.available_quantity}`);
  if (item.status && item.status !== 'active') head.push(`- Estado: ${item.status === 'paused' ? 'pausada' : item.status}`);
  if (item.sku) head.push(`- SKU: ${item.sku}`);
  parts.push(head.join('\n'));
  const own = similarAnswers(question, sameItem, { max: 8, minSimilarity: 0 });
  if (own.length) parts.push(['LO QUE YA RESPONDIMOS EN ESTA PUBLICACIÓN (las más parecidas primero):', ...own.map((row) => `- P: ${String(row.question).slice(0, 200)}\n  R: ${String(row.answer).slice(0, 300)}`)].join('\n'));
  const product = similarAnswers(question, sameProduct, { max: 6 });
  if (product.length) parts.push(['LO QUE RESPONDIMOS EN OTRAS PUBLICACIONES DEL MISMO PRODUCTO (mismo SKU):', ...product.map((row) => `- P: ${String(row.question).slice(0, 200)}\n  R: ${String(row.answer).slice(0, 300)}`)].join('\n'));
  if (ficha?.text) parts.push(`FICHA TÉCNICA DEL PRODUCTO («${String(ficha.title || 'ficha').slice(0, 100)}»): ${ficha.text}`);
  if (listing) parts.push(listing);
  parts.push(shippingContext(item, question));
  if (knowledge) parts.push(knowledge);
  const discarded = (rejected || []).map((text) => String(text || '').trim()).filter(Boolean).slice(-3);
  if (discarded.length) parts.push(['LA PERSONA DESCARTÓ ESTAS SUGERENCIAS («No usar»): no las repitas; proponé otra respuesta distinta.', ...discarded.map((text) => `- ${text.slice(0, 300)}`)].join('\n'));
  return parts.filter(Boolean).join('\n\n');
}

// ── Aprendizaje (5/12, Felipe: «Usar / No usar, que Poli aprenda») ─────────────────────────────────────────────────
// Cada «Usar» o «No usar» queda en assistant_feedback (lo lee Felipe en Datos → Asistente → 👎 y el entrenamiento):
//  - ml-sugerencia-usada (+1): la usó tal cual o casi.
//  - ml-sugerencia-no-usada (−1): la descartó.
//  - ml-sugerencia-editada (−1): la usó pero la cambió bastante antes de mandarla (queda la sugerida y la que salió).
export const FEEDBACK_SOURCES = {
  'ml-sugerencia-usada': 'Mercado Libre: usaron la sugerencia',
  'ml-sugerencia-no-usada': 'Mercado Libre: descartaron la sugerencia («No usar»)',
  'ml-sugerencia-editada': 'Mercado Libre: usaron la sugerencia pero la cambiaron (abajo, la que se mandó)',
};

/** ¿La respuesta que salió cambió bastante respecto de la sugerida? (no cuenta saludos, signos ni mayúsculas). */
export function editedMuch(suggested = '', sent = '') {
  const a = answerKey(suggested);
  const b = answerKey(sent);
  if (!a || !b) return Boolean(a) !== Boolean(b);
  if (a === b) return false;
  const left = a.split(' ');
  const right = new Set(b.split(' '));
  const kept = left.filter((word) => right.has(word)).length / left.length;
  const lengthRatio = Math.min(a.length, b.length) / Math.max(a.length, b.length);
  return kept < 0.8 || lengthRatio < 0.7;
}

/** Fila para assistant_feedback. vote: 'usada' | 'no-usada' | 'editada'. */
export function suggestionFeedback({ question = '', item = null, suggestion = {}, vote = 'usada', sent = '' } = {}) {
  const product = [item?.title, item?.sku ? `SKU ${item.sku}` : ''].filter(Boolean).join(' · ');
  const origin = suggestion?.source === 'repetida' ? `[ya usada ${suggestion.count || 3}+ veces]` : '[Poli]';
  const text = String(suggestion?.text || '').trim();
  const answer = vote === 'editada' ? `Sugerida ${origin}: ${text}\n\nRespondida: ${String(sent || '').trim()}` : `${origin} ${text}`;
  return {
    question: `[ML${product ? ` · ${product}` : ''}] ${String(question || '').trim()}`.slice(0, 2000),
    answer: answer.slice(0, 4000),
    source: `ml-sugerencia-${vote}`,
    vote: vote === 'usada' ? 1 : -1,
  };
}

/** Aviso extra si el borrador de la IA igual promete envío gratis en una pregunta de envío o con un lugar. */
export function draftWarnings(draft = '', question = '', item = null) {
  const out = shippingSensitive(question) && promisesFreeShipping(draft) ? [`Promete envío gratis: Mercado Libre lo calcula por código postal. Mejor: «${SHIPPING_SAFE_LINE}»`] : [];
  // 5/12: el comprador es de otra provincia y la publicación tiene envío gratis solo en algunas zonas: que la respuesta lo aclare.
  if (item?.shipping?.free_shipping === true && outsideAmba(question) && !/codigo postal|\bcp\b|zona/.test(plainText(draft))) out.push(`El comprador nombra ${placeNamed(question) || 'otra zona'}: aclarale que el envío gratis puede no valer ahí y que lo ve con su código postal.`);
  return out;
}
