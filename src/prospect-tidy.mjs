// «Limpiar y actualizar todo» (11/12, Felipe: «limpiame los 676 prospectos y actualizámelos con todo lo que tenemos»). Puro y testeado.
// Arma una VISTA PREVIA (tidyPlan) y recién al confirmar la aplica (applyTidy) sobre data.prospects de quien lo usa:
// 1) junta duplicados (mismo teléfono —últimos 8—, mismo nombre en la misma ciudad o mismo osmId): queda el más completo
//    y se le suman historial, notas y datos vacíos de los otros; los otros se borran con su marca (no vuelven al sincronizar);
// 2) vincula los que ya son clientes (Empresas de la app por CUIT/teléfono/sitio/nombre+ciudad) y marca los que ya le compraron
//    según Contabilium (billingCustomer);
// 3) los de la lista No contactar que seguían «No contactado» pasan a «Sin interés» con ese motivo;
// 4) revisa cada teléfono y anota phoneType (celular / fijo / invalido); el número no se reescribe (ya viene legible, «+54 11 3794-3741»);
// 5) anota la sugerencia de Limpieza (cleanupFit + cleanupReason) SIN descartar: lo «para bajar» se confirma aparte;
// 6) completa familia y encaje vacíos cuando se pueden deducir.
// Nada se aplica sin el botón y todo tiene Deshacer (Prospeccion.jsx guarda la foto anterior).
import { nameKey, phoneKey } from './prospect-dedupe.mjs';
import { normalizePhoneAR } from './prospect-contact.mjs';
import { classifyProspect } from './prospect-cleanup.mjs';
import { blockedBy } from './do-not-contact.mjs';
import { isBillingCustomer } from './prospect-customers.mjs';
import { PROSPECT_FAMILIES, prospectFamilyKey, setProspectState } from './prospect-model.mjs';
import { recordDeletions } from './workspace.mjs';

export const BLOCKED_OUTCOME = 'Está en No contactar';
const STATE_RANK = { 'Con interés': 3, Contactado: 2, 'Sin interés': 1, 'No contactado': 0 };
// Campos que se completan en el que queda con lo que tenían los duplicados (solo si está vacío).
const FILL_FIELDS = ['family', 'rubro', 'address', 'city', 'province', 'phone', 'website', 'email', 'instagram', 'facebook', 'contact', 'machine', 'currentSupplier', 'osmId', 'lat', 'lon', 'rating', 'reviews', 'sheetScore', 'fitLevel', 'zone', 'linkedClientId', 'campaignId'];
const FIT_TO_LEVEL = { alta: 'Alto', revisar: 'Medio', bajar: 'Bajo' };

const plain = (value = '') => String(value ?? '').toLocaleLowerCase('es-AR').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const empty = (value) => value == null || value === '' || (Array.isArray(value) && !value.length);
const filled = (prospect) => FILL_FIELDS.filter((field) => !empty(prospect[field])).length;

function sameCity(a, b) {
  const left = plain(a); const right = plain(b);
  return !left || !right || left === right;
}

// Cuál queda de un grupo de duplicados: el vinculado a una empresa, después el más avanzado, después el más completo, el más viejo.
export function pickKeeper(group = []) {
  return [...group].sort((a, b) => (Number(Boolean(b.linkedClientId)) - Number(Boolean(a.linkedClientId)))
    || ((STATE_RANK[b.state] || 0) - (STATE_RANK[a.state] || 0))
    || (filled(b) - filled(a))
    || ((b.history?.length || 0) - (a.history?.length || 0))
    || String(a.createdAt || '').localeCompare(String(b.createdAt || '')))[0];
}

// Grupos de duplicados (unión de las tres señales). Devuelve [{ keep, drop: [prospectos], reasons }].
export function duplicateGroups(prospects = []) {
  const list = (Array.isArray(prospects) ? prospects : []).filter((item) => item && item.id);
  const parent = new Map(list.map((item) => [item.id, item.id]));
  const reasons = new Map();
  const find = (id) => { let root = id; while (parent.get(root) !== root) root = parent.get(root); parent.set(id, root); return root; };
  const join = (a, b, why) => {
    const ra = find(a); const rb = find(b);
    if (ra !== rb) parent.set(rb, ra);
    reasons.set(a, (reasons.get(a) || new Set()).add(why));
    reasons.set(b, (reasons.get(b) || new Set()).add(why));
  };
  const byPhone = new Map(); const byOsm = new Map(); const byName = new Map();
  for (const item of list) {
    const phone = phoneKey(item.phone);
    if (phone) { if (byPhone.has(phone)) join(byPhone.get(phone), item.id, 'mismo teléfono'); else byPhone.set(phone, item.id); }
    const osm = String(item.osmId || '').trim();
    if (osm) { if (byOsm.has(osm)) join(byOsm.get(osm), item.id, 'mismo lugar del mapa'); else byOsm.set(osm, item.id); }
    const name = nameKey(item.company);
    if (name) {
      const others = byName.get(name) || [];
      const twin = others.find((other) => sameCity(other.city, item.city));
      if (twin) join(twin.id, item.id, 'mismo nombre');
      byName.set(name, [...others, item]);
    }
  }
  const groups = new Map();
  for (const item of list) {
    const root = find(item.id);
    groups.set(root, [...(groups.get(root) || []), item]);
  }
  return [...groups.values()].filter((group) => group.length > 1).map((group) => {
    const keep = pickKeeper(group);
    const why = new Set();
    for (const item of group) for (const reason of reasons.get(item.id) || []) why.add(reason);
    return { keep, drop: group.filter((item) => item.id !== keep.id), reasons: [...why] };
  });
}

// Une los duplicados en el que queda: campos vacíos, historial (sin repetir, últimos 20), notas y mails extra.
export function mergeInto(keep, drops = [], now = new Date().toISOString()) {
  const next = { ...keep };
  for (const field of FILL_FIELDS) {
    if (!empty(next[field])) continue;
    const donor = drops.find((item) => !empty(item[field]));
    if (donor) next[field] = donor[field];
  }
  const seen = new Set();
  next.history = [keep, ...drops].flatMap((item) => (Array.isArray(item.history) ? item.history : []))
    .filter((entry) => { const key = `${entry?.at}|${entry?.state}|${entry?.outcome}`; if (seen.has(key)) return false; seen.add(key); return true; })
    .sort((a, b) => String(a?.at || '').localeCompare(String(b?.at || ''))).slice(-20);
  const notes = [...new Set([keep, ...drops].map((item) => String(item.notes || '').trim()).filter(Boolean))];
  next.notes = notes.join('\n');
  const mails = new Set([...(keep.extraEmails || []), ...drops.flatMap((item) => [...(item.extraEmails || []), item.email])].map((mail) => String(mail || '').trim().toLowerCase()).filter((mail) => mail.includes('@') && mail !== String(next.email || '').trim().toLowerCase()));
  if (mails.size) next.extraEmails = [...mails];
  next.mergedFrom = [...new Set([...(keep.mergedFrom || []), ...drops.map((item) => item.id)])];
  next.updatedAt = now;
  return next;
}

// Familia deducida: lo que decía la planilla importada o un rubro de la familia en el rubro del prospecto.
export function guessFamily(prospect = {}) {
  const fromSheet = prospectFamilyKey(prospect.imported?.familyRaw || prospect.imported?.family || '');
  if (fromSheet) return fromSheet;
  const rubro = plain(prospect.rubro);
  if (!rubro) return '';
  const hit = PROSPECT_FAMILIES.filter((family) => family.active).find((family) => (family.rubros || []).some((item) => {
    const words = plain(item).split(' ').filter((word) => word.length > 4);
    return words.length && words.every((word) => rubro.includes(word.slice(0, -1)));
  }));
  return hit?.key || prospectFamilyKey(prospect.rubro) || '';
}

export function phoneInfo(prospect = {}) {
  if (!String(prospect.phone || '').trim()) return { type: '' };
  const result = normalizePhoneAR(prospect.phone);
  if (!result.valid) return { type: 'invalido' };
  return { type: result.mobile ? 'celular' : 'fijo' };
}

// Vista previa. checks = resultado del matcher de Prospección (prospectId → { bestClient, status }); customers = claves de Contabilium.
export function tidyPlan(prospects = [], { checks = new Map(), customers = null, blockList = [] } = {}) {
  const list = (Array.isArray(prospects) ? prospects : []).filter(Boolean);
  const groups = duplicateGroups(list);
  const dropped = new Set(groups.flatMap((group) => group.drop.map((item) => item.id)));
  const merged = new Map(groups.map((group) => [group.keep.id, mergeInto(group.keep, group.drop)]));
  const rest = list.filter((item) => !dropped.has(item.id)).map((item) => merged.get(item.id) || item);

  const linked = []; const billing = []; const blocked = []; const phones = []; const fills = []; const fits = [];
  let celular = 0; let fijo = 0; let invalido = 0; let sinTelefono = 0;
  for (const item of rest) {
    const best = checks.get?.(item.id)?.bestClient;
    if (!item.linkedClientId && best && best.status === 'Ya en el CRM') linked.push({ id: item.id, company: item.company, clientId: best.id, clientName: best.name });
    if (!item.billingCustomer && isBillingCustomer(item, customers)) billing.push({ id: item.id, company: item.company });
    if (item.state === 'No contactado' && blockedBy({ ...item }, blockList)) blocked.push({ id: item.id, company: item.company });
    const phone = phoneInfo(item);
    if (phone.type === 'celular') celular += 1; else if (phone.type === 'fijo') fijo += 1; else if (phone.type === 'invalido') invalido += 1; else sinTelefono += 1;
    if (phone.type && phone.type !== item.phoneType) phones.push({ id: item.id, type: phone.type });
    const fill = {};
    if (!item.family) { const family = guessFamily(item); if (family) fill.family = family; }
    const fit = classifyProspect({ ...item, ...fill, linkedClientId: item.linkedClientId || linked.find((row) => row.id === item.id)?.clientId || '' });
    if (!item.fitLevel && FIT_TO_LEVEL[fit.fit] && fit.status === 'pendiente') fill.fitLevel = FIT_TO_LEVEL[fit.fit];
    if (Object.keys(fill).length) fills.push({ id: item.id, company: item.company, fields: fill });
    if (fit.status === 'pendiente') fits.push({ id: item.id, company: item.company, fit: fit.fit, reason: fit.reason, outcome: fit.outcome, blocked: blocked.some((row) => row.id === item.id), changed: fit.fit !== 'normal' && (item.cleanupFit !== fit.fit || item.cleanupReason !== fit.reason) });
  }
  const pendingFits = fits.filter((row) => !row.blocked && !billing.some((b) => b.id === row.id));
  return {
    groups: groups.map((group) => ({ keepId: group.keep.id, keep: group.keep.company, dropIds: group.drop.map((item) => item.id), drop: group.drop.map((item) => item.company), reasons: group.reasons })),
    linked, billing, blocked, phones, fills, fits,
    summary: {
      total: list.length,
      afterMerge: rest.length,
      duplicateGroups: groups.length,
      duplicatesRemoved: dropped.size,
      linked: linked.length,
      billing: billing.length,
      blocked: blocked.length,
      phonesTyped: phones.length,
      celular, fijo, invalido, sinTelefono,
      filled: fills.length,
      fitsMarked: fits.filter((row) => row.changed).length,
      alta: pendingFits.filter((row) => row.fit === 'alta').length,
      revisar: pendingFits.filter((row) => row.fit === 'revisar').length,
      bajar: pendingFits.filter((row) => row.fit === 'bajar').length,
    },
  };
}

// Aplica la vista previa sobre el estado actual (por id: si algo cambió mientras tanto, se salta).
export function applyTidy(state = {}, plan = {}, { user = '', now = new Date().toISOString() } = {}) {
  const prospects = Array.isArray(state.prospects) ? state.prospects : [];
  const byId = new Map(prospects.map((item) => [item.id, item]));
  const drop = new Set();
  const replaced = new Map();
  for (const group of plan.groups || []) {
    const keep = byId.get(group.keepId);
    const others = group.dropIds.map((id) => byId.get(id)).filter(Boolean);
    if (!keep || !others.length) continue;
    replaced.set(keep.id, mergeInto(keep, others, now));
    for (const item of others) drop.add(item.id);
  }
  const linkBy = new Map((plan.linked || []).map((row) => [row.id, row.clientId]));
  const billing = new Set((plan.billing || []).map((row) => row.id));
  const blocked = new Set((plan.blocked || []).map((row) => row.id));
  const phones = new Map((plan.phones || []).map((row) => [row.id, row]));
  const fills = new Map((plan.fills || []).map((row) => [row.id, row.fields]));
  const fits = new Map((plan.fits || []).map((row) => [row.id, row]));
  const next = [];
  for (const original of prospects) {
    if (drop.has(original.id)) continue;
    let item = replaced.get(original.id) || original;
    const before = item;
    if (linkBy.has(item.id) && !item.linkedClientId) item = { ...item, linkedClientId: linkBy.get(item.id) };
    if (billing.has(item.id)) item = { ...item, billingCustomer: true };
    const phone = phones.get(item.id);
    if (phone) item = { ...item, phoneType: phone.type };
    const fill = fills.get(item.id);
    if (fill) for (const [field, value] of Object.entries(fill)) if (empty(item[field])) item = { ...item, [field]: value };
    const fit = fits.get(item.id);
    if (fit && fit.changed) item = { ...item, cleanupFit: fit.fit, cleanupReason: fit.reason };
    if (blocked.has(item.id) && item.state === 'No contactado') item = setProspectState(item, 'Sin interés', BLOCKED_OUTCOME, now, user);
    if (item !== before && item.updatedAt === before.updatedAt) item = { ...item, updatedAt: now };
    next.push(item);
  }
  const keepOf = new Map();
  for (const group of plan.groups || []) for (const id of group.dropIds) if (drop.has(id)) keepOf.set(id, group.keepId);
  const outbox = Array.isArray(state.outbox) ? state.outbox.map((mail) => (keepOf.has(mail.prospectId) ? { ...mail, prospectId: keepOf.get(mail.prospectId) } : mail)) : state.outbox;
  const result = { ...state, prospects: next, ...(outbox !== undefined ? { outbox } : {}) };
  return drop.size ? recordDeletions(result, { prospects: [...drop] }) : result;
}
