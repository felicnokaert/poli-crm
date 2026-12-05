// Gerencia → Ventas → «Qué dicen los clientes» (5/12, hoja de ruta de Felipe: un reporte cualitativo semanal que se lee
// en 5 minutos). Todo sin IA, con lo que ya está en la base:
//  1. Qué piden: preguntas de Mercado Libre del período, agrupadas por tema (stock, precio, envío, rendimiento…).
//  2. Por qué no compraron: motivos de rechazo de Prospección y de la Cola del día (team_shared_notes) y pedidos de
//     Mostrador con faltantes, rechazados o cancelados.
//  3. Cómo respondemos: tiempo de respuesta de las preguntas de ML por cuenta (mediana, % en 1 h y en 24 h, sin responder).
//  4. Lo pidieron y no había: publicaciones de ML sin stock con preguntas, y productos de Mostrador con faltantes
//     (si se ofreció otro producto en el pedido final, «hubo alternativa»).
// El botón «Resumir con IA» manda voiceText(report) y la IA solo lo redacta (lib/assistant-ai.mjs VOICE_PROMPT).
import { INTENTS, detectIntent, understand } from './assistant-answer.mjs';
import { REJECTION_REASONS } from './prospect-model.mjs';

export const VOICE_PERIODS = [
  { id: 'semana-pasada', label: 'Semana pasada' },
  { id: '7dias', label: 'Últimos 7 días' },
  { id: 'mes', label: 'Este mes' },
];

const STOCK_ASK = /\b(stock|disponib\w*|cuando (entra|ingresa|vuelve|vuelven|tienen)|repon\w*|sin stock|agotad\w*|(tenes|tienen|hay) (mas|unidades))\b/i;
const PRICE_ASK = /\b(precio\w*|cuanto (sale|salen|cuesta|cuestan|vale|valen)|a cuanto|descuento\w*|mayorista|por mayor|oferta|cuotas?|factura\w*)\b/i;

const EXTRA_TOPICS = { stock: 'Stock y disponibilidad', precio: 'Precio, descuentos y factura', otro: 'Otras consultas' };
const TOPIC_LABEL = Object.fromEntries([...INTENTS.map((intent) => [intent.key, intent.label]), ...Object.entries(EXTRA_TOPICS)]);

/** Tema de una pregunta: stock y precio primero (son lo que más se pregunta en ML), después los del asistente. */
export function questionTopic(question = '') {
  const text = understand(question);
  if (STOCK_ASK.test(text)) return 'stock';
  if (PRICE_ASK.test(text)) return 'precio';
  return detectIntent(question)?.key || 'otro';
}
export const topicLabel = (key) => TOPIC_LABEL[key] || key;

const inRange = (iso, { from = '', to = '' } = {}) => {
  const at = Date.parse(iso || '');
  if (!Number.isFinite(at)) return false;
  if (from && at < Date.parse(from)) return false;
  if (to && at >= Date.parse(to)) return false;
  return true;
};
const short = (text = '', max = 110) => { const clean = String(text || '').replace(/\s+/g, ' ').trim(); return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean; };
const pct = (part, total) => (total ? Math.round((part / total) * 100) : 0);

/** Preguntas por tema (más preguntadas primero), con hasta 3 ejemplos cortos y sin repetir. */
export function questionTopics(questions = [], { max = 8 } = {}) {
  const groups = new Map();
  for (const row of questions || []) {
    if (!row?.question) continue;
    const key = questionTopic(row.question);
    const group = groups.get(key) || { key, label: topicLabel(key), count: 0, examples: [] };
    group.count += 1;
    const example = short(row.question);
    if (group.examples.length < 3 && !group.examples.includes(example)) group.examples.push(example);
    groups.set(key, group);
  }
  const total = (questions || []).filter((row) => row?.question).length;
  return [...groups.values()].sort((a, b) => b.count - a.count).slice(0, max).map((group) => ({ ...group, pct: pct(group.count, total) }));
}

const median = (values = []) => {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (!sorted.length) return null;
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

/** «35 min», «4 h», «2 días». */
export function minutesText(minutes) {
  if (!Number.isFinite(minutes)) return 'sin dato';
  if (minutes < 60) return `${Math.max(1, Math.round(minutes))} min`;
  if (minutes < 48 * 60) return `${Math.round((minutes / 60) * 10) / 10} h`.replace('.', ',');
  return `${Math.round(minutes / 1440)} días`;
}

/**
 * Tiempo de respuesta por cuenta. answered = [{ seller_id, asked_at, answered_at }], pending = [{ seller_id, asked_at,
 * status }] (las que siguen sin responder). Las respuestas de ML y las de la app cuentan igual.
 */
export function responseTimes(answered = [], pending = [], { nickname = {}, now = Date.now() } = {}) {
  const bySeller = new Map();
  const get = (id) => {
    const key = String(id || '');
    if (!bySeller.has(key)) bySeller.set(key, { seller: key, name: nickname[key] || key || 'Sin cuenta', minutes: [], open: 0, oldestOpen: null });
    return bySeller.get(key);
  };
  for (const row of answered || []) {
    const asked = Date.parse(row?.asked_at || '');
    const done = Date.parse(row?.answered_at || '');
    if (!Number.isFinite(asked) || !Number.isFinite(done) || done < asked) continue;
    get(row.seller_id).minutes.push((done - asked) / 60000);
  }
  for (const row of pending || []) {
    if ((row?.status || 'pendiente') !== 'pendiente') continue;
    const entry = get(row.seller_id);
    entry.open += 1;
    const asked = Date.parse(row.asked_at || '');
    if (Number.isFinite(asked)) entry.oldestOpen = Math.max(entry.oldestOpen || 0, (now - asked) / 60000);
  }
  return [...bySeller.values()].map((entry) => ({
    seller: entry.seller,
    name: entry.name,
    answered: entry.minutes.length,
    median: median(entry.minutes),
    within1h: pct(entry.minutes.filter((m) => m <= 60).length, entry.minutes.length),
    within24h: pct(entry.minutes.filter((m) => m <= 1440).length, entry.minutes.length),
    open: entry.open,
    oldestOpen: entry.oldestOpen,
  })).sort((a, b) => (b.answered + b.open) - (a.answered + a.open));
}

/**
 * Por qué no compraron: motivos de rechazo de los contactos del equipo (team_shared_notes kind 'contacto'; el motivo
 * viene en outcome, p. ej. «Sin interés · Precio»). Devuelve { contacts, interested, reasons: [{ reason, count }] }.
 */
export function rejectionReasons(notes = []) {
  const counts = new Map();
  let contacts = 0;
  let interested = 0;
  for (const note of notes || []) {
    if (!note || (note.kind && note.kind !== 'contacto')) continue;
    contacts += 1;
    const outcome = String(note.outcome || '');
    if (/con inter[eé]s|pidi[oó] cotizaci[oó]n/i.test(outcome)) interested += 1;
    for (const reason of REJECTION_REASONS) {
      if (outcome.toLowerCase().includes(reason.toLowerCase())) counts.set(reason, (counts.get(reason) || 0) + 1);
    }
  }
  return { contacts, interested, reasons: [...counts.entries()].map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count) };
}

const lineName = (line = {}) => short(line.name || line.sku || line.key || 'Producto', 70);

/**
 * Mostrador: pedidos con faltantes (respuesta del depósito), rechazados o cancelados, y por producto cuántas veces faltó
 * y si en el pedido final hubo otro producto (alternativa). orders = mostrador_pedidos del período.
 */
export function mostradorLosses(orders = []) {
  const products = new Map();
  let withShortage = 0;
  let rejected = 0;
  let cancelled = 0;
  for (const order of orders || []) {
    if (!order) continue;
    if (order.estado === 'rechazado') rejected += 1;
    if (order.estado === 'cancelado') cancelled += 1;
    const response = order.respuesta || {};
    if (response.kind !== 'faltantes') continue;
    withShortage += 1;
    const lines = Array.isArray(order.lineas) ? order.lineas : [];
    const finalKeys = new Set((Array.isArray(order.lineas_finales) ? order.lineas_finales : []).map((line) => String(line?.key ?? '')));
    const originalKeys = new Set(lines.map((line) => String(line?.key ?? '')));
    const alternative = [...finalKeys].some((key) => key && !originalKeys.has(key));
    for (const missing of Array.isArray(response.lines) ? response.lines : []) {
      const line = lines.find((entry) => String(entry?.key ?? '') === String(missing?.key ?? '')) || {};
      const asked = Number(line.quantity) || 0;
      const available = Number(missing?.available) || 0;
      if (asked && available >= asked) continue;
      const name = lineName(line);
      const product = products.get(name) || { name, sku: line.sku || '', times: 0, units: 0, alternative: 0 };
      product.times += 1;
      product.units += Math.max(0, asked - available);
      if (alternative) product.alternative += 1;
      products.set(name, product);
    }
  }
  return { orders: (orders || []).length, withShortage, rejected, cancelled, products: [...products.values()].sort((a, b) => b.times - a.times || b.units - a.units) };
}

/** Publicaciones de ML sin stock (o pausadas) que recibieron preguntas en el período. items = { [id]: ml_items }. */
export function outOfStockAsked(questions = [], items = {}, { max = 8 } = {}) {
  const groups = new Map();
  for (const row of questions || []) {
    const item = items?.[row?.item_id];
    if (!item) continue;
    const empty = item.available_quantity === 0 || item.status === 'paused';
    if (!empty) continue;
    const group = groups.get(row.item_id) || { id: row.item_id, title: short(item.title, 80), sku: item.sku || '', status: item.status || '', questions: 0, stockQuestions: 0 };
    group.questions += 1;
    if (questionTopic(row.question) === 'stock') group.stockQuestions += 1;
    groups.set(row.item_id, group);
  }
  return [...groups.values()].sort((a, b) => b.questions - a.questions).slice(0, max);
}

/** Todo junto. data = { questions, pending, notes, orders, items, nickname, range }. */
export function buildVoiceReport({ questions = [], pending = [], notes = [], orders = [], items = {}, nickname = {}, range = {}, now = Date.now() } = {}) {
  const asked = (questions || []).filter((row) => inRange(row?.asked_at, range));
  const openAsked = (pending || []).filter((row) => inRange(row?.asked_at, range));
  const allAsked = [...asked, ...openAsked.filter((row) => !asked.some((other) => other.id === row.id))];
  return {
    range,
    totalQuestions: allAsked.length,
    topics: questionTopics(allAsked),
    times: responseTimes(asked, pending, { nickname, now }),
    rejections: rejectionReasons((notes || []).filter((note) => inRange(note?.noted_at, range))),
    mostrador: mostradorLosses((orders || []).filter((order) => inRange(order?.created_at, range))),
    noStock: outOfStockAsked(allAsked, items),
  };
}

/** Texto plano del informe (para «Copiar» y para la IA). Sin nombres de compradores. */
export function voiceText(report = {}, { periodLabel = '' } = {}) {
  const lines = [`QUÉ DICEN LOS CLIENTES${periodLabel ? ` · ${periodLabel}` : ''}`];
  lines.push('', `1. QUÉ PIDEN (preguntas de Mercado Libre: ${report.totalQuestions || 0})`);
  if (!report.topics?.length) lines.push('- Sin preguntas en el período.');
  for (const topic of report.topics || []) lines.push(`- ${topic.label}: ${topic.count} (${topic.pct} %). Ej.: ${topic.examples.map((example) => `«${example}»`).join(' / ')}`);
  const rej = report.rejections || {};
  lines.push('', `2. POR QUÉ NO COMPRARON (contactos del equipo: ${rej.contacts || 0}, con interés: ${rej.interested || 0})`);
  if (!rej.reasons?.length) lines.push('- Sin motivos de rechazo marcados en el período.');
  for (const entry of rej.reasons || []) lines.push(`- ${entry.reason}: ${entry.count}`);
  const most = report.mostrador || {};
  if (most.orders) lines.push(`- Mostrador: ${most.orders} pedidos, ${most.withShortage} con faltantes, ${most.rejected} rechazados, ${most.cancelled} cancelados.`);
  lines.push('', '3. CÓMO RESPONDEMOS (preguntas de Mercado Libre, por cuenta)');
  if (!report.times?.length) lines.push('- Sin datos.');
  for (const row of report.times || []) lines.push(`- ${row.name}: ${row.answered} respondidas, mediana ${minutesText(row.median)}, ${row.within1h} % en 1 h, ${row.within24h} % en 24 h${row.open ? `; ${row.open} sin responder (la más vieja hace ${minutesText(row.oldestOpen)})` : ''}.`);
  lines.push('', '4. LO PIDIERON Y NO HABÍA');
  if (!report.noStock?.length && !most.products?.length) lines.push('- Nada en el período.');
  for (const row of report.noStock || []) lines.push(`- ML ${row.status === 'paused' ? 'pausada' : 'sin stock'}: ${row.title}${row.sku ? ` (SKU ${row.sku})` : ''}: ${row.questions} preguntas${row.stockQuestions ? `, ${row.stockQuestions} por stock` : ''}.`);
  for (const row of most.products || []) lines.push(`- Mostrador: ${row.name}${row.sku ? ` (SKU ${row.sku})` : ''}: faltó ${row.times} ${row.times === 1 ? 'vez' : 'veces'} (${row.units} u.)${row.alternative ? `, en ${row.alternative} se ofreció otro producto` : ', sin alternativa'}.`);
  return lines.join('\n');
}
