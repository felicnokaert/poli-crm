// Preguntas de Mercado Libre sin responder (04/12, hoja de ruta «ml-preguntas-reclamos»: «responder preguntas desde la
// app, sin ir a Administrado; todas juntas, aviso en la campanita que se borra solo al responder; las atiende Brenda»).
// Reglas compartidas por la pantalla (src/MlQuestions.jsx), la campanita y el servidor (lib/ml-questions.mjs).
// Sin imports a propósito: lo usan el navegador y el servidor.

export const PENDING_TABLE = 'ml_questions_pending';
// Permiso de «Qué ve» (Canales online → Mercado Libre → Preguntas). De fábrica: administradores y perfil Comercial.
export const QUESTIONS_PERMISSION = 'mercadolibre.preguntas';
export const MAX_ANSWER = 2000;

// Mercado Libre bloquea (o castiga) las respuestas con datos de contacto o links afuera: se avisa ANTES de mandar.
const MAIL = /[\w.+-]+@[\w-]+(\.[\w-]+)+/;
const LINK = /\b(https?:\/\/|www\.)\S+/i;
const DOMAIN = /\b[a-z0-9-]+(\.[a-z0-9-]+)*\.(com|net|org|info|ar|io|shop|store|tienda)(\.ar)?\b/gi;
const CHANNELS = /\b(whats\s?app|wpp|wsp|whatsap|instagram|facebook|telegram|tel[eé]fono|celular|ll[aá]mame|escribime al)\b/i;
// Teléfono: 8 o más dígitos seguidos (con espacios, guiones, puntos o paréntesis), salvo los importes con punto de miles.
const PHONE = /\+?\d[\d\s().-]{6,}\d/g;
const PRICE_LIKE = /^\$?\s?\d{1,3}(\.\d{3})+(,\d+)?$/;
const OWN_DOMAINS = /(^|\.)mercadoli(b|v)re\.com(\.ar)?$|(^|\.)mlstatic\.com$/i;

/** Problemas de una respuesta antes de mandarla a Mercado Libre. [] = se puede mandar. */
export function answerProblems(text = '') {
  const value = String(text || '');
  const trimmed = value.trim();
  const out = [];
  if (!trimmed) return ['Escribí la respuesta.'];
  if (trimmed.length > MAX_ANSWER) out.push(`Es muy larga: ${trimmed.length} caracteres (Mercado Libre admite hasta ${MAX_ANSWER}).`);
  if (MAIL.test(value)) out.push('Tiene un mail: Mercado Libre no deja pasar datos de contacto.');
  const phones = (value.match(PHONE) || []).filter((match) => match.replace(/\D/g, '').length >= 8 && !PRICE_LIKE.test(match.trim()));
  if (phones.length) out.push('Tiene un número que parece un teléfono: Mercado Libre no deja pasar datos de contacto.');
  if (LINK.test(value) && !value.match(/\b(https?:\/\/|www\.)\S+/gi).every((link) => OWN_DOMAINS.test(hostOf(link)))) out.push('Tiene un link a otra página: Mercado Libre solo acepta links de Mercado Libre.');
  else if (!LINK.test(value) && (value.replace(new RegExp(MAIL.source, 'g'), ' ').match(DOMAIN) || []).some((domain) => !OWN_DOMAINS.test(domain))) out.push('Tiene una dirección de página web: Mercado Libre solo acepta links de Mercado Libre.');
  if (CHANNELS.test(value)) out.push('Nombra otro canal (WhatsApp, redes, teléfono): Mercado Libre lo puede bloquear o penalizar.');
  return out;
}

function hostOf(link = '') {
  try { return new URL(/^https?:/i.test(link) ? link : `https://${link}`).hostname; } catch { return ''; }
}

/** «hace 5 min», «hace 3 h», «hace 2 días». */
export function ago(iso, now = Date.now()) {
  const at = Date.parse(iso || '');
  if (!Number.isFinite(at)) return '';
  const minutes = Math.max(0, Math.round((now - at) / 60000));
  if (minutes < 1) return 'recién';
  if (minutes < 60) return `hace ${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `hace ${hours} h`;
  const days = Math.round(hours / 24);
  return `hace ${days} ${days === 1 ? 'día' : 'días'}`;
}

/** Más de 24 h sin respuesta: Mercado Libre lo mira para la reputación y la conversión baja. */
export const isLate = (iso, now = Date.now()) => Number.isFinite(Date.parse(iso || '')) && now - Date.parse(iso) > 24 * 3600000;

/** Fila de la tabla desde una pregunta de la API (/questions/search o /questions/{id}). Sin quién preguntó. */
export function pendingRow(question, sellerId, now = new Date().toISOString()) {
  if (!question?.id || !question?.text) return null;
  const answered = Boolean(question?.answer?.text);
  const status = answered ? 'respondida' : String(question.status || 'UNANSWERED').toUpperCase() === 'UNANSWERED' ? 'pendiente' : 'cerrada';
  return {
    id: String(question.id),
    seller_id: String(sellerId),
    item_id: String(question.item_id || ''),
    question: String(question.text).slice(0, 4000),
    asked_at: question.date_created || null,
    status,
    synced_at: now,
  };
}

/** Lista para la pantalla: filtro por cuenta y texto, más viejas primero (o más nuevas). */
export function filterQuestions(rows = [], { seller = '', text = '', order = 'viejas', items = {} } = {}) {
  const words = String(text || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').split(/\s+/).filter(Boolean);
  const plain = (value) => String(value || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  return rows
    .filter((row) => !seller || String(row.seller_id) === String(seller))
    .filter((row) => !words.length || words.every((word) => plain(`${row.question} ${items[row.item_id]?.title || ''} ${row.item_id}`).includes(word)))
    .sort((a, b) => (order === 'nuevas' ? -1 : 1) * (Date.parse(a.asked_at || 0) - Date.parse(b.asked_at || 0)));
}

/** Avisos de la campanita: uno por pregunta pendiente. Al responderla deja de estar pendiente y el aviso se va solo. */
export function questionNews(rows = [], { nickname = {}, now = Date.now() } = {}) {
  return rows.filter((row) => row && row.id && (row.status || 'pendiente') === 'pendiente').map((row) => ({
    id: `ml-pregunta:${row.id}`,
    kind: 'action',
    group: 'Mercado Libre',
    view: 'mercadolibre',
    mlTab: 'responder',
    title: `Pregunta nueva en ML: «${String(row.question || '').replace(/\s+/g, ' ').slice(0, 70)}${String(row.question || '').length > 70 ? '…' : ''}»`,
    detail: [nickname[row.seller_id] || '', ago(row.asked_at, now)].filter(Boolean).join(' · '),
    at: String(row.asked_at || '').slice(0, 10),
    weight: isLate(row.asked_at, now) ? 2 : 1,
  }));
}

const money = (value, currency) => (typeof value === 'number' ? `${currency === 'USD' ? 'US$' : '$'} ${value.toLocaleString('es-AR', { maximumFractionDigits: 2 })}` : '');

/** Contexto de la publicación para «Sugerir respuesta» (lo único de precio y stock que la IA puede usar). */
export function listingContext(item = {}, past = []) {
  const lines = ['PUBLICACIÓN (único dato válido de precio y stock):'];
  if (item.title) lines.push(`- Título: ${item.title}`);
  if (typeof item.price === 'number') lines.push(`- Precio publicado: ${money(item.price, item.currency)}`);
  if (typeof item.available_quantity === 'number') lines.push(`- Stock disponible en la publicación: ${item.available_quantity}`);
  if (item.status && item.status !== 'active') lines.push(`- Estado: ${item.status === 'paused' ? 'pausada' : item.status}`);
  if (item.sku) lines.push(`- SKU: ${item.sku}`);
  if (item.description) lines.push(`- Descripción: ${String(item.description).replace(/https?:\/\/\S+/g, '').replace(/\s+/g, ' ').slice(0, 1500)}`);
  const answered = (past || []).filter((row) => row?.question && row?.answer).slice(0, 8);
  if (answered.length) {
    lines.push('', 'LO QUE YA RESPONDIMOS EN ESTA PUBLICACIÓN:');
    for (const row of answered) lines.push(`- P: ${String(row.question).slice(0, 200)}\n  R: ${String(row.answer).slice(0, 300)}`);
  }
  return lines.join('\n');
}

/** Link a la publicación: el permalink guardado o, si falta (publicación que todavía no se copió), el armado con su MLA. */
export function listingUrl(item, itemId = '') {
  if (item?.permalink && /^https:\/\/[\w.-]*mercadoli(b|v)re\.com(\.ar)?\//i.test(item.permalink)) return item.permalink;
  const match = String(itemId || item?.id || '').match(/^MLA(\d+)$/);
  return match ? `https://articulo.mercadolibre.com.ar/MLA-${match[1]}` : '';
}
