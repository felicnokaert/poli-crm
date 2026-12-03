// Clientes automáticos desde Contabilium (3/12, Felipe: «lo que son clientes y empresas, traer automático de
// Contabilium y guardar en nuestra base»; antes había que importar un CSV). Puro y testeado.
//
// Entrada: filas de clientes_compras (una por ficha de Contabilium que compró: empresa + id, con lo fiscal y el
// resumen de compras; la llena la base sola cada hora). Reglas:
//  - Se agrupan por CUIT (mismo cliente en varias empresas del grupo = una sola empresa en la cartera); sin CUIT, cada
//    ficha va sola.
//  - Se empareja con la cartera por: id de ficha ya vinculada → CUIT → nombre (sin acentos, S.A., SRL, en cualquier
//    orden; solo si la empresa de la cartera no tiene OTRO CUIT). Nunca se inventa una coincidencia.
//  - Lo que no está en la cartera se MUESTRA como fila «de Contabilium» (id fijo «ctb-…»): no se copia al espacio de
//    trabajo hasta que alguien la usa. Lo que la persona borró no vuelve.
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

function newClient(group, { today }) {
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
    contabilium: summaryOf(group, today),
  };
  for (const key of Object.keys(client)) if (client[key] === '') delete client[key];
  if (group.telefono || group.email) client = withClientContact(client, { id: `${client.id}-contacto`, name: '', phone: group.telefono, email: group.email, source: SOURCE });
  return client;
}

/**
 * Vista de Empresas (3/12, ajuste del orquestador): NO se copia nada al espacio de trabajo. Devuelve la UNIÓN de la
 * cartera propia + los clientes de Contabilium que no están en ella, leídos en vivo de clientes_compras:
 *  - empresas propias emparejadas (ficha, CUIT, nombre): se muestran con el resumen de compras (client.contabilium) y
 *    lo fiscal que les falta completado SOLO en pantalla (nada se guarda hasta que la persona edite esa empresa);
 *  - clientes de Contabilium sin empresa propia: filas «de Contabilium» (virtual: true, id fijo ctb-…). Recién cuando
 *    alguien hace algo con una (nota, etapa, tarea, conversación, contacto) se guarda en su espacio con ese mismo id.
 * Lo que la persona borró de su cartera no vuelve a aparecer.
 * @returns {{ list, virtualById: Map, matched: number, virtual: number }}
 */
export function contabiliumView(clients = [], rows = [], { deletedIds = [], today = new Date().toISOString().slice(0, 10) } = {}) {
  const list = [...clients];
  if (!rows?.length) return { list, virtualById: new Map(), matched: 0, virtual: 0 };
  const deleted = new Set(deletedIds);
  const ids = new Set(clients.map((client) => client.id));
  const indexes = buildIndexes(clients);
  const claimed = new Set();
  const overlays = new Map();
  const virtualById = new Map();
  for (const group of groupRows(rows)) {
    const match = findMatch(group, clients, indexes, claimed);
    if (!match) {
      const id = clientIdFor(group.key);
      if (deleted.has(id) || ids.has(id) || virtualById.has(id)) continue;
      virtualById.set(id, { ...newClient(group, { today }), virtual: true });
      continue;
    }
    if (match.by === 'nombre') claimed.add(match.index);
    const base = overlays.get(match.index) || clients[match.index];
    const summary = summaryOf(group, today);
    const prev = base.contabilium?.fichas || [];
    const overlay = { ...base, contabilium: { ...(base.contabilium || {}), ...summary, fichas: [...new Set([...prev, ...summary.fichas])] } };
    for (const [field, column] of [...FISCAL_FIELDS.map(([f, c]) => [f, c]), ...FILL_ONLY]) {
      const incoming = column === 'cuit' ? group.cuit : group[column];
      if (incoming && !text(overlay[field])) overlay[field] = incoming;
    }
    overlays.set(match.index, overlay);
  }
  for (const [index, overlay] of overlays) list[index] = overlay;
  for (const client of virtualById.values()) list.push(client);
  return { list, virtualById, matched: overlays.size, virtual: virtualById.size };
}

// Para guardar una fila «de Contabilium» en el espacio de la persona (cuando la usa): sin la marca de virtual.
export const materialize = (client, now = new Date().toISOString()) => {
  const { virtual: _virtual, ...rest } = client || {};
  return { ...rest, createdAt: rest.createdAt || now, updatedAt: now };
};

// Si alguna tarea, conversación, oportunidad o venta apunta a una fila «de Contabilium» que todavía no está en la
// cartera, se la agrega (con su id fijo). Devuelve el mismo estado si no hace falta nada.
export function ensureReferencedClients(state = {}, virtualById = new Map(), now = new Date().toISOString()) {
  if (!virtualById.size) return state;
  const have = new Set((state.clients || []).map((client) => client.id));
  const missing = new Set();
  for (const collection of ['tasks', 'interactions', 'opportunities', 'sales']) {
    for (const item of state[collection] || []) if (item?.clientId && !have.has(item.clientId) && virtualById.has(item.clientId)) missing.add(item.clientId);
  }
  if (!missing.size) return state;
  return { ...state, clients: [...(state.clients || []), ...[...missing].map((id) => materialize(virtualById.get(id), now))] };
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
    if (client.virtual) continue;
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
    if (client.virtual) continue;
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
