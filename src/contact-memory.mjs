// Memoria de cada cliente y proveedor (4/12, Felipe): direcciones de entrega, expresos (con su info particular para
// ese cliente: sucursal, horario, teléfono, nota), teléfonos, mails y contactos. SUMA sola desde Entregas, Mostrador,
// compras y notas, sin duplicar (teléfonos y mails normalizados) y en la ficha se borra lo que no va (con deshacer).
// Nada de esto se escribe en Contabilium.
//
// Las claves las calcula la base (supabase/migrations/20261204_memoria_contactos.sql: memoria_tel, memoria_mail,
// memoria_dir, memoria_nombre). Las funciones de acá las IMITAN para agrupar y mostrar; si se cambia una, se cambia
// la otra (test/contact-memory.test.mjs las fija con los mismos ejemplos que se probaron en la base).

export const MEMORY_KINDS = [
  { id: 'direccion', label: 'Direcciones de entrega', one: 'dirección' },
  { id: 'expreso', label: 'Expresos', one: 'expreso' },
  { id: 'telefono', label: 'Teléfonos', one: 'teléfono' },
  { id: 'mail', label: 'Mails', one: 'mail' },
  { id: 'contacto', label: 'Contactos', one: 'contacto' },
];

export const SOURCE_LABELS = { entregas: 'Entregas', mostrador: 'Mostrador', compra: 'Compras', nota: 'Nota', ficha: 'Ficha', manual: 'Cargado a mano', cotizador: 'Cotizador', mastin: 'MAS TIN' };

const ACCENTS = 'ÁÀÄÂÉÈËÊÍÌÏÎÓÒÖÔÚÙÜÛÑÇáàäâéèëêíìïîóòöôúùüûñç';
const PLAIN = 'aaaaeeeeiiiioooouuuuncaaaaeeeeiiiioooouuuunc';
// Lo mismo que translate() + lower() de la base (no usa NFD: tiene que dar igual que SQL).
export function plain(value = '') {
  let out = '';
  for (const ch of String(value ?? '')) {
    const i = ACCENTS.indexOf(ch);
    out += i >= 0 ? PLAIN[i] : ch;
  }
  return out.toLowerCase();
}

const tokens = (value) => plain(value).replace(/\./g, '').replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean);

// Palabras que no distinguen a una empresa o persona («S.A.», «SRL», «y Cía»…).
const NAME_STOP = new Set(['sa', 'srl', 'sas', 'saci', 'sacif', 'sociedad', 'anonima', 'responsabilidad', 'limitada', 'cia', 'hnos', 'hermanos', 'hijos', 'de', 'del', 'la', 'el', 'los', 'las']);

/** Clave de un nombre (empresa o persona): sin acentos, signos ni forma societaria, palabras en orden. */
export function nameKey(value = '') {
  const words = [...new Set(tokens(value).filter((w) => w.length > 1 && !NAME_STOP.has(w)))];
  return words.sort().join(' ');
}

/** Teléfono: solo números, sin 00 adelante, los últimos 10 (+54 9 11 5262-7555 = 011 5262-7555). Menos de 8: no vale. */
export function phoneKey(value = '') {
  const digits = String(value ?? '').replace(/\D/g, '').replace(/^00/, '');
  return digits.length >= 8 ? digits.slice(-10) : '';
}

export function mailKey(value = '') {
  const mail = String(value ?? '').trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail) ? mail : '';
}

const ADDRESS_MAP = { avenida: 'av', avda: 'av', calle: '', nro: '', numero: '' };
/** Dirección: «Av. Mitre 1.234, Quilmes» = «avenida mitre 1234 - quilmes». Sin calle no hay dirección. */
export function addressKey(direccion = '', localidad = '') {
  const street = tokens(direccion).map((w) => (w in ADDRESS_MAP ? ADDRESS_MAP[w] : w)).filter((w) => w && (w.length > 1 || /\d/.test(w)));
  if (!street.length) return '';
  return `${street.join(' ')}|${tokens(localidad).join(' ')}`;
}

export function expresoKey({ expreso_id = '', nombre = '' } = {}) {
  if (expreso_id) return `id:${expreso_id}`;
  const key = nameKey(nombre);
  return key ? `nombre:${key}` : '';
}

/** Clave de la ficha: el CUIT manda; sin CUIT, el nombre. */
export function entityKey({ cuit = '', name = '' } = {}) {
  const digits = String(cuit ?? '').replace(/\D/g, '');
  if (digits.length === 11) return `cuit:${digits}`;
  const key = nameKey(name);
  return key ? `nombre:${key}` : '';
}

/** Clave del valor según el tipo (la misma que arma la base). Vacía = no se guarda. */
export function valueKey(kind, value = {}) {
  if (kind === 'telefono') return phoneKey(value.telefono);
  if (kind === 'mail') return mailKey(value.mail);
  if (kind === 'direccion') return addressKey(value.direccion, value.localidad);
  if (kind === 'contacto') return nameKey(value.nombre);
  if (kind === 'expreso') return expresoKey(value);
  return '';
}

// CUIT (20-12345678-9) y números de comprobante (0006-00012345) no son teléfonos.
const NOT_PHONE = /\b\d{2}-\d{8}-\d\b|\b\d{4}-\d{8}\b/g;
/** Teléfonos y mails escritos en una nota («llamar a compras@acme.com o al 11 5262-7555»). */
export function extractFromText(text = '') {
  const source = String(text ?? '');
  const mails = [...new Set((source.match(/[^\s@<>()[\],;:"']+@[^\s@<>()[\],;:"']+\.[a-z]{2,}/gi) || []).map((m) => m.replace(/[.]+$/, '')).filter(mailKey))];
  const cleaned = source.replace(/[^\s@<>()[\],;:"']+@[^\s@<>()[\],;:"']+/g, ' ').replace(NOT_PHONE, ' ');
  const phones = [];
  const seen = new Set();
  for (const match of cleaned.match(/\+?\d[\d\s().-]{6,18}\d/g) || []) {
    const key = phoneKey(match);
    const digits = match.replace(/\D/g, '');
    if (!key || digits.length > 13 || seen.has(key)) continue;
    seen.add(key);
    phones.push(match.trim());
  }
  return { mails, phones };
}

/** Lo que deja un pedido de Entregas (lo mismo arma el disparador de la base). */
export function entriesFromPedido(pedido = {}, expreso = null) {
  const entries = [];
  if (pedido.direccion) entries.push({ kind: 'direccion', value: { direccion: pedido.direccion, localidad: pedido.localidad || '', provincia: pedido.provincia || '', cp: pedido.cp || '' } });
  if (pedido.telefono) entries.push({ kind: 'telefono', value: { telefono: pedido.telefono } });
  if (pedido.contacto) entries.push({ kind: 'contacto', value: { nombre: pedido.contacto, rol: 'Recibe' } });
  if (pedido.expreso_id && expreso && plain(expreso.nombre) !== 'otro') entries.push({ kind: 'expreso', value: { expreso_id: pedido.expreso_id, nombre: expreso.nombre } });
  return entries.filter((entry) => valueKey(entry.kind, entry.value));
}

/** Lo que deja una nota de la ficha (contacto, teléfono y mail del formulario más lo escrito en el texto). */
export function entriesFromNote(form = {}) {
  const entries = [];
  if (form.contact) entries.push({ kind: 'contacto', value: { nombre: form.contact } });
  if (form.clientPhone) entries.push({ kind: 'telefono', value: { telefono: form.clientPhone, nombre: form.contact || '' } });
  if (form.clientEmail) entries.push({ kind: 'mail', value: { mail: form.clientEmail, nombre: form.contact || '' } });
  const text = [form.summary, form.need, form.objection, form.nextAction].filter(Boolean).join('\n');
  const found = extractFromText(text);
  for (const telefono of found.phones) entries.push({ kind: 'telefono', value: { telefono } });
  for (const mail of found.mails) entries.push({ kind: 'mail', value: { mail } });
  return dedupeEntries(entries.filter((entry) => valueKey(entry.kind, entry.value)));
}

/** Lo que ya está en la ficha (teléfono, mail, contactos): se suma una vez, sin contar como uso. */
export function entriesFromClient(client = {}) {
  const entries = [];
  if (client.phone) entries.push({ kind: 'telefono', value: { telefono: client.phone } });
  if (client.email) entries.push({ kind: 'mail', value: { mail: client.email } });
  for (const contact of Array.isArray(client.contacts) ? client.contacts : []) {
    if (contact.name) entries.push({ kind: 'contacto', value: { nombre: contact.name, rol: contact.role || '', telefono: contact.phone || '', mail: contact.email || '' } });
    if (contact.phone) entries.push({ kind: 'telefono', value: { telefono: contact.phone, nombre: contact.name || '' } });
    if (contact.email) entries.push({ kind: 'mail', value: { mail: contact.email, nombre: contact.name || '' } });
  }
  return dedupeEntries(entries.filter((entry) => valueKey(entry.kind, entry.value)));
}

export function dedupeEntries(entries = []) {
  const seen = new Set();
  return entries.filter((entry) => {
    const key = `${entry.kind}|${valueKey(entry.kind, entry.value)}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/**
 * Filas de la base → una lista por tipo. Un mismo dato puede estar dos veces (una vez con el CUIT y otra con el nombre,
 * si un pedido vino sin CUIT): se junta en uno, con la fecha más nueva y los usos sumados. Borrado = todas sus copias
 * borradas. Lo más reciente primero.
 */
export function groupMemory(rows = []) {
  const byKey = new Map();
  for (const row of rows) {
    if (!row?.kind || !row.value_key) continue;
    const key = `${row.kind}|${row.value_key}`;
    const prev = byKey.get(key);
    if (!prev) {
      byKey.set(key, { kind: row.kind, valueKey: row.value_key, value: { ...(row.value || {}) }, ids: [row.id], uses: Number(row.uses) || 0, firstSeen: row.first_seen || '', lastUsed: row.last_used || '', source: row.source || '', lastSource: row.last_source || row.source || '', removed: Boolean(row.removed_at), removedAt: row.removed_at || '' });
      continue;
    }
    prev.ids.push(row.id);
    prev.uses += Number(row.uses) || 0;
    if ((row.first_seen || '') && (!prev.firstSeen || row.first_seen < prev.firstSeen)) { prev.firstSeen = row.first_seen; prev.source = row.source || prev.source; }
    if ((row.last_used || '') > prev.lastUsed) { prev.lastUsed = row.last_used; prev.lastSource = row.last_source || row.source || prev.lastSource; prev.value = { ...prev.value, ...pickFilled(row.value) }; }
    else prev.value = { ...pickFilled(row.value), ...prev.value, ...pickFilled(prev.value) };
    prev.removed = prev.removed && Boolean(row.removed_at);
    if (!row.removed_at) prev.removedAt = '';
  }
  const groups = Object.fromEntries(MEMORY_KINDS.map((kind) => [kind.id, { active: [], removed: [] }]));
  for (const item of byKey.values()) {
    if (!groups[item.kind]) continue;
    (item.removed ? groups[item.kind].removed : groups[item.kind].active).push(item);
  }
  for (const group of Object.values(groups)) {
    group.active.sort((a, b) => b.lastUsed.localeCompare(a.lastUsed) || b.uses - a.uses);
    group.removed.sort((a, b) => b.removedAt.localeCompare(a.removedAt));
  }
  return groups;
}

function pickFilled(value = {}) {
  return Object.fromEntries(Object.entries(value || {}).filter(([, v]) => v !== null && v !== undefined && String(v).trim() !== ''));
}

/** Texto para mostrar un dato de la memoria. */
export function memoryLabel(item = {}) {
  const v = item.value || {};
  if (item.kind === 'direccion') return [v.direccion, v.localidad, v.provincia, v.cp ? `CP ${v.cp}` : ''].filter(Boolean).join(', ');
  if (item.kind === 'telefono') return [v.telefono, v.nombre ? `(${v.nombre})` : ''].filter(Boolean).join(' ');
  if (item.kind === 'mail') return [v.mail, v.nombre ? `(${v.nombre})` : ''].filter(Boolean).join(' ');
  if (item.kind === 'contacto') return [v.nombre, v.rol ? `· ${v.rol}` : '', v.telefono, v.mail].filter(Boolean).join(' ');
  if (item.kind === 'expreso') return [v.nombre, v.sucursal ? `· sucursal ${v.sucursal}` : ''].filter(Boolean).join(' ');
  return '';
}

/** «Entregas · 3 veces · último 02/12». */
export function memorySourceLabel(item = {}) {
  const src = String(item.lastSource || item.source || '').split(' ')[0];
  const date = String(item.lastUsed || '').slice(0, 10);
  const parts = [SOURCE_LABELS[src] || src || ''];
  if (item.uses > 1) parts.push(`${item.uses} veces`);
  if (date) parts.push(`último ${date.slice(8, 10)}/${date.slice(5, 7)}/${date.slice(2, 4)}`);
  return parts.filter(Boolean).join(' · ');
}

/** Para autocompletar: lo último usado de cada tipo (sin lo borrado). */
export function latestOf(groups = {}) {
  return Object.fromEntries(MEMORY_KINDS.map((kind) => [kind.id, groups[kind.id]?.active?.[0] || null]));
}

/** El filtro PostgREST para leer la memoria de una ficha (por CUIT o por nombre). */
export function memoryFilter({ cuit = '', name = '', names = [] } = {}) {
  const parts = [];
  const byCuit = entityKey({ cuit });
  if (byCuit.startsWith('cuit:')) parts.push(`entity_key.eq.${byCuit}`);
  const keys = [...new Set([name, ...names].map(nameKey).filter(Boolean))];
  if (keys.length === 1) parts.push(`name_key.eq.${JSON.stringify(keys[0])}`);
  else if (keys.length > 1) parts.push(`name_key.in.(${keys.map((key) => JSON.stringify(key)).join(',')})`);
  return parts.join(',');
}

export function isMissingTable(error) {
  return Boolean(error) && (error.code === 'PGRST205' || error.code === '42P01' || error.code === 'PGRST202' || error.code === '42883' || /contact_memory|expreso_fichas/.test(error.message || ''));
}
