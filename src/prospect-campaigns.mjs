// Campañas de prospección (10/12, Felipe: «prospección masiva tipo Acelera con PACS»).
// Una campaña es un SEGMENTO: familia + rubros + zonas. La app busca zona por zona en el mapa,
// etiqueta cada prospecto con la campaña (prospect.campaignId), le arma un mensaje propio del segmento
// (A/B, editable) y mide qué pasó. Nada se envía solo: WhatsApp se abre con el texto, los mails
// quedan como borrador en la Bandeja de salida. Puro y testeado (test/prospect-campaigns.test.mjs).
import { buildOutreachDraft } from './prospect-outreach.mjs';
import { familyConfig, outreachVariant } from './prospect-model.mjs';
import { normalizePhoneAR } from './prospect-contact.mjs';
import { blockedBy } from './do-not-contact.mjs';
import { TOUCHES, answeredAtTouch, authorityDefaults, fillAuthority, nextTouch, touchTemplates } from './prospect-pacs.mjs';

export const MAX_ZONES = 30;
// Seguimiento (12/12, método PACS): 5 toques en 3 semanas (días 0, 3, 7, 12 y 18) y cierre 4 días después del último.
// Ver TOUCHES en src/prospect-pacs.mjs.
export const FOLLOW_UP_DAYS = TOUCHES[1].day;
export const MEETING_OUTCOMES = ['Reunión agendada', 'Pidió cotización'];
export const FOLLOW_UP_OUTCOME = 'Seguimiento';
export const PLACEHOLDERS = ['{empresa}', '{ciudad}', '{rubro}', '{nombre}', '{problema}'];

const plain = (text = '') => String(text).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
const dayOf = (iso = '') => String(iso || '').slice(0, 10);
const daysBetween = (from, to) => Math.round((Date.parse(`${dayOf(to)}T12:00:00Z`) - Date.parse(`${dayOf(from)}T12:00:00Z`)) / 86400000);

// Zonas: las N ciudades más pobladas de una provincia (o del país si no se elige) con un piso de habitantes.
export function pickZones(cities = [], { prov = '', top = 10, minPop = 0 } = {}) {
  const limit = Math.max(1, Math.min(MAX_ZONES, Number(top) || 10));
  return (cities || [])
    .filter((city) => city && Number.isFinite(city.lat) && Number.isFinite(city.lon) && (!prov || city.prov === prov) && (Number(city.pob) || 0) >= (Number(minPop) || 0))
    .sort((a, b) => (b.pob || 0) - (a.pob || 0))
    .slice(0, limit)
    .map(({ id, nombre, prov: p, pob, lat, lon }) => ({ id, nombre, prov: p, pob, lat, lon }));
}

// Mensajes de fábrica del segmento: los mismos textos del resto de Prospección, con huecos para completar.
export function defaultMessages(family = '') {
  const fake = { id: 'campaña', company: '{empresa}', city: '{ciudad}', rubro: '{rubro}', family };
  const one = (variant) => {
    const draft = buildOutreachDraft(fake, { sender: '{nombre}', variant });
    return { whatsapp: draft.whatsapp, subject: draft.email.subject, body: draft.email.body, followUp: draft.followUp };
  };
  return { A: one('A'), B: one('B') };
}

export function blankCampaign(fields = {}, { id, now = new Date().toISOString() } = {}) {
  const family = fields.family || '';
  return {
    id,
    name: '',
    family,
    rubros: familyConfig(family)?.rubros || [],
    zones: [],
    source: 'OpenStreetMap',
    messages: defaultMessages(family),
    authority: authorityDefaults(family), // A de PACS: problema, caso, ficha, prueba, a quién hablarle
    touches: {}, // textos propios de los toques 2 a 5 (vacío = los de fábrica)
    searched: {}, // zoneId -> { at, found, error }
    archived: false,
    createdAt: now,
    updatedAt: now,
    ...fields,
  };
}

// Completa los huecos. Si falta un dato, saca la frase corta que lo rodea en vez de dejar «en .».
export function fillTemplate(text = '', prospect = {}, sender = '') {
  const company = String(prospect.company || '').trim();
  const city = String(prospect.city || '').trim();
  const rubro = String(prospect.rubro || '').trim();
  const who = String(sender || '').trim() || '[tu nombre]';
  let out = String(text || '');
  if (!city) out = out.replace(/\s+(en|de|desde)\s+\{ciudad\}/gi, '');
  if (!rubro) out = out.replace(/\s*trabajan en \{rubro\}/gi, ' trabajan en su rubro');
  out = out
    .replace(/\{empresa\}/gi, company || 'su empresa')
    .replace(/\{ciudad\}/gi, city)
    .replace(/\{rubro\}/gi, rubro || 'su rubro')
    .replace(/\{nombre\}/gi, who);
  return out.replace(/[ \t]{2,}/g, ' ').replace(/ ([.,;:?!])/g, '$1');
}

// Celular argentino (o número con 15) → link de WhatsApp con el texto. Fijos: sin WhatsApp (se llama).
export function whatsappFor(phone = '', text = '') {
  const parsed = normalizePhoneAR(phone);
  if (!parsed.valid || !parsed.whatsapp) return '';
  return text ? `${parsed.whatsapp}?text=${encodeURIComponent(String(text).slice(0, 1500))}` : parsed.whatsapp;
}
const hasPhone = (item = {}) => normalizePhoneAR(item.phone).valid;

export function campaignVariant(prospect = {}) { return outreachVariant(prospect); }

// El mensaje que le toca a un prospecto de la campaña (su versión A o B) y los textos de los toques 2 a 5.
export function campaignMessage(campaign = {}, prospect = {}, sender = '', clients = []) {
  const variant = campaignVariant(prospect);
  const base = defaultMessages(campaign.family || prospect.family);
  const tpl = { ...base[variant], ...(campaign.messages?.[variant] || {}) };
  const fill = (text) => fillTemplate(fillAuthority(text, campaign, clients), prospect, sender);
  const touches = touchTemplates(campaign, clients);
  return {
    variant,
    whatsapp: fill(tpl.whatsapp),
    subject: fill(tpl.subject).slice(0, 120),
    body: fill(tpl.body),
    followUp: fill(tpl.followUp),
    touches: Object.fromEntries(Object.entries(touches).map(([key, text]) => [key, fill(text)])),
  };
}

// El texto de un toque concreto (1 = el mensaje A/B de la campaña).
export function touchMessage(message = {}, touch = null) {
  if (!touch || touch.n === 1) return message.whatsapp || '';
  return message.touches?.[touch.key] || message.followUp || '';
}

const contacts = (prospect = {}) => (prospect.history || []).filter((entry) => entry.state === 'Contactado');
const firstContactAt = (prospect = {}) => contacts(prospect)[0]?.at || (prospect.state !== 'No contactado' ? prospect.markedAt || '' : '');

export function isMeeting(prospect = {}) {
  return MEETING_OUTCOMES.includes(prospect.outcome) || (prospect.history || []).some((entry) => MEETING_OUTCOMES.includes(entry.outcome));
}

// Respondió = dijo algo (con o sin interés). «No respondió» no cuenta como respuesta.
export function hasAnswered(prospect = {}) {
  if (prospect.state === 'Con interés') return true;
  if (prospect.state === 'Sin interés') return prospect.outcome !== 'No respondió';
  return isMeeting(prospect);
}

export function wasContacted(prospect = {}) {
  return prospect.state !== 'No contactado' || contacts(prospect).length > 0;
}

export function campaignProspects(campaign = {}, prospects = []) {
  return (prospects || []).filter((item) => item && item.campaignId === campaign.id);
}

// Qué hacer hoy con la campaña: primer contacto, el toque que le toca a cada uno (2 a 5) y cerrar.
// «insist» = los que tienen un toque pendiente (cada uno con su `touch`).
export function dueToday(campaign = {}, prospects = [], { today, blocked = [], limit = 15 } = {}) {
  const list = campaignProspects(campaign, prospects).filter((item) => !item.competitor && !blockedBy(item, blocked));
  const reachable = (item) => hasPhone(item) || String(item.email || '').includes('@');
  const score = (item) => (whatsappFor(item.phone) ? 4 : 0) + (String(item.email || '').includes('@') ? 2 : 0) + (item.website ? 1 : 0) + (Number(item.reviews) > 10 ? 1 : 0);
  const first = list.filter((item) => item.state === 'No contactado' && reachable(item) && !contacts(item).length)
    .sort((a, b) => score(b) - score(a) || String(a.company).localeCompare(String(b.company), 'es'));
  const waiting = list.filter((item) => item.state === 'Contactado' && !hasAnswered(item));
  const insist = [];
  const close = [];
  for (const item of waiting) {
    const next = nextTouch(item, today);
    if (next?.kind === 'close') close.push(item);
    else if (next?.touch) insist.push({ ...item, touch: next.touch });
  }
  insist.sort((a, b) => b.touch.n - a.touch.n || daysBetween(firstContactAt(b), today) - daysBetween(firstContactAt(a), today));
  return { first: first.slice(0, limit), insist: insist.slice(0, limit), close: close.slice(0, limit), totals: { first: first.length, insist: insist.length, close: close.length } };
}

const rate = (part, whole) => (whole ? Math.round((part / whole) * 1000) / 10 : 0);

// Embudo y medición de una campaña: total, A contra B, por ciudad y motivos de rechazo.
export function campaignFunnel(campaign = {}, prospects = []) {
  const list = campaignProspects(campaign, prospects).filter((item) => !item.competitor);
  const count = (rows) => {
    const contacted = rows.filter(wasContacted);
    const answered = rows.filter(hasAnswered);
    const interested = rows.filter((item) => item.state === 'Con interés' || isMeeting(item));
    const meetings = rows.filter(isMeeting);
    const byTouch = TOUCHES.map((touch) => answered.filter((item) => answeredAtTouch(item, true) === touch.n).length);
    return {
      byTouch,
      found: rows.length,
      withPhone: rows.filter(hasPhone).length,
      withWhatsapp: rows.filter((item) => whatsappFor(item.phone)).length,
      withMail: rows.filter((item) => String(item.email || '').includes('@')).length,
      contacted: contacted.length,
      answered: answered.length,
      interested: interested.length,
      meetings: meetings.length,
      answerRate: rate(answered.length, contacted.length),
      interestRate: rate(interested.length, contacted.length),
      meetingRate: rate(meetings.length, contacted.length),
    };
  };
  const total = count(list);
  const variants = { A: count(list.filter((item) => campaignVariant(item) === 'A')), B: count(list.filter((item) => campaignVariant(item) === 'B')) };
  const byCityMap = new Map();
  for (const item of list) {
    const key = String(item.city || 'Sin ciudad').trim() || 'Sin ciudad';
    byCityMap.set(key, [...(byCityMap.get(key) || []), item]);
  }
  const byCity = [...byCityMap.entries()].map(([city, rows]) => ({ city, ...count(rows) })).sort((a, b) => b.found - a.found);
  const reasons = {};
  for (const item of list) if (item.state === 'Sin interés' && item.outcome) reasons[item.outcome] = (reasons[item.outcome] || 0) + 1;
  const winner = variants.A.contacted >= 10 && variants.B.contacted >= 10 && variants.A.answerRate !== variants.B.answerRate
    ? (variants.A.answerRate > variants.B.answerRate ? 'A' : 'B') : '';
  return { total, variants, byCity, reasons: Object.entries(reasons).sort((a, b) => b[1] - a[1]), winner };
}

export function zonesLeft(campaign = {}) {
  return (campaign.zones || []).filter((zone) => !campaign.searched?.[zone.id]?.at || campaign.searched[zone.id].error);
}

// Lo que ya se buscó por zona: cuántos dio, para la tarjeta de la campaña.
export function markZoneSearched(campaign = {}, zoneId, result = {}, now = new Date().toISOString()) {
  return { ...campaign, searched: { ...(campaign.searched || {}), [zoneId]: { at: now, found: Number(result.found) || 0, error: result.error || '' } }, updatedAt: now };
}

export function campaignMatches(item = {}, text = '') {
  const q = plain(text);
  if (!q) return true;
  return plain([item.company, item.city, item.rubro, item.phone, item.email].join(' ')).includes(q);
}
