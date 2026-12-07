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

/** Más de 30 días sin respuesta: casi seguro ya se resolvió por otro lado; conviene mirarla en Mercado Libre. */
export const isVeryOld = (iso, now = Date.now()) => Number.isFinite(Date.parse(iso || '')) && now - Date.parse(iso) > 30 * 86400000;

/** Más de 24 h sin respuesta: Mercado Libre lo mira para la reputación y la conversión baja. */
export const isLate = (iso, now = Date.now()) => Number.isFinite(Date.parse(iso || '')) && now - Date.parse(iso) > 24 * 3600000;

/** Fila de la tabla desde una pregunta de la API (/questions/search o /questions/{id}). Sin quién preguntó. */
export function pendingRow(question, sellerId, now = new Date().toISOString()) {
  if (!question?.id || !question?.text) return null;
  const answered = Boolean(question?.answer?.text);
  // 6/12 (Felipe: «trae preguntas viejas, una del 29/09»): Mercado Libre sigue devolviendo como UNANSWERED las preguntas
  // que sacó de la publicación (deleted_from_listing) o que tiene retenidas (hold): en Mercado Libre y en Administrado ya
  // no se ven ni se pueden responder, así que acá tampoco son pendientes.
  const hidden = question?.deleted_from_listing === true || question?.hold === true;
  const status = answered ? 'respondida' : String(question.status || 'UNANSWERED').toUpperCase() === 'UNANSWERED' && !hidden ? 'pendiente' : 'cerrada';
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

// ── 6/12 (Felipe): permisos de escritura de cada cuenta, firma de las respuestas y respuestas marcadas «mal» ──────────

/**
 * Qué deja hacer el token de una cuenta según los permisos que guarda Mercado Libre (crm_system_status «ml-scope:<id>»).
 * El permiso genérico «write» NO alcanza: la app tiene permisos por área (urn:ml:…:comunication, urn:ml:…:publish-sync)
 * en «/read-only» o «/read-write». true = puede, false = solo lectura, null = no se sabe (token sin ese detalle).
 */
export function scopeAbilities(scopes = []) {
  const list = (Array.isArray(scopes) ? scopes : String(scopes || '').split(/[\s,]+/)).map(String).filter(Boolean);
  const area = (name) => {
    const own = list.filter((scope) => scope.startsWith('urn:ml:') && scope.includes(`:${name}:`));
    if (!own.length) return null;
    return own.some((scope) => /\/read-write$/.test(scope));
  };
  return { answer: area('comunication'), publish: area('publish-sync') };
}

export const ML_APP_NAME = 'Poliplast CRM';
const reconnect = (nick) => `Después, en Configuración → Datos → Mercado Libre, reconectá la cuenta ${nick} (el permiso nuevo recién entra al reconectar; hay que hacerlo con cada cuenta).`;

/**
 * 6/12: aviso arriba de Preguntas cuando las cuentas tienen «Comunicación pre y post venta» solo en lectura (crm_system_status
 * «ml-scope:<id>», abilities[seller].answer === false). Devuelve null si todas pueden responder o no se sabe.
 */
export function readOnlyNotice(abilities = {}, nicknames = {}) {
  const entries = Object.entries(abilities || {}).filter(([, value]) => value && typeof value === 'object');
  const blocked = entries.filter(([, value]) => value.answer === false).map(([seller]) => nicknames[seller] || seller);
  if (!blocked.length) return null;
  const all = blocked.length === entries.length;
  return {
    all,
    accounts: blocked,
    title: all ? 'Las cuentas de Mercado Libre están en solo lectura: desde acá se ven las preguntas pero todavía no se pueden responder.' : `Solo lectura en ${blocked.join(', ')}: esas cuentas todavía no pueden responder desde acá.`,
    steps: [
      `Entrá a developers.mercadolibre.com.ar con la cuenta dueña de la app → Mis aplicaciones → «${ML_APP_NAME}» → Editar.`,
      'En Permisos, poné «Comunicación pre y post venta» en lectura y escritura (y, si querés corregir publicaciones, «Publicación y sincronización» también). Guardá.',
      'En la app: Configuración → Datos → Mercado Libre → reconectá cada cuenta (el permiso nuevo recién entra al reconectar).',
      'Mientras tanto, Brenda responde desde Mercado Libre o Administrado y acá la pregunta desaparece sola.',
    ],
  };
}

/** Mensaje cuando Mercado Libre no deja responder: qué cuenta, por qué y el paso concreto. */
export function answerPermissionMessage(nickname = '', abilities = {}) {
  const nick = String(nickname || 'esta cuenta');
  if (abilities?.answer === false) {
    return `Mercado Libre no dejó responder con la cuenta ${nick}: la app «${ML_APP_NAME}» tiene «Comunicación pre y post venta» solo en lectura. Paso 1: developers.mercadolibre.com.ar → Mis aplicaciones → «${ML_APP_NAME}» → Permisos → «Comunicación pre y post venta» en lectura y escritura → Guardar. ${reconnect(nick)}`;
  }
  return `Mercado Libre no dejó responder con la cuenta ${nick} (sin permiso o con el acceso vencido). Revisá en developers.mercadolibre.com.ar → «${ML_APP_NAME}» → Permisos que «Comunicación pre y post venta» esté en lectura y escritura. ${reconnect(nick)}`;
}

/**
 * Nombre comercial para firmar las respuestas, por apodo de la cuenta de Mercado Libre. Se cambia acá.
 * POLIPLAST y FOAMFACTORY: como ya firma Brenda en Mercado Libre. El resto: a confirmar con Felipe.
 */
export const ML_SIGNATURE_NAMES = {
  'POLIPLAST SRL': 'Grupo Poliplast',
  POLIPLAST: 'Grupo Poliplast',
  FOAMFACTORY: 'Foam Factory',
  COMARG: 'Comarg',
  FOAMHOME: 'Foam Home',
  HOMEARG1: 'Home Arg',
  PURMAC: 'Purmac',
};

/** Nombre para la firma: el del mapa o, si la cuenta es nueva, el apodo con mayúscula inicial. */
export function signatureName(nickname = '') {
  const nick = String(nickname || '').trim();
  if (!nick) return 'Grupo Poliplast';
  if (ML_SIGNATURE_NAMES[nick.toUpperCase()]) return ML_SIGNATURE_NAMES[nick.toUpperCase()];
  return nick.toLowerCase().replace(/(^|\s)\S/g, (letter) => letter.toUpperCase());
}

// Firmas viejas al final: «Saludos Brenda de Grupo Poliplast», «Saludos, GRUPO POLIPLAST.-», «… de Grupo Poliplast».
const OLD_CLOSING = /(?:^|\s+)saludos\b[^.!?\n]{0,70}[.!-]*\s*$/i;
const OLD_BRAND_TAIL = /\s+(?:de|desde)\s+(?:grupo poliplast|poliplast|foam factory|comarg|foam home|home arg|purmac)[\s.!-]*$/i;
// «Hola ESGA3225222»: el apodo de OTRO comprador (las respuestas repetidas lo traen de la pregunta original).
const BUYER_GREETING = /^(\s*[Hh]ola)\s+[A-Z0-9_.-]{4,}(?![a-záéíóúñ])[\s,!.]*/;

/**
 * Deja la respuesta lista para mandar: saca el apodo de otro comprador del saludo, saca la firma vieja y termina con
 * «Saludos, <empresa>» de la cuenta dueña de la publicación. No duplica si ya termina así.
 */
export function withSignature(text = '', nickname = '') {
  const name = signatureName(nickname);
  let body = String(text || '').trim();
  if (!body) return '';
  body = body.replace(BUYER_GREETING, (_match, hola) => `${hola.trim()}! `).trim();
  for (let round = 0; round < 2; round += 1) body = body.replace(OLD_CLOSING, '').replace(OLD_BRAND_TAIL, '').trim();
  if (!body) return `Saludos, ${name}`;
  const end = /[.!?…)]$/.test(body) ? '' : '.';
  return `${body}${end} Saludos, ${name}`;
}

/** Número del circulito del menú (Mercado Libre): preguntas pendientes. 0 = no se muestra. Más de 99 = «99+». */
export function questionBadgeCount(rows = []) {
  return (Array.isArray(rows) ? rows : []).filter((row) => row && row.id && (row.status || 'pendiente') === 'pendiente').length;
}
export const badgeText = (count = 0) => (count > 99 ? '99+' : String(count));

// Respuestas marcadas «Esta respuesta está mal: no usarla» (crm_system_status «ml-answers-blocked», las escribe el servidor).
export const BLOCKED_ANSWERS_KEY = 'ml-answers-blocked';
