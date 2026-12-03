// Clientes automáticos desde Contabilium (3/12, Felipe: «lo que son clientes y empresas, traer automático de
// Contabilium y guardar en nuestra base»; antes había que importar un CSV). Puro y testeado.
//
// Entrada: filas de clientes_compras (una por ficha de Contabilium que compró: empresa + id, con lo fiscal y el
// resumen de compras; la llena la base sola cada hora). Reglas:
//  - Se agrupan por CUIT (mismo cliente en varias empresas del grupo = una sola empresa en la cartera); sin CUIT, cada
//    ficha va sola.
//  - Se empareja con la cartera por: id de ficha ya vinculada → CUIT → nombre (sin acentos, S.A., SRL, en cualquier
//    orden; solo si la empresa de la cartera no tiene OTRO CUIT). Nunca se inventa una coincidencia.
//  - Lo nuevo se SUMA (id fijo «ctb-…», así no se duplica entre computadoras). Lo que la persona borró no vuelve.
//  - Nada se borra ni se pisa sin comparar: lo fiscal vacío en la app se completa solo; si la app tiene OTRO valor, queda
//    como diferencia para revisar (compareWithContabilium) y la persona elige «Usar el de Contabilium» o «Dejar el de la app».
//  - Lo comercial (notas, etapa, temperatura, contactos, vendedor, familia) lo manda la app y nunca se toca. Solo si la
//    empresa no tiene NINGÚN teléfono o mail se suma el de Contabilium como contacto.
//  - El resumen de compras (última compra, 6/12 meses, «perdido») es de Contabilium: se actualiza solo, en
//    client.contabilium (no pisa client.lastPurchase, que es un campo cargado a mano).
import { nameKey } from './customer-base.mjs';
import { clientContacts, withClientContact } from './client-contacts.mjs';

export const SOURCE = 'Contabilium';
export const MONTHS_6 = 182;
export const MONTHS_12 = 365;

export const PURCHASE_STATES = {
  'activo-6m': 'Compró en los últimos 6 meses',
  'activo-12m': 'Compró hace 6 a 12 meses',
  perdido: 'Perdido: más de 12 meses sin comprar',
};

// Campos fiscales que manda Contabilium (con comparación) → nombre en la ficha de la app.
export const FISCAL_FIELDS = [
  ['legalName', 'razon_social', 'Razón social'],
  ['cuit', 'cuit', 'CUIT'],
  ['ivaCondition', 'condicion_iva', 'Condición de IVA'],
  ['fiscalAddress', 'domicilio', 'Domicilio fiscal'],
];
// Se completan si faltan, sin comparar (la ubicación también la puede cargar el mapa).
const FILL_ONLY = [['city', 'ciudad'], ['province', 'provincia'], ['postalCode', 'cp']];

export const IVA_LABELS = { RI: 'Responsable inscripto', MO: 'Monotributo', CF: 'Consumidor final', EX: 'Exento' };
export const ivaLabel = (value = '') => IVA_LABELS[String(value).trim().toUpperCase()] || String(value || '');

const digits = (value) => String(value ?? '').replace(/\D/g, '');
const text = (value) => String(value ?? '').replace(/\s+/g, ' ').trim();
const day = (value) => String(value || '').slice(0, 10);
const comparable = (field, value) => (field === 'cuit' ? digits(value)
  : field === 'ivaCondition' ? text(value).toUpperCase()
  : text(value).toLocaleLowerCase('es-AR').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim());
const validTaxId = (value) => digits(value).length >= 7; // CUIT (11) o DNI de consumidor final

export function daysBetween(from, to) {
  if (!from || !to) return null;
  return Math.round((Date.parse(`${day(to)}T12:00:00Z`) - Date.parse(`${day(from)}T12:00:00Z`)) / 86400000);
}

export function purchaseState(lastPurchase, today) {
  const days = daysBetween(lastPurchase, today);
  if (days === null) return '';
  if (days <= MONTHS_6) return 'activo-6m';
  if (days <= MONTHS_12) return 'activo-12m';
  return 'perdido';
}

export const fichaKey = (row) => `${row.company}:${row.cliente_id}`;
export const groupKey = (row) => (validTaxId(row.cuit) ? `cuit:${digits(row.cuit)}` : `ficha:${fichaKey(row)}`);
export const clientIdFor = (key) => `ctb-${String(key).replace(/[^A-Za-z0-9]+/g, '-').toLowerCase()}`;

// Une las fichas de un mismo cliente (mismo CUIT en varias empresas). Lo fiscal sale de la ficha que compró último
// (si un dato falta ahí, de la siguiente que lo tenga).
export function groupRows(rows = []) {
  const groups = new Map();
  for (const row of rows) {
    if (!row || !row.company || row.cliente_id === undefined || row.cliente_id === null) continue;
    const key = groupKey(row);
    groups.set(key, [...(groups.get(key) || []), row]);
  }
  return [...groups.entries()].map(([key, list]) => {
    const sorted = [...list].sort((a, b) => day(b.ultima_compra).localeCompare(day(a.ultima_compra)));
    const first = (column) => text(sorted.map((row) => row[column]).find((value) => text(value)) || '');
    const fechas = sorted.map((row) => day(row.ultima_compra)).filter(Boolean);
    const primeras = sorted.map((row) => day(row.primera_compra)).filter(Boolean).sort();
    return {
      key,
      fichas: sorted.map(fichaKey),
      fichasRef: sorted.map((row) => ({ company: row.company, id: String(row.cliente_id), telefono: text(row.telefono), email: text(row.email) })),
      empresas: [...new Set(sorted.map((row) => row.company))],
      razon_social: first('razon_social'),
      cuit: validTaxId(first('cuit')) ? digits(first('cuit')) : '',
      condicion_iva: first('condicion_iva').toUpperCase(),
      domicilio: first('domicilio'),
      ciudad: first('ciudad'),
      provincia: first('provincia'),
      cp: first('cp'),
      telefono: first('telefono'),
      email: first('email'),
      tieneFicha: sorted.some((row) => row.tiene_ficha),
      ultimaCompra: fechas.sort().at(-1) || '',
      primeraCompra: primeras[0] || '',
      compras6m: sorted.reduce((sum, row) => sum + (Number(row.compras_6m) || 0), 0),
      compras12m: sorted.reduce((sum, row) => sum + (Number(row.compras_12m) || 0), 0),
      comprasTotal: sorted.reduce((sum, row) => sum + (Number(row.compras_total) || 0), 0),
    };
  });
}

function summaryOf(group, today) {
  return {
    fichas: group.fichas,
    empresas: group.empresas,
    ultimaCompra: group.ultimaCompra,
    primeraCompra: group.primeraCompra,
    compras6m: group.compras6m,
    compras12m: group.compras12m,
    comprasTotal: group.comprasTotal,
    estado: purchaseState(group.ultimaCompra, today),
  };
}

const sameSummary = (a = {}, b = {}) => JSON.stringify({ ...a, syncedAt: undefined }) === JSON.stringify({ ...b, syncedAt: undefined });
const hasPhone = (client) => clientContacts(client).some((contact) => digits(contact.phone || contact.whatsappId).length >= 6) || digits(client.phone).length >= 6;
const hasEmail = (client) => clientContacts(client).some((contact) => /@/.test(contact.email || '')) || /@/.test(client.email || '');

function buildIndexes(clients) {
  const byFicha = new Map();
  const byCuit = new Map();
  const byName = new Map();
  clients.forEach((client, index) => {
    for (const ficha of client.contabilium?.fichas || []) if (!byFicha.has(ficha)) byFicha.set(ficha, index);
    const cuit = digits(client.cuit);
    if (validTaxId(cuit) && !byCuit.has(cuit)) byCuit.set(cuit, index);
    for (const name of [client.company, client.legalName]) {
      const key = nameKey(name || '');
      if (key && !byName.has(key)) byName.set(key, index);
    }
  });
  return { byFicha, byCuit, byName };
}

// Busca la empresa de la cartera que corresponde a un grupo. Devuelve { index, by } o null.
export function findMatch(group, clients, indexes = buildIndexes(clients), claimed = new Set()) {
  for (const ficha of group.fichas) if (indexes.byFicha.has(ficha)) return { index: indexes.byFicha.get(ficha), by: 'ficha' };
  if (group.cuit && indexes.byCuit.has(group.cuit)) return { index: indexes.byCuit.get(group.cuit), by: 'cuit' };
  const key = nameKey(group.razon_social || '');
  if (key && indexes.byName.has(key)) {
    const index = indexes.byName.get(key);
    const other = digits(clients[index].cuit);
    if (claimed.has(index)) return null; // ya se usó por nombre para otro cliente de Contabilium: no se adivina
    if (!validTaxId(other) || !group.cuit || other === group.cuit) return { index, by: 'nombre' };
  }
  return null;
}

function newClient(group, { today, stamp }) {
  let client = {
    id: clientIdFor(group.key),
    company: group.razon_social || `Cliente ${group.fichas[0]}`,
    legalName: group.razon_social,
    cuit: group.cuit,
    ivaCondition: group.condicion_iva,
    fiscalAddress: group.domicilio,
    city: group.ciudad,
    province: group.provincia,
    postalCode: group.cp,
    family: 'Sin definir',
    stage: 'Nuevo',
    temperature: 'Tibio',
    pipelineActive: false,
    sourceType: purchaseState(group.ultimaCompra, today) === 'perdido' ? 'Cliente histórico' : 'Cliente activo',
    source: SOURCE,
    contabilium: { ...summaryOf(group, today), syncedAt: stamp },
    createdAt: stamp,
    updatedAt: stamp,
  };
  for (const key of Object.keys(client)) if (client[key] === '') delete client[key];
  if (group.telefono || group.email) client = withClientContact(client, { name: '', phone: group.telefono, email: group.email, source: SOURCE });
  return client;
}

/**
 * Suma y actualiza la cartera con las filas de clientes_compras.
 * @returns {{ clients, added, updated, linked, skippedDeleted, filled }}
 */
export function mergeContabiliumClients(clients = [], rows = [], { deletedIds = [], today = new Date().toISOString().slice(0, 10), now = new Date().toISOString() } = {}) {
  const next = [...clients];
  const deleted = new Set(deletedIds);
  const ids = new Set(next.map((client) => client.id));
  const indexes = buildIndexes(next);
  const claimed = new Set();
  let added = 0, updated = 0, linked = 0, skippedDeleted = 0, filled = 0;
  for (const group of groupRows(rows)) {
    const match = findMatch(group, next, indexes, claimed);
    if (!match) {
      const id = clientIdFor(group.key);
      if (deleted.has(id)) { skippedDeleted += 1; continue; }
      if (ids.has(id)) continue;
      const client = newClient(group, { today, stamp: now });
      next.push(client);
      ids.add(id);
      const index = next.length - 1;
      for (const ficha of group.fichas) indexes.byFicha.set(ficha, index);
      if (group.cuit) indexes.byCuit.set(group.cuit, index);
      added += 1;
      continue;
    }
    if (match.by === 'nombre') claimed.add(match.index);
    const current = next[match.index];
    let client = { ...current };
    let changed = false;
    if (!current.contabilium) linked += 1;
    // Completar lo fiscal vacío (sin comparación: no se pisa nada).
    for (const [field, column] of [...FISCAL_FIELDS.map(([f, c]) => [f, c]), ...FILL_ONLY]) {
      const incoming = column === 'cuit' ? group.cuit : column === 'condicion_iva' ? group.condicion_iva : group[column];
      if (incoming && !text(client[field])) { client[field] = incoming; changed = true; filled += 1; }
    }
    // Contacto: solo si la empresa no tiene NINGÚN teléfono / mail.
    if (group.telefono && !hasPhone(client)) { client = withClientContact(client, { name: '', phone: group.telefono, source: SOURCE }); changed = true; filled += 1; }
    if (group.email && !hasEmail(client)) { client = withClientContact(client, { name: '', email: group.email, source: SOURCE }); changed = true; filled += 1; }
    const summary = summaryOf(group, today);
    const previousFichas = current.contabilium?.fichas || [];
    summary.fichas = [...new Set([...previousFichas, ...summary.fichas])];
    if (!sameSummary(current.contabilium, summary)) { client.contabilium = { ...summary, syncedAt: now }; changed = true; }
    if (changed) {
      client.updatedAt = now;
      next[match.index] = client;
      for (const ficha of summary.fichas) indexes.byFicha.set(ficha, match.index);
      updated += 1;
    }
  }
  return { clients: next, added, updated, linked, skippedDeleted, filled };
}

/**
 * Diferencias de lo fiscal entre la app y Contabilium (campo por campo), para revisar antes de pisar.
 * `kept`: decisiones «Dejar el de la app» ({ [clientId]: { [field]: valorDeContabiliumQueSeIgnoró } }); si
 * Contabilium cambia ese valor, la diferencia vuelve a aparecer.
 */
export function compareWithContabilium(clients = [], rows = [], kept = {}) {
  const groups = new Map(groupRows(rows).flatMap((group) => group.fichas.map((ficha) => [ficha, group])));
  const out = [];
  for (const client of clients) {
    const fichas = client.contabilium?.fichas || [];
    const group = fichas.map((ficha) => groups.get(ficha)).find(Boolean);
    if (!group) continue;
    for (const [field, column, label] of FISCAL_FIELDS) {
      const incoming = column === 'cuit' ? group.cuit : group[column];
      const current = client[field];
      if (!text(incoming) || !text(current)) continue;
      if (comparable(field, incoming) === comparable(field, current)) continue;
      if (kept?.[client.id]?.[field] !== undefined && comparable(field, kept[client.id][field]) === comparable(field, incoming)) continue;
      out.push({ clientId: client.id, company: client.company, field, label, app: text(current), contabilium: text(incoming) });
    }
  }
  return out.sort((a, b) => a.company.localeCompare(b.company, 'es') || a.label.localeCompare(b.label, 'es'));
}

// Aplica «Usar el de Contabilium» a una lista de diferencias (no toca otra cosa).
export function applyContabiliumValues(clients = [], diffs = [], now = new Date().toISOString()) {
  const byClient = new Map();
  for (const diff of diffs) byClient.set(diff.clientId, { ...(byClient.get(diff.clientId) || {}), [diff.field]: diff.contabilium });
  return clients.map((client) => (byClient.has(client.id) ? { ...client, ...byClient.get(client.id), updatedAt: now } : client));
}

/**
 * «Para cargar en Contabilium»: teléfonos o mails que la app tiene y la ficha de Contabilium NO.
 * Una fila por ficha (empresa + id) y dato; así se carga en la empresa que corresponde.
 */
export function contactsForContabilium(clients = [], rows = []) {
  const byFicha = new Map(rows.map((row) => [fichaKey(row), row]));
  const out = [];
  for (const client of clients) {
    const fichas = client.contabilium?.fichas || [];
    if (!fichas.length) continue;
    const contacts = clientContacts(client);
    const phone = contacts.map((contact) => text(contact.phone || contact.whatsappId)).find((value) => digits(value).length >= 8) || (digits(client.phone).length >= 8 ? text(client.phone) : '');
    const email = contacts.map((contact) => text(contact.email)).find((value) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) || '';
    for (const ficha of fichas) {
      const row = byFicha.get(ficha);
      if (!row || !row.tiene_ficha) continue;
      if (phone && !digits(row.telefono)) out.push({ clientId: client.id, company: client.company, empresa: row.company, clienteId: String(row.cliente_id), razonSocial: text(row.razon_social), dato: 'Teléfono', valor: phone });
      if (email && !/@/.test(row.email || '')) out.push({ clientId: client.id, company: client.company, empresa: row.company, clienteId: String(row.cliente_id), razonSocial: text(row.razon_social), dato: 'Mail', valor: email });
    }
  }
  return out.sort((a, b) => a.company.localeCompare(b.company, 'es'));
}

export function contactsCsv(list = []) {
  const cell = (value) => { const v = String(value ?? ''); return /[;"\r\n]/.test(v) ? `"${v.replaceAll('"', '""')}"` : v; };
  const lines = [['Empresa (Contabilium)', 'Id cliente', 'Razón social', 'Dato', 'Valor', 'Nombre en la app'].join(';')];
  for (const row of list) lines.push([row.empresa, row.clienteId, row.razonSocial, row.dato, row.valor, row.company].map(cell).join(';'));
  return `﻿${lines.join('\r\n')}`;
}

// Estado de compra de una empresa de la cartera (para filtros y la Cola del día).
export const clientPurchaseState = (client, today) => (client?.contabilium?.ultimaCompra ? purchaseState(client.contabilium.ultimaCompra, today) : '');

// Alta: al crear una empresa nueva hace falta al menos un teléfono o un mail (3/12, Felipe). Devuelve el error o ''.
export function contactRequirementError({ phone = '', email = '' } = {}) {
  const hasValidPhone = digits(phone).length >= 8;
  const hasValidEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text(email));
  if (text(email) && !hasValidEmail) return 'El mail no parece válido (falta la @ o el dominio).';
  if (text(phone) && !hasValidPhone && !hasValidEmail) return 'El teléfono tiene que tener al menos 8 números (con característica).';
  if (!hasValidPhone && !hasValidEmail) return 'Para dar de alta una empresa nueva cargá al menos un teléfono o un mail.';
  return '';
}

// Sin mail ni teléfono (un nombre de contacto solo no alcanza para comunicarse).
export const lacksPhoneAndEmail = (client) => !hasPhone(client) && !hasEmail(client);
