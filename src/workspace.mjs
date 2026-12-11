
import { mergeBlocks } from './do-not-contact.mjs';
import { mergeOutbox } from './mail-sequence.mjs';
import { mergeAcademiaMl } from './academia-ml.mjs';

// «Mi menú» (src/menu-hidden.mjs): gana el cambio más reciente; a igual fecha, el de este navegador.
// Va acá (sin importar menu-hidden) para no sumar los permisos a quien solo junta espacios de trabajo (servidor).
export function mergeMenuHidden(local, remote) {
  if (!local) return remote;
  if (!remote) return local;
  return String(local.updatedAt || '') >= String(remote.updatedAt || '') ? local : remote;
}

const EMPTY_STATE = { clients: [], interactions: [], tasks: [], inbox: [], opportunities: [], sales: [], boardLists: [], boardCards: [], salesGoals: [], businessUnits: [], deletedRecordIds: {}, dismissedInboxEventIds: [], ignoredWhatsAppContacts: [], planChecks: {}, commercialMasterVersion: '', historyResetVersion: '', tasksClosedThrough: '', primaryChannel: 'general', profileName: '', mergeLogs: [], duplicateReviewDecisions: [], prospects: [], prospectSearches: [], researchJobs: [], prospectCampaigns: [], boards: [], boardColumns: [] };
const RECORD_COLLECTIONS = ['clients', 'interactions', 'tasks', 'opportunities', 'sales', 'boardLists', 'boardCards', 'salesGoals', 'businessUnits', 'prospects', 'prospectSearches', 'researchJobs', 'prospectCampaigns', 'boards', 'boardColumns'];
const OBSOLETE_PREVIEW_TYPES = new Set(['unread_preview', 'unread_notice', 'verified_unread_preview']);

function normalizedCompany(value = '') {
  return String(value).trim().toLocaleLowerCase('es-AR').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
}

function recordStamp(record) {
  return record.updatedAt || record.classifiedAt || record.createdAt || record.occurred_at || '';
}

function mergeRecords(local = [], remote = [], key = 'id') {
  const merged = new Map();
  for (const record of [...remote, ...local]) {
    const id = record?.[key];
    if (!id) continue;
    const current = merged.get(id);
    if (!current || recordStamp(record) >= recordStamp(current)) merged.set(id, { ...current, ...record });
  }
  return [...merged.values()].sort((a, b) => String(a?.[key] || '').localeCompare(String(b?.[key] || '')));
}

function mergeDeletedRecordIds(local = {}, remote = {}) {
  return Object.fromEntries(RECORD_COLLECTIONS.map((collection) => [
    collection,
    [...new Set([...(remote[collection] || []), ...(local[collection] || [])])].sort(),
  ]));
}

export function recordDeletions(state = EMPTY_STATE, deletions = {}) {
  return {
    ...state,
    deletedRecordIds: mergeDeletedRecordIds(deletions, state.deletedRecordIds),
  };
}

export function restoreRecordId(state = EMPTY_STATE, collection, id) {
  if (!RECORD_COLLECTIONS.includes(collection) || !id) return state;
  return {
    ...state,
    deletedRecordIds: {
      ...(state.deletedRecordIds || {}),
      [collection]: (state.deletedRecordIds?.[collection] || []).filter((item) => item !== id),
    },
  };
}

export function consolidateDuplicateClients(state = EMPTY_STATE) {
  const clients = Array.isArray(state.clients) ? state.clients : [];
  const groups = new Map();
  for (const client of clients) {
    const companyKey = normalizedCompany(client.company);
    const key = companyKey ? `company:${companyKey}` : `id:${client.id}`;
    groups.set(key, [...(groups.get(key) || []), client]);
  }
  const aliases = new Map();
  const consolidated = [...groups.values()].map((records) => {
    const ordered = [...records].sort((a, b) => recordStamp(a).localeCompare(recordStamp(b)));
    const canonical = ordered.at(-1);
    for (const item of ordered) aliases.set(item.id, canonical.id);
    const contacts = [];
    const contactKeys = new Set();
    for (const item of ordered) {
      const candidates = [
        ...(Array.isArray(item.contacts) ? item.contacts : []),
        ...(item.contact || item.phone || item.email || item.whatsappId ? [{
          name: item.contact || '', phone: item.phone || item.whatsappId || '', email: item.email || '',
          whatsappId: item.whatsappId || '', primary: item.id === canonical.id, source: item.source || 'Ficha principal',
        }] : []),
      ];
      for (const contact of candidates) {
        const identity = String(contact.whatsappId || contact.phone || contact.email || contact.name || '').trim().toLocaleLowerCase('es-AR');
        if (!identity || contactKeys.has(identity)) continue;
        contactKeys.add(identity);
        contacts.push(contact);
      }
    }
    return Object.assign({}, ...ordered, canonical, { id: canonical.id, contacts });
  });
  const rewire = (records = []) => records.map((record) => record.clientId && aliases.has(record.clientId)
    ? { ...record, clientId: aliases.get(record.clientId) }
    : record);
  return { ...state, clients: consolidated, interactions: rewire(state.interactions), tasks: rewire(state.tasks), opportunities: rewire(state.opportunities) };
}

export function completeTasksThrough(state = EMPTY_STATE, cutoff = '') {
  if (!cutoff || (state.tasksClosedThrough || '') >= cutoff) return state;
  const stamp = new Date().toISOString();
  const cutoffDate = cutoff.slice(0, 10);
  const boardMode = Array.isArray(state.boards) && state.boards.length > 0;
  return {
    ...state,
    tasks: (state.tasks || []).map((task) => {
      const taskDate = task.dueDate || String(task.createdAt || '').slice(0, 10);
      // 11/12: con el tablero (data.boards) nada se cierra solo: lo vencido queda en rojo, como en un tablero de verdad.
      // Antes el cierre nocturno hacía desaparecer cada tarea al día siguiente de su vencimiento.
      if (boardMode && task.kind !== 'evento') return task;
      return !task.done && taskDate && taskDate <= cutoffDate
        // autoClosed: la cerró el sistema por vencida, no la persona (el Cierre del día no la cuenta).
        ? { ...task, done: true, completedAt: stamp, updatedAt: stamp, autoClosed: true }
        : task;
    }),
    tasksClosedThrough: cutoff,
  };
}

export function mergeWorkspaceState(local = EMPTY_STATE, remote = EMPTY_STATE) {
  const dismissedInboxEventIds = [...new Set([...(remote.dismissedInboxEventIds || []), ...(local.dismissedInboxEventIds || [])])].sort();
  const dismissed = new Set(dismissedInboxEventIds);
  const localHistoryReset = local.historyResetVersion || '';
  const remoteHistoryReset = remote.historyResetVersion || '';
  const deletedRecordIds = mergeDeletedRecordIds(local.deletedRecordIds, remote.deletedRecordIds);
  const liveRecords = (collection) => {
    const deleted = new Set(deletedRecordIds[collection] || []);
    return mergeRecords(local[collection], remote[collection]).filter((item) => !deleted.has(item.id));
  };
  // La sincronización sólo reconcilia versiones del mismo registro por ID.
  // Dos clientes con el mismo nombre pueden ser empresas distintas o fichas
  // con datos en conflicto; su posible fusión requiere revisión humana y un
  // registro reversible (ver docs/IDENTIDAD_UNICA_CLIENTE_SPEC.md).
  return {
    clients: liveRecords('clients'),
    interactions: localHistoryReset || remoteHistoryReset
      ? mergeRecords(
          localHistoryReset >= remoteHistoryReset ? local.interactions : [],
          remoteHistoryReset >= localHistoryReset ? remote.interactions : [],
        ).sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''))
      : mergeRecords(local.interactions, remote.interactions).sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')),
    tasks: liveRecords('tasks'),
    inbox: mergeRecords(local.inbox, remote.inbox, 'event_id')
      .filter((item) => !dismissed.has(item.event_id) && !OBSOLETE_PREVIEW_TYPES.has(item.message_type))
      .sort((a, b) => (b.occurred_at || '').localeCompare(a.occurred_at || '')),
    opportunities: liveRecords('opportunities'),
    sales: liveRecords('sales'),
    boardLists: liveRecords('boardLists'),
    boardCards: liveRecords('boardCards'),
    salesGoals: liveRecords('salesGoals'),
    businessUnits: liveRecords('businessUnits'),
    prospects: liveRecords('prospects'),
    prospectSearches: liveRecords('prospectSearches'),
    researchJobs: liveRecords('researchJobs'),
    prospectCampaigns: liveRecords('prospectCampaigns'),
    // 11/12: tableros de Tareas (como Trello) y sus listas. Las tarjetas son las tareas (data.tasks).
    boards: liveRecords('boards'),
    boardColumns: liveRecords('boardColumns'),
    ...(local.prospectFocus || remote.prospectFocus ? { prospectFocus: local.prospectFocus || remote.prospectFocus } : {}),
    ...(local.prospectSwitches || remote.prospectSwitches ? { prospectSwitches: { ...(remote.prospectSwitches || {}), ...(local.prospectSwitches || {}) } } : {}),
    deletedRecordIds,
    dismissedInboxEventIds,
    ignoredWhatsAppContacts: mergeRecords(local.ignoredWhatsAppContacts, remote.ignoredWhatsAppContacts, 'key'),
    planChecks: { ...(remote.planChecks || {}), ...(local.planChecks || {}) },
    commercialMasterVersion: local.commercialMasterVersion || remote.commercialMasterVersion || '',
    historyResetVersion: [localHistoryReset, remoteHistoryReset].sort().at(-1) || '',
    tasksClosedThrough: [local.tasksClosedThrough || '', remote.tasksClosedThrough || ''].sort().at(-1) || '',
    primaryChannel: local.primaryChannel || remote.primaryChannel || 'general',
    profileName: local.profileName || remote.profileName || '',
    // Publicidad de Mercado Libre (tablas pegadas por Felipe, una por cuenta): gana la pegada más reciente de cada cuenta.
    ...(local.mlAds || remote.mlAds ? { mlAds: newerByAccount(local.mlAds, remote.mlAds) } : {}),
    // Reglas de prospección editadas (solo las que difieren de las de fábrica): gana lo de este navegador.
    ...(local.outbox || remote.outbox ? { outbox: mergeOutbox(remote.outbox, local.outbox) } : {}),
    ...(local.derivationsDone || remote.derivationsDone ? { derivationsDone: [...new Set([...(remote.derivationsDone || []), ...(local.derivationsDone || [])])].slice(-300) } : {}),
    ...(local.doNotContact || remote.doNotContact ? { doNotContact: mergeBlocks(remote.doNotContact, local.doNotContact) } : {}),
    ...(local.prospectRules || remote.prospectRules ? { prospectRules: { ...(remote.prospectRules || {}), ...(local.prospectRules || {}) } } : {}),
    // Matriz de automatizaciones (solo lo que Felipe editó o agregó, por idea): gana lo de este navegador.
    // 28/11: rutina propia de cada persona (bloques que arma ella); gana la copia más nueva.
    ...(local.myRoutine || remote.myRoutine ? { myRoutine: String(local.myRoutine?.updatedAt || '') >= String(remote.myRoutine?.updatedAt || '') ? (local.myRoutine || remote.myRoutine) : remote.myRoutine } : {}),
    ...(local.automations || remote.automations ? { automations: Object.fromEntries(Object.entries({ ...(remote.automations || {}), ...(local.automations || {}) }).filter(([, row]) => row)) } : {}),
    ...(local.commissionFloor || remote.commissionFloor ? { commissionFloor: local.commissionFloor || remote.commissionFloor } : {}),
    // Nombres de los vendedores de Contabilium (IDVendedor → persona), los pone un administrador en Empresas → Sin mail.
    ...(local.contabiliumVendors || remote.contabiliumVendors ? { contabiliumVendors: { ...(remote.contabiliumVendors || {}), ...(local.contabiliumVendors || {}) } } : {}),
    // 3/12: clientes de Contabilium. Diferencias fiscales en las que la persona eligió «Dejar el de la app» (se juntan;
    // por empresa y campo gana este navegador).
    ...(local.contabiliumKept || remote.contabiliumKept ? { contabiliumKept: mergeKept(remote.contabiliumKept, local.contabiliumKept) } : {}),
    ...(local.weeklyTargets || remote.weeklyTargets ? { weeklyTargets: local.weeklyTargets || remote.weeklyTargets } : {}),
    ...(local.welcomeDismissed || remote.welcomeDismissed ? { welcomeDismissed: true } : {}),
    // Poliplast App: notificaciones leídas (se juntan las de todos los equipos de la persona; últimas 600).
    ...(local.notificationsRead || remote.notificationsRead ? { notificationsRead: [...new Set([...(remote.notificationsRead || []), ...(local.notificationsRead || [])])].slice(-600) } : {}),
    // 06/12: progreso de Academia → Mercado Libre (por lección gana la copia más nueva).
    ...(local.academiaMl || remote.academiaMl ? { academiaMl: mergeAcademiaMl(remote.academiaMl, local.academiaMl) } : {}),
    // 30/11: qué avisos recibe cada uno; gana lo de este navegador.
    ...(local.notificationPrefs || remote.notificationPrefs ? { notificationPrefs: local.notificationPrefs || remote.notificationPrefs } : {}),
    // Poliplast App: orden y tarjetas ocultas del Inicio de cada uno; gana el cambio más reciente.
    ...(local.homeLayout || remote.homeLayout ? { homeLayout: String(local.homeLayout?.updatedAt || '') >= String(remote.homeLayout?.updatedAt || '') ? local.homeLayout || remote.homeLayout : remote.homeLayout } : {}),
    // 06/12: «Mi menú» (pantallas y pestañas que cada uno oculta para sí); gana el cambio más reciente (compu y celular).
    ...(local.menuHidden || remote.menuHidden ? { menuHidden: mergeMenuHidden(local.menuHidden, remote.menuHidden) } : {}),
    mergeLogs: mergeRecords(local.mergeLogs, remote.mergeLogs),
    duplicateReviewDecisions: mergeRecords(local.duplicateReviewDecisions, remote.duplicateReviewDecisions),
    // Huellas de los archivos de prospectos ya importados (regla 7.3: avisar si se sube el mismo).
    ...(local.prospectImportLog || remote.prospectImportLog ? { prospectImportLog: mergeRecords(local.prospectImportLog, remote.prospectImportLog, 'hash') } : {}),
    // dailySignals lo escribe SOLO el cron (servidor): el navegador nunca lo
    // genera, asi que se conserva la version mas reciente en vez de
    // descartarla (antes este merge lo tiraba y el proximo guardado del
    // navegador lo borraba de la base).
    ...newerDailySignals(local.dailySignals, remote.dailySignals),
  };
}

function mergeKept(remote = {}, local = {}) {
  const result = {};
  for (const id of new Set([...Object.keys(remote || {}), ...Object.keys(local || {})])) result[id] = { ...(remote?.[id] || {}), ...(local?.[id] || {}) };
  return result;
}

function newerByAccount(local = {}, remote = {}) {
  const result = {};
  for (const key of new Set([...Object.keys(remote || {}), ...Object.keys(local || {})])) {
    const a = local?.[key];
    const b = remote?.[key];
    result[key] = !b || String(a?.savedAt || '') >= String(b?.savedAt || '') ? a : b;
  }
  return result;
}

function newerDailySignals(local, remote) {
  const localAt = String(local?.calculatedAt || '');
  const remoteAt = String(remote?.calculatedAt || '');
  const winner = localAt > remoteAt ? local : remote || local;
  return winner ? { dailySignals: winner } : {};
}

// Fusión manual de dos fichas de cliente (Sección 5 de
// docs/IDENTIDAD_UNICA_CLIENTE_SPEC.md). A diferencia de
// consolidateDuplicateClients (desactivada, ver Sección 1 del mismo
// documento), esto nunca corre solo: lo dispara un click humano desde la
// bandeja de "Posibles duplicados", y deja un mergeLog reversible con el
// snapshot completo de ambas fichas y de los registros que se reescribieron.
export function mergeClients(state = EMPTY_STATE, survivorId, mergedId, options = {}) {
  const clients = Array.isArray(state.clients) ? state.clients : [];
  const survivor = clients.find((item) => item.id === survivorId);
  const merged = clients.find((item) => item.id === mergedId);
  if (!survivor || !merged || survivor.id === merged.id) return state;

  const seenContact = new Set();
  const contacts = [
    ...(Array.isArray(survivor.contacts) ? survivor.contacts : []),
    ...(Array.isArray(merged.contacts) ? merged.contacts : []),
  ].filter((contact) => {
    const identity = String(contact.whatsappId || contact.phone || contact.email || contact.name || '').trim().toLocaleLowerCase('es-AR');
    if (!identity) return true;
    if (seenContact.has(identity)) return false;
    seenContact.add(identity);
    return true;
  });

  const stamp = new Date().toISOString();
  const survivorAfter = { ...survivor, ...(options.fieldOverrides || {}), contacts, updatedAt: stamp };

  const affected = {
    interactions: (state.interactions || []).filter((item) => item.clientId === mergedId).map((item) => item.id),
    tasks: (state.tasks || []).filter((item) => item.clientId === mergedId).map((item) => item.id),
    opportunities: (state.opportunities || []).filter((item) => item.clientId === mergedId).map((item) => item.id),
  };
  const rewire = (records = []) => records.map((record) => (record.clientId === mergedId ? { ...record, clientId: survivorId } : record));

  const mergeLogEntry = {
    id: crypto.randomUUID(),
    fecha: stamp,
    ejecutadoPor: options.actor || '',
    clienteSobrevivienteId: survivorId,
    clientesFusionadosIds: [mergedId],
    snapshotAntes: { survivor, merged },
    affectedRecordIds: affected,
    camposConflicto: options.conflictFields || [],
    deshecho: false,
  };

  const nextState = {
    ...state,
    clients: clients.filter((item) => item.id !== mergedId).map((item) => (item.id === survivorId ? survivorAfter : item)),
    interactions: rewire(state.interactions),
    tasks: rewire(state.tasks),
    opportunities: rewire(state.opportunities),
    mergeLogs: [...(state.mergeLogs || []), mergeLogEntry],
  };
  return recordDeletions(nextState, { clients: [mergedId] });
}

// Deshace una fusión mientras exista su mergeLog: restaura ambas fichas tal
// como estaban antes (snapshotAntes) y revierte el clientId sólo en los
// registros que la fusión efectivamente reescribió (affectedRecordIds), no
// en todo lo que hoy apunte al sobreviviente (que puede incluir cosas que ya
// le pertenecían antes de fusionar, o de otra fusión posterior).
// Una fusión se puede deshacer durante 7 días (pedido de Felipe, 16/10); después queda firme. El
// registro se conserva igual como historial.
export const MERGE_UNDO_DAYS = 7;
export function canUndoMerge(log = {}, now = new Date()) {
  if (!log || log.deshecho) return false;
  const when = new Date(log.fecha || log.createdAt || 0).getTime();
  return Number.isFinite(when) && when > 0 && now.getTime() - when <= MERGE_UNDO_DAYS * 86400000;
}
export function mergeUndoDaysLeft(log = {}, now = new Date()) {
  const when = new Date(log.fecha || log.createdAt || 0).getTime();
  return Math.max(0, Math.ceil((when + MERGE_UNDO_DAYS * 86400000 - now.getTime()) / 86400000));
}

export function undoClientMerge(state = EMPTY_STATE, mergeLogId, now = new Date()) {
  const logs = Array.isArray(state.mergeLogs) ? state.mergeLogs : [];
  const log = logs.find((entry) => entry.id === mergeLogId && !entry.deshecho);
  if (!log || !canUndoMerge(log, now)) return state;
  const { survivor, merged } = log.snapshotAntes;
  const affected = log.affectedRecordIds || {};
  const rewireBack = (records = [], ids = []) => {
    const idSet = new Set(ids);
    return records.map((record) => (idSet.has(record.id) ? { ...record, clientId: merged.id } : record));
  };
  const stamp = new Date().toISOString();
  const nextState = {
    ...state,
    clients: [...(state.clients || []).filter((item) => item.id !== survivor.id), survivor, merged],
    interactions: rewireBack(state.interactions, affected.interactions),
    tasks: rewireBack(state.tasks, affected.tasks),
    opportunities: rewireBack(state.opportunities, affected.opportunities),
    mergeLogs: logs.map((entry) => (entry.id === mergeLogId ? { ...entry, deshecho: true, deshechoEn: stamp } : entry)),
  };
  return restoreRecordId(nextState, 'clients', merged.id);
}

// Registra la decisión de revisión de un par de posibles duplicados
// (Sección 3.4/5 de docs/IDENTIDAD_UNICA_CLIENTE_SPEC.md): "no son
// duplicados" (permanente, el par nunca vuelve a aparecer aunque cambien
// las señales) o "postergar" (temporal, vuelve a aparecer si las señales
// que tenía el candidato al postergarlo cambian). `signalsAtDecision` guarda
// los `type` de las señales del candidato en el momento de decidir, para
// poder comparar después (ver duplicate-candidates.mjs).
export function recordDuplicateReviewDecision(state = EMPTY_STATE, pairId, decision, options = {}) {
  if (!pairId || !['not_duplicate', 'postponed'].includes(decision)) return state;
  const stamp = new Date().toISOString();
  const entry = {
    id: pairId,
    decision,
    decidedBy: options.actor || '',
    decidedAt: stamp,
    updatedAt: stamp,
    signalsAtDecision: options.signalsAtDecision || [],
  };
  const rest = (state.duplicateReviewDecisions || []).filter((item) => item.id !== pairId);
  return { ...state, duplicateReviewDecisions: [...rest, entry] };
}

// 2/12 (velocidad, OK de Felipe): el espacio de Felipe pesaba 4,1 MB y se sube entero con cada cambio. Dos cosas que
// solo ocupan lugar se sacan solas al abrir la app (reglas fijas, así un navegador con la copia vieja no las vuelve a
// subir: la fusión une, y lo que se borra a mano en la base volvería):
// - los registros de fusiones de clientes de más de 30 días (solo se pueden deshacer 7 días);
// - los «mensajes descartados» cuyo mensaje ya no existe en whatsapp_events (no pueden volver a aparecer).
// «Por revisar» (inbox) NO se toca: el mantenimiento diario del servidor lo lee para armar las tareas automáticas.
export const MERGE_LOG_KEEP_DAYS = 30;
export function pruneOldMergeLogs(state, now = new Date()) {
  const logs = Array.isArray(state?.mergeLogs) ? state.mergeLogs : [];
  if (!logs.length) return state;
  const limit = now.getTime() - MERGE_LOG_KEEP_DAYS * 86400000;
  const kept = logs.filter((log) => {
    const when = new Date(log?.fecha || log?.createdAt || 0).getTime();
    // Sin fecha legible no se borra: ante la duda, queda.
    return !Number.isFinite(when) || when <= 0 || when >= limit;
  });
  return kept.length === logs.length ? state : { ...state, mergeLogs: kept };
}

export const DISMISSED_PRUNE_ABOVE = 1000;
export const needsDismissedPrune = (state) => (state?.dismissedInboxEventIds || []).length > DISMISSED_PRUNE_ABOVE;
// knownEventIds: Set con los event_id de los mensajes entrantes que la cuenta todavía puede leer. Si viene vacío
// (lectura fallida o sin permiso) no se toca nada.
export function pruneDismissedInboxIds(state, knownEventIds) {
  if (!needsDismissedPrune(state) || !(knownEventIds instanceof Set) || !knownEventIds.size) return state;
  const ids = state.dismissedInboxEventIds;
  const kept = ids.filter((id) => knownEventIds.has(id));
  return kept.length === ids.length ? state : { ...state, dismissedInboxEventIds: kept };
}

export function workspaceStatesEqual(left = EMPTY_STATE, right = EMPTY_STATE) {
  return JSON.stringify(mergeWorkspaceState(EMPTY_STATE, left)) === JSON.stringify(mergeWorkspaceState(EMPTY_STATE, right));
}

// Colecciones que `data` (workspace_states.data, ver src/online.js) siempre
// debe traer como array - si alguna llega undefined, un objeto o un string
// por un bug de frontend, guardarla así en Supabase corrompe el estado
// silenciosamente (nadie se entera hasta que algo intenta leerla como array
// más adelante, típicamente en producción). No son todos los campos de
// EMPTY_STATE: los que son objetos a propósito (deletedRecordIds,
// planChecks) o strings (primaryChannel, profileName, etc.) no aplican acá.
const ARRAY_FIELDS = ['clients', 'interactions', 'tasks', 'inbox', 'opportunities', 'sales', 'dismissedInboxEventIds', 'ignoredWhatsAppContacts', 'boardLists', 'boardCards', 'salesGoals', 'businessUnits', 'mergeLogs', 'duplicateReviewDecisions', 'prospects', 'prospectSearches', 'researchJobs', 'prospectCampaigns', 'boards', 'boardColumns'];

// Red de seguridad, no un modelo de datos nuevo: solo confirma la forma
// mínima esperada antes de persistir, sin tocar el contenido de cada campo
// (eso ya lo validan a mano las pantallas que producen `data`). Un dato bien
// formado (el caso normal) siempre pasa esto sin cambios de comportamiento;
// solo corta el guardado cuando algo claramente no tiene la forma de un
// workspace state (undefined, un string, un objeto en vez de array, un
// cliente sin id/company). Usada por saveOnlineState (src/online.js) antes
// de mandar cualquier cosa a Supabase.
export function validateWorkspaceStateShape(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new Error('Estado de workspace inválido: se esperaba un objeto con clients, tasks, interactions, etc.');
  }
  for (const field of ARRAY_FIELDS) {
    if (field in data && !Array.isArray(data[field])) {
      throw new Error(`Estado de workspace inválido: "${field}" debería ser un array y llegó ${data[field] === null ? 'null' : typeof data[field]}.`);
    }
  }
  if (Array.isArray(data.clients)) {
    data.clients.forEach((client, index) => {
      if (!client || typeof client !== 'object' || Array.isArray(client)) {
        throw new Error(`Estado de workspace inválido: clients[${index}] no es un objeto de cliente.`);
      }
      if (!client.id) {
        throw new Error(`Estado de workspace inválido: clients[${index}] no tiene "id".`);
      }
      if (!client.company) {
        throw new Error(`Estado de workspace inválido: clients[${index}] (id "${client.id}") no tiene "company".`);
      }
    });
  }
  return data;
}
