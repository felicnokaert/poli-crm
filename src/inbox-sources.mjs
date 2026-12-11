// Por revisar con todas las cuentas juntas (11/12, pedido de Felipe): cada conversación dice de qué EMPRESA es (color de la
// línea en whatsapp_channels) y de qué PLATAFORMA viene (WhatsApp, Instagram o Facebook; mensaje o comentario).
// Lógica pura: la usan WhatsAppInbox, InboxComponents y el panel «Cuentas conectadas» (ChannelsAdmin).

export const PLATFORMS = {
  whatsapp: { label: 'WhatsApp', short: 'WA' },
  instagram: { label: 'Instagram', short: 'IG' },
  facebook: { label: 'Facebook', short: 'FB' },
};

const SOCIAL_TYPES = {
  instagram_dm: ['instagram', 'message'],
  instagram_comment: ['instagram', 'comment'],
  messenger: ['facebook', 'message'],
  facebook_comment: ['facebook', 'comment'],
};

// Plataforma y tipo de UN evento: manda message_type (lo pone lib/social-webhook.mjs) y, si falta, el prefijo ig:/fb: del contacto.
export function sourceOf(event = {}) {
  const type = String(event.message_type || '').toLowerCase();
  if (SOCIAL_TYPES[type]) {
    const [platform, kind] = SOCIAL_TYPES[type];
    return { platform, kind };
  }
  const id = String(event.customer_wa_id || '');
  const eventId = String(event.event_id || '');
  const kind = /:comment:/.test(eventId) ? 'comment' : 'message';
  if (id.startsWith('ig:')) return { platform: 'instagram', kind };
  if (id.startsWith('fb:')) return { platform: 'facebook', kind };
  return { platform: 'whatsapp', kind: 'message' };
}

export const isComment = (event) => sourceOf(event).kind === 'comment';
export const isWhatsAppEvent = (event) => sourceOf(event).platform === 'whatsapp';

// «WhatsApp», «Instagram · mensaje», «Instagram · comentario», «Facebook · mensaje», «Facebook · comentario».
export function sourceLabel(event = {}) {
  const { platform, kind } = sourceOf(event);
  if (platform === 'whatsapp') return 'WhatsApp';
  return `${PLATFORMS[platform].label} · ${kind === 'comment' ? 'comentario' : 'mensaje'}`;
}

// Nombre para mostrar: Instagram y Messenger muchas veces no mandan nombre, solo un id largo («ig:1784…»).
export function contactName(event = {}) {
  if (event.customer_name) return event.customer_name;
  const id = String(event.customer_wa_id || '');
  const { platform } = sourceOf(event);
  if (platform !== 'whatsapp' && /^(ig|fb):/.test(id)) return `Usuario de ${PLATFORMS[platform].label} (…${id.slice(-4)})`;
  return id || 'Contacto sin identificar';
}

// Texto del botón de copiar: «Copiar para WhatsApp» solo cuando el mensaje es de WhatsApp.
export const copyReplyLabel = (event) => (isWhatsAppEvent(event) ? 'Copiar para WhatsApp' : 'Copiar respuesta');

// A qué publicación se comentó. Facebook manda post_id («página_post») y a veces post.permalink_url; Instagram manda
// media.id (sin link: para el link hay que pedirlo a la API) y a veces permalink.
export function postOf(event = {}) {
  if (!isComment(event)) return null;
  const raw = event.raw_payload || {};
  const { platform } = sourceOf(event);
  const safe = (url) => (/^https:\/\/([a-z0-9-]+\.)*(facebook|instagram)\.com\//i.test(String(url || '')) ? String(url) : '');
  if (platform === 'facebook') {
    const id = String(raw.post_id || raw.post?.id || '');
    const url = safe(raw.post?.permalink_url || raw.permalink_url) || (/^\d+_\d+$/.test(id) ? `https://www.facebook.com/${id}` : '');
    return id || url ? { id, url } : null;
  }
  const id = String(raw.media?.id || raw.media_id || '');
  const url = safe(raw.media?.permalink || raw.permalink);
  return id || url ? { id, url } : null;
}

// Paleta para las líneas sin color cargado: siempre el mismo color para la misma empresa.
export const FALLBACK_COLORS = ['#0d7764', '#c2410c', '#5a3ea6', '#b91c1c', '#0369a1', '#a16207', '#be185d', '#15803d', '#475569', '#7c3aed'];
export function stableColor(text = '') {
  let hash = 0;
  for (const char of String(text).toLowerCase()) hash = (hash * 31 + char.codePointAt(0)) >>> 0;
  return FALLBACK_COLORS[hash % FALLBACK_COLORS.length];
}

// Empresa de cada línea histórica (las demás la toman de la columna company o del nombre sin la plataforma).
const BASE_COMPANY = { general: 'Grupo Poliplast', penosil: 'Penosil', juan: 'Grupo Poliplast · Juan' };
const PLATFORM_WORDS = /\b(whats\s*app|wa|instagram|ig|facebook|fb|messenger|meta)\b/gi;

export function companyOf(key, channel = {}) {
  if (channel.company) return String(channel.company).trim();
  if (BASE_COMPANY[key]) return BASE_COMPANY[key];
  const name = String(channel.name || channel.label || key || '').replace(PLATFORM_WORDS, ' ').replace(/[·\-|]+/g, ' ').replace(/\s+/g, ' ').trim();
  return name || String(key || 'Sin empresa');
}

export function colorOf(key, channel = {}) {
  return /^#[0-9a-f]{6}$/i.test(String(channel.color || '')) ? channel.color : stableColor(companyOf(key, channel));
}

// Plataforma de una cuenta conectada (fila de whatsapp_channels). Si la base todavía no tiene la columna platform, se deduce:
// el nombre manda («Instagram Resinplast»); si no, las cuentas profesionales de Instagram tienen ids que empiezan con 1784.
export function accountPlatform(row = {}) {
  const explicit = String(row.platform || '').toLowerCase();
  if (PLATFORMS[explicit]) return explicit;
  const label = String(row.label || row.name || '').toLowerCase();
  if (/instagram|\big\b/.test(label)) return 'instagram';
  if (/facebook|messenger|\bfb\b/.test(label)) return 'facebook';
  if (/whats\s*app/.test(label)) return 'whatsapp';
  if (/^1784\d{11,}$/.test(String(row.phone_number_id || ''))) return 'instagram';
  return 'whatsapp';
}

export const ACCOUNT_ID_LABEL = {
  whatsapp: 'ID del número en Meta',
  instagram: 'ID de la cuenta de Instagram',
  facebook: 'ID de la página de Facebook',
};

// Lo que muestran las pestañas: empresa → líneas de esa empresa.
export function companiesFor(channelKeys = [], channels = {}) {
  const map = new Map();
  for (const key of channelKeys) {
    const channel = channels[key];
    if (!channel) continue;
    const company = companyOf(key, channel);
    if (!map.has(company)) map.set(company, { company, color: colorOf(key, channel), keys: [] });
    map.get(company).keys.push(key);
  }
  return [...map.values()];
}

// Filtros combinables de Por revisar: empresa (lista de líneas), plataforma y tipo.
export function matchesSource(thread = {}, { keys = null, platform = 'all', kind = 'all' } = {}) {
  if (keys && !(thread.channels || [thread.channel]).some((key) => keys.includes(key))) return false;
  const source = sourceOf(thread);
  if (platform !== 'all' && source.platform !== platform) return false;
  if (kind !== 'all' && source.kind !== kind) return false;
  return true;
}

// Conteos para cada opción de un filtro, con los OTROS filtros aplicados (así los números siempre suman lo que se va a ver).
export function sourceCounts(threads = [], filters = {}, companies = []) {
  const count = (override) => threads.filter((item) => matchesSource(item, { ...filters, ...override })).length;
  return {
    company: Object.fromEntries([['all', count({ keys: null })], ...companies.map((entry) => [entry.company, count({ keys: entry.keys })])]),
    platform: Object.fromEntries(['all', 'whatsapp', 'instagram', 'facebook'].map((value) => [value, count({ platform: value })])),
    kind: Object.fromEntries(['all', 'message', 'comment'].map((value) => [value, count({ kind: value })])),
  };
}
