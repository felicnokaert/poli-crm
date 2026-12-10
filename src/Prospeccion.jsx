import { Pager, usePaged } from "./Pager.jsx";
import { PROSPECT_GROUPS } from "./screen-tabs.mjs";
import { signatureFor } from './mail-signature.mjs';
import { ProspectRulesPanel } from './ProspectRulesPanel.jsx';
import QuickReplies from './QuickReplies.jsx';
import { normalizeRules } from './prospect-rules.mjs';
import { radiusForPopulation } from './prospect-radius.mjs';
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { FileUp, Plus, Search } from 'lucide-react';
import {
  PROSPECT_FAMILIES,
  PROSPECT_STATES,
  blankProspect,
  familyConfig,
  isCompetitor,
} from './prospect-model.mjs';
import { createMatcher, matchProspect, matchSignature } from './prospect-dedupe.mjs';
import { recordDeletions, restoreRecordId } from './workspace.mjs';
import { buildQueue } from './prospect-queue.mjs';
import { DailyQueues } from './DailyQueues.jsx';
import { applyResearch, companyFromTitle } from './prospect-research-apply.mjs';
import { markProspect } from './prospect-convert.mjs';
import { remoteLabel } from './prospect-requests.mjs';
import { buildImportPlan, parseProspectsText, applyImportPlan, importFingerprint } from './prospect-import.mjs';
import { AI_TOOLS, RESEARCH_COOLDOWN_DAYS, RESEARCH_MINUTES, buildResearchPrompt, exclusionNames } from './prospect-playbook.mjs';
import { readFileSmart } from './text-decode.mjs';
import { applyEnrichment } from './prospect-enrich-apply.mjs';
import { DAILY_TARGET, currentFocus, scopeDescription, zoneStatus } from './prospect-plan.mjs';

import { DoNotContactPanel } from './DoNotContactPanel.jsx';
import { ProspectCleanup } from './ProspectCleanup.jsx';
import { ProspectCalls } from './ProspectCalls.jsx';
import { noteCall } from './prospect-calls.mjs';
import { discardMany, keepMany } from './prospect-cleanup.mjs';
import { addBlock, blockedBy, filterAllowed } from './do-not-contact.mjs';
import { useBillingCustomers } from './hooks/useBillingCustomers.js';
import { OutboxPanel } from './OutboxPanel.jsx';
import { queueSequence, guardOutbox, applyReplies } from './mail-sequence.mjs';
import { ProspectRow, downloadCsv, ProspectSheet, addToScope, ProspectDetail, ProspectQueue, SearchHistory, searchSummary } from './ProspectParts.jsx';
import { arToday } from './ar-date.mjs';
import { ProspectCampaigns } from './ProspectCampaigns.jsx';
import { campaignMessage } from './prospect-campaigns.mjs';

// 1/12: Hoy (clientes y prospectos para contactar), Prospectos (la lista, buscar y limpiar),
// Mensajes (respuestas rápidas y mails) y Ajustes (reglas y no contactar).
// 03/12: pestañas en src/screen-tabs.mjs (también las usa «Qué ve»).
export { PROSPECT_GROUPS };
export function groupOfTab(tab) {
  return PROSPECT_GROUPS.find((group) => group.tabs.some(([key]) => key === tab)) || PROSPECT_GROUPS[0];
}

export { searchSummary } from './ProspectParts.jsx';

const DAILY_LIST_SIZE = 40;
const EMPTY = [];

const LIST_PAGE = 100;

// Comparador incremental compartido: sobrevive a salir y volver a Prospección, y al marcar "Contactado"
// (se suma una empresa) solo compara esa en vez de toda la cartera (19/10).
const sharedMatcher = createMatcher();

function ProspeccionBase({ data, setData, userEmail, onOpenClient, session, cities: citiesProp, provinces: provincesProp, requests, supabase }) {
  const prospects = Array.isArray(data.prospects) ? data.prospects : EMPTY;
  const blockList = Array.isArray(data.doNotContact) ? data.doNotContact : EMPTY;
  const outbox = guardOutbox(Array.isArray(data.outbox) ? data.outbox : EMPTY, blockList);
  const senderName = signatureFor(userEmail); // la firma elegida en Bandeja de salida (o el nombre del mail)
  const armMails = (records) => {
    let list = outbox; let added = 0; const reasons = [];
    for (const record of records) { const result = queueSequence(list, record, { sender: senderName, blocked: blockList, by: userEmail }); list = result.outbox; added += result.added; if (!result.added && result.reason) reasons.push(`${record.company || 'prospecto'}: ${result.reason}`); }
    if (added) setData((current) => ({ ...current, outbox: list }));
    return added ? `Se armaron ${added / 3} secuencia(s) de 3 mails en borrador.${reasons.length ? ` No se armaron: ${reasons.slice(0, 3).join('; ')}.` : ''}` : `No se armó ninguna: ${reasons.slice(0, 3).join('; ') || 'nada para armar'}.`;
  };
  const applyGmailReplies = (replies) => {
    const result = applyReplies(outbox, blockList, replies, { by: userEmail });
    setData((current) => ({ ...current, outbox: result.outbox, doNotContact: result.doNotContact }));
    return result.lines;
  };
  // «Otro contacto» (compras@, administración@…): se suma a la ficha del prospecto y se arma su secuencia de 3 mails.
  const addOtherContact = (item, email) => {
    const address = String(email || '').trim().toLowerCase();
    const base = prospects.find((prospect) => prospect.id === item.prospectId);
    if (!base) return 'No encontré la ficha del prospecto.';
    const known = [base.email, ...(base.extraEmails || [])].map((x) => String(x || '').toLowerCase());
    if (!known.includes(address)) setData((current) => ({ ...current, prospects: (current.prospects || []).map((prospect) => (prospect.id === base.id ? { ...prospect, extraEmails: [...(prospect.extraEmails || []), address] } : prospect)) }));
    return armMails([{ ...base, id: `${base.id}:c:${address}`, email: address }]);
  };
  // Campañas (10/12): segmentos de prospección masiva. Se guardan en el espacio de cada persona (data.prospectCampaigns).
  const campaigns = Array.isArray(data.prospectCampaigns) ? data.prospectCampaigns : EMPTY;
  const saveCampaign = (campaign) => setData((current) => {
    const list = Array.isArray(current.prospectCampaigns) ? current.prospectCampaigns : [];
    const next = { ...campaign, updatedAt: new Date().toISOString() };
    return { ...current, prospectCampaigns: list.some((item) => item.id === next.id) ? list.map((item) => (item.id === next.id ? next : item)) : [...list, next] };
  });
  const deleteCampaign = (id) => setData((current) => recordDeletions({ ...current, prospectCampaigns: (current.prospectCampaigns || []).filter((item) => item.id !== id) }, { prospectCampaigns: [id] }));
  const armCampaignMails = (campaign, records) => {
    let list = outbox; let added = 0; const reasons = [];
    for (const record of records) {
      const message = campaignMessage(campaign, record, senderName);
      const result = queueSequence(list, record, { sender: senderName, blocked: blockList, by: userEmail, first: { subject: message.subject, body: message.body } });
      list = result.outbox; added += result.added;
      if (!result.added && result.reason) reasons.push(`${record.company || 'prospecto'}: ${result.reason}`);
    }
    if (added) setData((current) => ({ ...current, outbox: list }));
    return added ? `Se armaron ${added / 3} secuencia(s) de 3 mails en borrador (Mensajes → Bandeja de salida).${reasons.length ? ` No se armaron: ${reasons.slice(0, 3).join('; ')}.` : ''}` : `No se armó ninguna: ${reasons.slice(0, 3).join('; ') || 'nada para armar'}.`;
  };
  const blockRecord = (record, reason = 'Marcado desde Prospección') => setData((current) => ({ ...current, doNotContact: addBlock(current.doNotContact, record, { reason, by: userEmail }).list }));
  const billingCustomers = useBillingCustomers(supabase);
  const clients = Array.isArray(data.clients) ? data.clients : EMPTY;
  const switches = data.prospectSwitches || {};
  const [tab, setTab] = useState(supabase ? 'hoy' : 'prospectos'); // sin cuenta en línea no hay facturación: entra directo a la lista
  const [familyFilter, setFamilyFilter] = useState('Todas');
  const [stateFilter, setStateFilter] = useState('Todos');
  const [dailyList, setDailyList] = useState(null);
  const [listView, setListView] = useState('cola');
  const [searchFilter, setSearchFilter] = useState(null);
  const [detailId, setDetailId] = useState(null);
  const [skipped, setSkipped] = useState([]);
  const [research, setResearch] = useState({ family: '', scope: 'todo el país', count: 20, notes: '' });
  const [importJobId, setImportJobId] = useState(null);
  const [jobText, setJobText] = useState({});
  const researchJobs = Array.isArray(data.researchJobs) ? data.researchJobs : EMPTY;
  const [message, setMessage] = useState('');
  const [siteBatch, setSiteBatch] = useState(null); // lectura de sitios en lote: { done, total, found } mientras corre
  const stopSites = useRef(false);
  // Último clic deshacible (marcar o eliminar): un error de dedo no saca a nadie de la cola para siempre.
  const [undo, setUndo] = useState(null);
  const [importText, setImportText] = useState('');
  const [importPlan, setImportPlan] = useState(null);
  const [includePossible, setIncludePossible] = useState([]);
  const [form, setForm] = useState(null);
  const [cities, setCities] = useState(citiesProp || []);
  const [provinces, setProvinces] = useState(provincesProp || {});
  const focus = useMemo(() => currentFocus(new Date(), switches, data.prospectFocus), [switches, data.prospectFocus]);
  const [planFamily, setPlanFamily] = useState(focus.family);
  const [zone, setZone] = useState(null);
  const [provSel, setProvSel] = useState('');
  const [rubrosText, setRubrosText] = useState('');
  const [searching, setSearching] = useState(false);
  const [web, setWeb] = useState({ running: false, log: [], summary: '' });
  // Google Maps solo aparece si el servidor lo tiene activado (apagado por defecto).
  const [sources, setSources] = useState(['OpenStreetMap']);
  const [source, setSource] = useState('OpenStreetMap');
  useEffect(() => {
    if (!session?.access_token || typeof fetch !== 'function') return;
    fetch('/api/prospeccion', { method: 'POST', headers: { Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'sources' }) })
      .then((response) => response.json())
      .then((payload) => { if (Array.isArray(payload?.sources) && payload.sources.includes('OpenStreetMap')) setSources(payload.sources); })
      .catch(() => {});
  }, [session?.access_token]);
  const searches = Array.isArray(data.prospectSearches) ? data.prospectSearches : EMPTY;

  useEffect(() => {
    if (citiesProp || typeof fetch !== 'function') return undefined;
    let cancelled = false;
    Promise.all([
      fetch('/mapa/data/ciudades.json').then((response) => response.json()),
      fetch('/mapa/data/zonas.json').then((response) => response.json()),
    ]).then(([citiesFile, zonesFile]) => {
      if (cancelled) return;
      setCities(citiesFile.ciudades || []);
      setProvinces(Object.fromEntries((zonesFile.provincias || []).map((item) => [item.cod, item.nombre])));
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [citiesProp]);

  useEffect(() => {
    setRubrosText((familyConfig(planFamily)?.rubros || []).join(', '));
    setZone(null);
  }, [planFamily]);

  const today = arToday();
  // Zonas sugeridas por déficit de cobertura (habitantes por cliente/prospecto de la
  // familia); si la familia todavía no tiene datos, por población.
  const provinceCities = useMemo(() => (provSel ? cities.filter((item) => item.prov === provSel).sort((a, b) => b.pob - a.pob) : []), [provSel, cities]);
  const loadedToday = prospects.filter((item) => String(item.createdAt || '').slice(0, 10) === today && item.family === planFamily).length;

  // Comparar contra toda la cartera es pesado (cientos de prospectos x miles de empresas): solo se
  // rehace cuando cambia un dato que se compara, no al clasificar (19/10: tardaba al tocar un botón).
  const matchKey = useMemo(() => matchSignature(prospects, clients), [prospects, clients]);
  const checks = useMemo(
    () => sharedMatcher(prospects, clients),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [matchKey],
  );

  const visible = prospects.filter((item) => (familyFilter === 'Todas' || item.family === familyFilter) && (stateFilter === 'Todos' || item.state === stateFilter));
  // 3/11 (Felipe: «tengo como 500 prospectos, no me aparece la opción de mandarles mail»): cuántos tienen mail y armar sus 3 mails de a tandas de 100.
  const validMail = (item) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(item.email || '').trim());
  const inOutbox = new Set(outbox.filter((item) => item.state !== 'borrado').map((item) => item.prospectId));
  const withMail = visible.filter(validMail);
  // Sitios por leer: con web, sin mail, que no sean competidores y que todavía no se hayan leído (siteReadAt).
  const readable = visible.filter((item) => item.website && !validMail(item) && !item.competitor && !item.siteReadAt);
  const mailable = withMail.filter((item) => !inOutbox.has(item.id) && !blockedBy({ email: item.email, company: item.company }, blockList));

  function addProspects(rows, source) {
    const now = new Date().toISOString();
    const made = rows.map((row) => blankProspect({
      ...row,
      family: row.family && familyConfig(row.family) ? row.family : (familyFilter !== 'Todas' ? familyFilter : row.family || ''),
      source: row.source || source,
      competitor: isCompetitor(row.company),
    }, { id: crypto.randomUUID(), now }));
    setData((current) => ({ ...current, prospects: [...(Array.isArray(current.prospects) ? current.prospects : []), ...made] }));
    return made.length;
  }

  function submitForm(event) {
    event.preventDefault();
    if (!form.company.trim()) return;
    addProspects([{ ...form, company: form.company.trim() }], 'Carga manual');
    setForm(null);
    setMessage('Prospecto cargado.');
  }

  // Paso 1: leer la lista y mostrar la vista previa (todavía no se guarda nada).
  function analyzeImport(text, jobId = null, fileName = '') {
    setImportJobId(jobId);
    setIncludePossible([]);
    const { rows, ignored, cellErrors = [], error } = parseProspectsText(text);
    if (error) { setMessage(error); setImportPlan(null); return; }
    // Huella del archivo (regla 7.3): si ya se importó, se avisa; igual se puede revisar, y lo que ya
    // existe no se toca.
    const fingerprint = importFingerprint(text);
    const repeated = (data.prospectImportLog || []).find((item) => item.hash === fingerprint) || null;
    setImportPlan({ ...buildImportPlan(rows, clients, prospects), ignored, cellErrors, fingerprint, fileName, repeated });
    setMessage('');
  }

  async function importFile(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try { analyzeImport(await readFileSmart(file), null, file.name); } catch { setMessage('No se pudo leer el archivo. Probá guardarlo como CSV o pegá las filas.'); }
  }

  // Paso 2: confirmar. Entran las nuevas y solo los posibles duplicados que se eligieron; a los que ya
  // existen se les completan los campos vacíos (nunca se pisa uno con valor ni el estado/notas/marcas).
  function confirmImport() {
    if (!importPlan) return;
    const job = researchJobs.find((item) => item.id === importJobId);
    const now = new Date().toISOString();
    const plan = job
      ? { ...importPlan, toImport: importPlan.toImport.map((item) => ({ ...item, family: item.family || job.family, researchJobId: job.id, source: 'Investigación IA' })), possibles: importPlan.possibles.map((item) => ({ ...item, family: item.family || job.family, researchJobId: job.id, source: 'Investigación IA' })) }
      : importPlan;
    const result = applyImportPlan(prospects, plan, { includePossibleIds: includePossible, now });
    const logEntry = { hash: importPlan.fingerprint, name: importPlan.fileName || (job ? `Investigación ${job.family || ''}`.trim() : 'Lista pegada'), rows: importPlan.counts.total, created: result.created, updated: result.updated, createdAt: now, updatedAt: now };
    setData((current) => {
      const applied = applyImportPlan(Array.isArray(current.prospects) ? current.prospects : [], plan, { includePossibleIds: includePossible, now });
      return {
        ...current,
        prospects: applied.prospects,
        prospectImportLog: [...(current.prospectImportLog || []).filter((item) => item.hash !== logEntry.hash), logEntry],
        researchJobs: job ? (current.researchJobs || []).map((item) => (item.id === job.id ? { ...item, status: 'Importada', importedCount: applied.created, updatedAt: now } : item)) : current.researchJobs,
      };
    });
    const skipped = importPlan.counts.existentes + importPlan.counts.posibles - includePossible.length;
    setMessage(`Se importaron ${result.created} prospectos como "No contactado"${result.updated ? ` y se completaron datos vacíos de ${result.updated} que ya estaban` : ''}.${skipped ? ` Se omitieron ${skipped} que ya existían o eran posibles duplicados.` : ''}`);
    setImportPlan(null);
    setIncludePossible([]);
    setImportText('');
    if (job) setJobText((current) => ({ ...current, [job.id]: '' }));
    setImportJobId(null);
  }

  // Limpieza (12/11): descartar o dejar varios a la vez, con un solo «Deshacer».
  function discardProspects(ids, outcome) {
    const before = prospects.filter((item) => ids.includes(item.id));
    if (!before.length) return;
    setData((current) => discardMany(current, ids, { outcome, user: userEmail }).state);
    setUndo({
      id: crypto.randomUUID(),
      text: `${before.length === 1 ? before[0].company : `${before.length} prospectos`}: descartado${before.length === 1 ? '' : 's'} (${outcome}).`,
      apply: (current) => ({ ...current, prospects: (current.prospects || []).map((item) => before.find((old) => old.id === item.id) || item) }),
    });
  }
  // Orden de llamada (12/11): una llamada anotada en un toque. «Hablé» y «No le sirve» reusan mark (conversión a Empresa, tarea de seguimiento y Deshacer).
  function recordCallResult(id, result, extra = {}) {
    setData((current) => noteCall(current, id, result, { user: userEmail, email: extra.email }));
    if (result === 'hablamos') mark(id, 'Contactado', 'Llamada');
    else if (result === 'sin-interes') mark(id, 'Sin interés', extra.outcome || 'No le interesa');
  }
  function keepProspects(ids) {
    setData((current) => keepMany(current, ids));
  }

  function mark(prospectId, nextState, outcome) {
    const before = prospects.find((item) => item.id === prospectId);
    if (!before) return;
    const beforeClients = clients;
    const newClientId = crypto.randomUUID();
    let summary = '';
    let followUpTaskId = '';
    const taskId = crypto.randomUUID();
    setData((current) => {
      const { state, result, followUpTaskId: createdTask } = markProspect(current, prospectId, nextState, { outcome, user: userEmail, newClientId, taskId });
      summary = result;
      followUpTaskId = createdTask || '';
      return state;
    });
    queueMicrotask(() => {
      const extra = (summary === 'convertido' ? ' Pasó a Empresas.' : summary === 'vinculado' ? ' Ya existía en Empresas: se vinculó.' : '') + (followUpTaskId ? ' Te dejé una tarea para retomarlo en 2 días hábiles.' : '');
      setUndo({
        id: crypto.randomUUID(),
        text: `${before.company}: ${nextState}.${extra}`,
        apply: (current) => {
          const now = (current.prospects || []).find((item) => item.id === prospectId);
          let next = { ...current, prospects: (current.prospects || []).map((item) => (item.id === prospectId ? before : item)) };
          if (followUpTaskId) next = recordDeletions({ ...next, tasks: (next.tasks || []).filter((task) => task.id !== followUpTaskId) }, { tasks: [followUpTaskId] });
          const linked = now?.linkedClientId || '';
          if (linked && linked !== (before.linkedClientId || '')) {
            if (linked === newClientId) next = recordDeletions({ ...next, clients: (next.clients || []).filter((item) => item.id !== newClientId) }, { clients: [newClientId] });
            else {
              const original = beforeClients.find((item) => item.id === linked);
              if (original) next = { ...next, clients: (next.clients || []).map((item) => (item.id === linked ? original : item)) };
            }
          }
          return next;
        },
      });
    });
  }

  function runUndo() {
    if (!undo) return;
    setData((current) => undo.apply(current));
    setUndo(null);
    setMessage('Listo, se deshizo.');
  }

  // Una búsqueda en el mapa para una zona. La usan la búsqueda de a una ciudad y las campañas (muchas zonas seguidas).
  // Devuelve { ok, found, error, text } y deja todo guardado (prospectos nuevos y el registro de la búsqueda).
  const knownRef = useRef(new Set());
  knownRef.current = new Set([...knownRef.current, ...prospects.flatMap((item) => [item.osmId, item.googleId]).filter(Boolean)]);
  async function searchZone({ zone: place, family, rubros, source: from = source, campaignId = '' }) {
    if (!place || !session?.access_token) return { ok: false, found: 0, error: 'Sin sesión.' };
    const startedAt = Date.now();
    const base = { id: crypto.randomUUID(), family, zoneId: place.id, zoneName: place.nombre, province: provinces[place.prov] || '', date: arToday(), source: from, rubros, ...(campaignId ? { campaignId } : {}) };
    const logSearch = (entry) => setData((current) => ({ ...current, prospectSearches: [...(Array.isArray(current.prospectSearches) ? current.prospectSearches : []), { ...base, createdAt: new Date().toISOString(), ...entry }] }));
    try {
      const response = await fetch('/api/prospeccion', {
        method: 'POST',
        headers: { Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ lat: place.lat, lon: place.lon, population: place.pob, radiusKm: radiusForPopulation(place.pob, normalizeRules(data.prospectRules)), source: from, zoneName: place.nombre, province: provinces[place.prov] || '', family, rubros }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        const reason = payload.error || 'No se pudo hacer la búsqueda.';
        logSearch({ status: 'error', failed: true, found: 0, error: reason, ms: payload.ms ?? Date.now() - startedAt });
        return { ok: false, found: 0, error: reason, text: `${place.nombre}: ${reason}` };
      }
      const known = knownRef.current;
      const results = payload.results || [];
      const fresh = results.filter((item) => !known.has(item.osmId || item.googleId));
      const now = new Date().toISOString();
      const made = fresh.map((row) => blankProspect({ ...row, searchId: base.id, ...(campaignId ? { campaignId } : {}), competitor: isCompetitor(row.company) }, { id: crypto.randomUUID(), now }));
      for (const item of made) { if (item.osmId) known.add(item.osmId); if (item.googleId) known.add(item.googleId); }
      const inCrm = made.filter((item) => matchProspect(item, clients).status === 'Ya en el CRM').length;
      const stats = payload.stats || { returned: results.length, withPhone: results.filter((item) => item.phone).length, withWebsite: results.filter((item) => item.website).length };
      const ms = payload.ms ?? Date.now() - startedAt;
      setData((current) => ({
        ...current,
        prospects: [...(Array.isArray(current.prospects) ? current.prospects : []), ...made],
        prospectSearches: [...(Array.isArray(current.prospectSearches) ? current.prospectSearches : []), {
          ...base, createdAt: now, status: 'ok', found: made.length, returned: stats.returned, withPhone: stats.withPhone, withWebsite: stats.withWebsite,
          fresh: made.length, repeated: results.length - made.length, inCrm, ms, attempts: payload.attempts || 1, endpoint: payload.endpoint || '', radiusKm: payload.radiusKm ?? null, truncated: Boolean(payload.truncated),
        }],
      }));
      readMailsFromSites(made);
      const text = searchSummary({ source: from, zoneName: place.nombre, returned: stats.returned, withPhone: stats.withPhone, withWebsite: stats.withWebsite, fresh: made.length, repeated: results.length - made.length, inCrm, ms, truncated: payload.truncated }) + (payload.warning ? ` ${payload.warning}` : '');
      return { ok: true, found: made.length, error: '', text };
    } catch (error) {
      const reason = 'No se pudo hacer la búsqueda. Revisá tu conexión y probá de nuevo.';
      logSearch({ status: 'error', failed: true, found: 0, error: reason, ms: Date.now() - startedAt });
      return { ok: false, found: 0, error: reason, text: `${place.nombre}: ${error?.message && !/fetch|network/i.test(error.message) ? error.message : reason}` };
    }
  }

  async function runSearch() {
    if (!zone || !session?.access_token) return;
    const rubros = rubrosText.split(',').map((item) => item.trim()).filter(Boolean);
    if (!rubros.length) { setMessage('Elegí al menos un rubro para buscar.'); return; }
    setSearching(true);
    setMessage('');
    try {
      const result = await searchZone({ zone, family: planFamily, rubros, source });
      setMessage(result.text || '');
    } finally {
      setSearching(false);
    }
  }

  async function api(body) {
    const response = await fetch('/api/prospeccion', {
      method: 'POST',
      headers: { Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const payload = await response.json().catch(() => ({}));
    return { ok: response.ok && payload.ok !== false, payload };
  }

  async function researchProspect(prospect) {
    if (!session?.access_token) return 'Iniciá sesión para investigar.';
    try {
      const rubros = prospect.rubro ? [prospect.rubro] : [];
      const { ok, payload } = await api({ action: 'research', website: prospect.website, family: prospect.family || planFamily, rubros });
      if (!ok) return payload.error || 'No se pudo leer el sitio web.';
      const outcome = applyResearch(prospect, payload);
      setData((current) => ({ ...current, prospects: (current.prospects || []).map((item) => (item.id === prospect.id ? applyResearch(item, payload).prospect : item)) }));
      return `${prospect.company}: ${payload.label} (${payload.score}/100).${outcome.added.length ? ` Agregado: ${outcome.added.join(', ')}.` : ''}`;
    } catch {
      return 'No se pudo conectar para investigar. Probá de nuevo.';
    }
  }

  // Investigación en la app: busca páginas del rubro y la zona, lee cada sitio y
  // carga solo las que encajan, mostrando el razonamiento de cada una.
  async function runWebResearch() {
    if (!zone || !session?.access_token) return;
    const rubros = rubrosText.split(',').map((item) => item.trim()).filter(Boolean);
    if (!rubros.length) { setMessage('Elegí al menos un rubro para investigar.'); return; }
    const provinceName = provinces[zone.prov] || '';
    const searchId = crypto.randomUUID();
    setWeb({ running: true, log: [], summary: 'Buscando páginas de empresas en la web…' });
    try {
      const found = await api({ action: 'discover', rubros, city: zone.nombre, province: provinceName, family: planFamily });
      if (!found.ok) { setWeb({ running: false, log: [], summary: found.payload.error || 'No se pudo buscar en la web.' }); return; }
      const knownHosts = new Set([...prospects, ...clients].map((item) => String(item.website || '').toLowerCase().replace(/^https?:\/\/(www\.)?/, '').split('/')[0]).filter(Boolean));
      const candidates = (found.payload.candidates || []).filter((item) => !knownHosts.has(item.host)).slice(0, 10);
      if (!candidates.length) {
        const detail = (found.payload.engines || []).length ? ` Detalle: ${found.payload.engines.join(' · ')}.` : '';
        setWeb({ running: false, log: [], summary: (found.payload.rawResults ? `Los buscadores devolvieron ${found.payload.rawResults} resultados, pero ninguna empresa nueva con sitio propio (el resto eran redes, directorios o empresas que ya tenés). Probá con otros rubros.` : 'Los buscadores web no devolvieron resultados (pueden estar bloqueando consultas automáticas). Probá más tarde o usá la búsqueda en OpenStreetMap.') + detail });
        return;
      }
      const log = [];
      let added = 0;
      for (let index = 0; index < candidates.length; index += 1) {
        const candidate = candidates[index];
        setWeb({ running: true, log: [...log], summary: `Leyendo sitio ${index + 1} de ${candidates.length}: ${candidate.host}` });
        const { ok, payload } = await api({ action: 'research', website: candidate.website, family: planFamily, rubros });
        if (!ok) { log.push({ host: candidate.host, title: candidate.title, status: 'No se pudo leer', reasoning: [payload.error || 'El sitio no respondió.'] }); continue; }
        const company = companyFromTitle(candidate.title, candidate.host);
        if (payload.score >= 30 && !payload.blockedByRobots) {
          const now = new Date().toISOString();
          const base = blankProspect({ company, family: planFamily, rubro: rubros[0], city: zone.nombre, province: provinceName, website: payload.website || candidate.website, source: 'Investigación en la app', searchId, competitor: isCompetitor(company) }, { id: crypto.randomUUID(), now });
          const made = applyResearch(base, payload, now).prospect;
          setData((current) => ({ ...current, prospects: [...(Array.isArray(current.prospects) ? current.prospects : []), made] }));
          added += 1;
          log.push({ host: candidate.host, title: company, status: `Cargada · ${payload.label} ${payload.score}/100`, reasoning: payload.reasoning });
        } else {
          log.push({ host: candidate.host, title: companyFromTitle(candidate.title, candidate.host), status: `Descartada · ${payload.label} ${payload.score}/100`, reasoning: payload.reasoning });
        }
      }
      const now = new Date().toISOString();
      setData((current) => ({ ...current, prospectSearches: [...(Array.isArray(current.prospectSearches) ? current.prospectSearches : []), { id: searchId, family: planFamily, zoneId: zone.id, zoneName: zone.nombre, province: provinceName, date: now.slice(0, 10), source: 'Investigación en la app', rubros, status: 'ok', found: added, returned: candidates.length, fresh: added, createdAt: now }] }));
      setWeb({ running: false, log, summary: `Investigación terminada en ${zone.nombre}: leí ${candidates.length} sitios y cargué ${added} que encajan.` });
    } catch {
      setWeb({ running: false, log: [], summary: 'Se cortó la investigación. Revisá tu conexión y probá de nuevo.' });
    }
  }

  function closeZone() {
    if (!zone) return;
    const now = new Date().toISOString();
    setData((current) => ({
      ...current,
      prospectSearches: [...(Array.isArray(current.prospectSearches) ? current.prospectSearches : []), {
        id: crypto.randomUUID(), family: planFamily, zoneId: zone.id, zoneName: zone.nombre, province: provinces[zone.prov] || '',
        date: now.slice(0, 10), found: 0, exhausted: true, source: 'Manual', createdAt: now,
      }],
    }));
    setMessage(`${zone.nombre} quedó como "agotada por ahora" para ${planFamily}: se vuelve a ofrecer en 60 días.`);
    setZone(null);
  }

  function prepareResearch() {
    const family = research.family || planFamily;
    if (!family) return;
    const now = new Date().toISOString();
    const exclusions = exclusionNames(clients, prospects);
    const job = {
      id: crypto.randomUUID(), family, scope: research.scope.trim() || 'todo el país', count: Number(research.count) || 20, notes: research.notes, status: 'Preparada', createdAt: now, updatedAt: now,
      prompt: buildResearchPrompt({ family, scope: research.scope.trim() || 'todo el país', count: Number(research.count) || 20, exclusions, notes: research.notes }),
    };
    setData((current) => ({ ...current, researchJobs: [...(Array.isArray(current.researchJobs) ? current.researchJobs : []), job] }));
    setMessage(`Pedido de investigación listo para ${family}. Copialo y lanzalo en la IA que prefieras (abajo).`);
  }

  // Deja el pedido para que Claude lo investigue en la web (sin costo de API) y devuelva la tabla.
  async function requestFromClaude() {
    const family = research.family || planFamily;
    if (!family || !requests) return;
    const now = new Date().toISOString();
    const scope = research.scope.trim() || 'todo el país';
    const count = Number(research.count) || 20;
    const job = {
      id: crypto.randomUUID(), family, scope, count, notes: research.notes, status: 'Pedida: esperando a Claude', remote: true, createdAt: now, updatedAt: now,
      prompt: buildResearchPrompt({ family, scope, count, exclusions: exclusionNames(clients, prospects), notes: research.notes }),
    };
    try {
      await requests.create(job, userEmail);
      setData((current) => ({ ...current, researchJobs: [...(Array.isArray(current.researchJobs) ? current.researchJobs : []), job] }));
      setMessage(`Pedido enviado para ${family}. Para que Claude lo investigue, abrí tu sesión de Claude y decile: "procesá los pedidos de Prospección". El resultado aparece acá.`);
    } catch {
      setMessage('No se pudo enviar el pedido. Probá de nuevo o usá "Preparar investigación" para hacerlo a mano.');
    }
  }

  // 26/11 (Felipe: «que busque y devuelva la lista, no un prompt»): la IA busca en la web desde el servidor y la tabla
  // se revisa con el importador de siempre (vista previa antes de cargar). Cuesta ~US$ 0,15-0,30 por búsqueda (Sonnet 5.5); hay tope diario.
  // 26/11 (Felipe): la búsqueda con IA queda en pausa; cada uno usa el pedido en la IA que prefiera. Para prenderla: true.
  const PROSPECT_AI_UI = false;
  const [aiSearching, setAiSearching] = useState(false);
  async function searchWithAi() {
    const family = research.family || planFamily;
    if (!family || !session?.access_token || aiSearching) return;
    const now = new Date().toISOString();
    const scope = research.scope.trim() || 'todo el país';
    const count = Math.min(Number(research.count) || 10, 10);
    const job = {
      id: crypto.randomUUID(), family, scope, count, notes: research.notes, status: 'Buscando con IA…', ai: true, createdAt: now, updatedAt: now,
      prompt: buildResearchPrompt({ family, scope, count, exclusions: exclusionNames(clients, prospects), notes: research.notes }),
    };
    setData((current) => ({ ...current, researchJobs: [...(Array.isArray(current.researchJobs) ? current.researchJobs : []), job] }));
    setAiSearching(true);
    setMessage(`La IA está buscando ${family} en ${scope}… tarda entre 20 y 50 segundos.`);
    try {
      const { ok, payload } = await api({ action: 'ai-search', prompt: job.prompt });
      if (!ok) { setJobStatus(job.id, 'Falló la investigación'); setMessage(payload.error || 'La búsqueda con IA no anduvo. Probá de nuevo.'); return; }
      setJobText((current) => ({ ...current, [job.id]: payload.text }));
      setJobStatus(job.id, 'Resultado listo');
      analyzeImport(payload.text, job.id);
      setMessage(`Listo: la IA hizo ${payload.cost?.searches ?? '?'} búsquedas (costo aprox. US$ ${Number(payload.cost?.usd || 0).toFixed(2)}; ${payload.usedToday} de ${payload.cap} hoy). Revisá la vista previa y cargá las que te sirvan.`);
    } catch {
      setJobStatus(job.id, 'Falló la investigación');
      setMessage('Se cortó la búsqueda con IA. Revisá tu conexión y probá de nuevo.');
    } finally {
      setAiSearching(false);
    }
  }

  // Mientras haya pedidos esperando a Claude, consulta cada 20 s si ya hay resultado.
  const waitingIds = researchJobs.filter((job) => job.remote && !['Resultado listo', 'Importada', 'Falló la investigación'].includes(job.status)).map((job) => job.id).join(',');
  useEffect(() => {
    if (!requests || !waitingIds) return undefined;
    let alive = true;
    const check = async () => {
      try {
        const rows = await requests.fetch(waitingIds.split(','));
        if (!alive || !rows.length) return;
        for (const row of rows) {
          const label = remoteLabel(row);
          if (row.status === 'lista' && row.result_markdown) setJobText((current) => ({ ...current, [row.id]: row.result_markdown }));
          setData((current) => ({ ...current, researchJobs: (current.researchJobs || []).map((item) => (item.id === row.id && item.status !== label && item.status !== 'Importada' ? { ...item, status: label, updatedAt: new Date().toISOString() } : item)) }));
        }
      } catch { /* se reintenta en 20 s */ }
    };
    check();
    const timer = setInterval(check, 20000);
    return () => { alive = false; clearInterval(timer); };
  }, [requests, waitingIds]);

  function setJobStatus(jobId, status) {
    setData((current) => ({ ...current, researchJobs: (current.researchJobs || []).map((item) => (item.id === jobId ? { ...item, status, updatedAt: new Date().toISOString() } : item)) }));
  }

  async function copyPrompt(job) {
    try { await navigator.clipboard.writeText(job.prompt); setMessage('Pedido copiado. Pegalo en la IA y activá su modo de investigación avanzada.'); if (job.status === 'Preparada') setJobStatus(job.id, 'En curso'); } catch { setMessage('No se pudo copiar: abrí "Ver el pedido" y copialo a mano.'); }
  }

  function saveProspect(prospectId, fields) {
    const now = new Date().toISOString();
    setData((current) => ({ ...current, prospects: (current.prospects || []).map((item) => (item.id === prospectId ? { ...item, ...fields, id: item.id, updatedAt: now } : item)) }));
    setMessage('Cambios guardados en la ficha.');
  }

  function remove(prospectId) {
    const removed = prospects.find((item) => item.id === prospectId);
    if (removed) setUndo({ id: crypto.randomUUID(), text: `Se eliminó ${removed.company}.`, apply: (current) => restoreRecordId({ ...current, prospects: [...(current.prospects || []).filter((item) => item.id !== prospectId), removed] }, 'prospects', prospectId) });
    setData((current) => recordDeletions({ ...current, prospects: (current.prospects || []).filter((item) => item.id !== prospectId) }, { prospects: [prospectId] }));
  }

  // Borra una búsqueda del historial; opcionalmente también los prospectos que trajo y siguen sin contactar.
  function deleteSearch(searchId, withProspects) {
    const doomed = withProspects ? prospects.filter((item) => item.searchId === searchId && item.state === 'No contactado' && !item.linkedClientId).map((item) => item.id) : [];
    setData((current) => recordDeletions({
      ...current,
      prospectSearches: (current.prospectSearches || []).filter((item) => item.id !== searchId),
      prospects: (current.prospects || []).filter((item) => !doomed.includes(item.id)),
    }, { prospectSearches: [searchId], prospects: doomed }));
    if (searchFilter === searchId) setSearchFilter(null);
    setMessage(doomed.length ? `Se borró la búsqueda y ${doomed.length} prospectos sin contactar.` : 'Se borró la búsqueda del historial.');
  }

  // Lee el sitio de la propia empresa (con robots.txt) y completa solo lo que falta.
  // 3/11 (Felipe: «al prospectar, que sume el mail»): después de cada búsqueda se leen los sitios de los prospectos nuevos
  // (hasta 40, de a 3 por vez, sin frenar la pantalla) y se suma el mail que figure en el sitio. Los competidores no se leen.
  async function readMailsFromSites(list) {
    const queue = list.filter((item) => item.website && !item.email && !item.competitor).slice(0, 40);
    if (!queue.length) return;
    let withMail = 0;
    const worker = async () => {
      while (queue.length) {
        const item = queue.shift();
        const text = await enrich(item);
        if (/Agregado desde su sitio:.*email/i.test(text)) withMail += 1;
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    setMessage(`Se leyeron los sitios de los prospectos nuevos: ${withMail} con mail encontrado.`);
  }

  // 3/11 (Felipe: «armame el botón para leer los sitios en lote»): lee de a 3 sitios, hasta 100 por vez, y marca cada uno
  // como leído (siteReadAt) para no repetirlo. Se puede detener; lo ya leído queda guardado.
  async function readSitesInBatch(list) {
    const queue = list.slice(0, 100);
    if (!queue.length || siteBatch) return;
    stopSites.current = false;
    const total = queue.length;
    let done = 0;
    let found = 0;
    setSiteBatch({ done, total, found });
    const worker = async () => {
      while (queue.length && !stopSites.current) {
        const item = queue.shift();
        const text = await enrich(item);
        if (/Agregado desde su sitio:.*email/i.test(text)) found += 1;
        const stamp = new Date().toISOString();
        setData((current) => ({ ...current, prospects: (current.prospects || []).map((entry) => (entry.id === item.id ? { ...entry, siteReadAt: stamp, updatedAt: stamp } : entry)) }));
        done += 1;
        setSiteBatch({ done, total, found });
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    setSiteBatch(null);
    setMessage(`${stopSites.current ? 'Lectura detenida' : 'Lectura terminada'}: se leyeron ${done} de ${total} sitios y ${found} tenían mail.`);
  }

  async function enrich(prospect) {
    if (!session?.access_token) return 'Iniciá sesión para buscar.';
    try {
      const response = await fetch('/api/prospeccion', {
        method: 'POST',
        headers: { Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'enrich', website: prospect.website }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result.ok) return result.error || 'No se pudo leer el sitio web.';
      if (result.blockedByRobots) return 'El sitio pide no ser leído por robots (robots.txt): no se leyó.';
      const outcome = applyEnrichment(prospect, result);
      if (!outcome.added.length) return 'Se leyó el sitio y no había datos nuevos para agregar.';
      setData((current) => ({ ...current, prospects: (current.prospects || []).map((item) => (item.id === prospect.id ? applyEnrichment(item, result).prospect : item)) }));
      return `Agregado desde su sitio: ${outcome.added.join(', ')}.`;
    } catch {
      return 'No se pudo conectar para leer el sitio. Probá de nuevo.';
    }
  }

  function buildDailyList() {
    const eligible = prospects
      .filter((item) => item.state === 'No contactado' && !item.competitor && checks.get(item.id)?.status === 'Nuevo')
      .sort((a, b) => (Number(Boolean(b.phone)) + Number(Boolean(b.website))) - (Number(Boolean(a.phone)) + Number(Boolean(a.website))))
      .slice(0, DAILY_LIST_SIZE);
    setDailyList(eligible.map((item) => item.id));
  }

  const coverage = useMemo(() => {
    const table = new Map();
    for (const item of prospects) {
      const key = `${item.family || 'Sin familia'}|${item.city || 'Sin localidad'}`;
      const row = table.get(key) || { family: item.family || 'Sin familia', city: item.city || 'Sin localidad', total: 0, contacted: 0, interested: 0 };
      row.total += 1;
      if (item.state !== 'No contactado') row.contacted += 1;
      if (item.state === 'Con interés') row.interested += 1;
      table.set(key, row);
    }
    return [...table.values()].sort((a, b) => b.total - a.total).slice(0, 30);
  }, [prospects]);

  const bySearch = searchFilter ? visible.filter((item) => item.searchId === searchFilter) : visible;
  const prospectsById = useMemo(() => new Map(prospects.map((item) => [item.id, item])), [prospects]);
  const shown = dailyList ? bySearch.filter((item) => dailyList.includes(item.id)) : bySearch;
  // Planilla y Tarjetas van por páginas de 25 (28/11, Felipe: nada de «ver más»).
  const paged = usePaged(shown, 25, [familyFilter, stateFilter, searchFilter, Boolean(dailyList), listView].join("|"));
  const page = paged.rows;

  const togglePossible = (id) => setIncludePossible((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]));
  const phoneErrors = importPlan ? (importPlan.cellErrors || []).filter((item) => item.field === 'phone').length : 0;
  const importPreview = importPlan && (
    <div className="panel import-preview-73">
      <h3>Vista previa de la importación</h3>
      {importPlan.repeated && (
        <p className="form-warning">Este archivo ya se importó el {new Date(importPlan.repeated.createdAt).toLocaleDateString('es-AR')} ({importPlan.repeated.rows} filas). Volver a importarlo no crea ni cambia nada de lo que ya está.</p>
      )}
      {(importPlan.cellErrors || []).length > 0 && (
        <p className="form-warning">{phoneErrors ? `${phoneErrors} teléfono${phoneErrors === 1 ? '' : 's'} llegaron como "#ERROR!" y se tomaron como vacíos.` : ''} {importPlan.cellErrors.length - phoneErrors > 0 ? `${importPlan.cellErrors.length - phoneErrors} celda${importPlan.cellErrors.length - phoneErrors === 1 ? '' : 's'} más con error de planilla también quedaron vacías.` : ''} Revisalas en la planilla.</p>
      )}
      <p>{importPlan.counts.total} filas: <strong>{importPlan.counts.nuevas} nuevas</strong>, {importPlan.counts.existentes} ya existen ({importPlan.counts.enCrm} en Empresas), {importPlan.counts.posibles} posibles duplicados{importPlan.ignored ? `, ${importPlan.ignored} sin nombre (se ignoran)` : ''}.</p>
      <div className="import-counts">
        <span><strong>{importPlan.counts.total}</strong> filas</span>
        <span><strong>{importPlan.counts.nuevas}</strong> nuevas</span>
        <span><strong>{importPlan.counts.existentes}</strong> ya existen{importPlan.counts.enCrm ? ` (${importPlan.counts.enCrm} en Empresas)` : ''}</span>
        <span><strong>{importPlan.counts.posibles}</strong> posibles duplicados</span>
        {importPlan.counts.aCompletar > 0 && <span><strong>{importPlan.counts.aCompletar}</strong> con datos vacíos para completar</span>}
        {importPlan.ignored ? <span><strong>{importPlan.ignored}</strong> sin nombre (se ignoran)</span> : null}
      </div>
      {importPlan.updates.length > 0 && <p className="muted small">Al confirmar también se completan datos vacíos de {importPlan.updates.length} prospecto{importPlan.updates.length === 1 ? '' : 's'} que ya estaban.</p>}
      <p className="muted small">Los que ya existen no se pisan: el estado, la etapa, las notas y las marcas del equipo siempre ganan sobre el archivo. Solo se completan los datos que estén vacíos.</p>
      <table>
        <thead><tr><th>Empresa</th><th>Familia</th><th>Ciudad</th><th>Resultado</th></tr></thead>
        <tbody>
          {importPlan.items.slice(0, 15).map((item) => (
            <tr key={item.prospect.id}>
              <td>{item.prospect.company}</td><td>{item.prospect.family || item.prospect.imported?.familyRaw || '–'}</td><td>{item.prospect.city || '–'}</td>
              <td>
                {item.status}{item.match ? ` · ${item.match.name}${item.where ? ` (${item.where})` : ''}` : ''}
                {item.status === 'Posible duplicado' && (
                  <label className="check import-possible"><input type="checkbox" checked={includePossible.includes(item.prospect.id)} onChange={() => togglePossible(item.prospect.id)} /> importar igual</label>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {importPlan.items.length > 15 && <p className="muted">Se muestran las primeras 15 de {importPlan.items.length}.</p>}
      <div className="panel-head-actions">
        <button type="button" className="primary" disabled={!importPlan.toImport.length && !includePossible.length && !importPlan.updates.length} onClick={confirmImport}>Confirmar importación ({importPlan.toImport.length + includePossible.length})</button>
        <button type="button" className="secondary" onClick={() => setImportPlan(null)}>Cancelar</button>
      </div>
    </div>
  );

  const queue = buildQueue(bySearch, checks, { skipped, rules: data.prospectRules, blocked: blockList, customers: billingCustomers });
  const detail = detailId ? prospectsById.get(detailId) : null;
  const currentGroup = groupOfTab(tab);

  return (
    <section className="panel prospect-glass">
      <div className="panel-head">
        <div>
          <h2 className="visually-hidden">Prospección</h2>
          <p>Empresas que todavía no son clientes. Al marcar un prospecto como Contactado o Con interés pasa a Empresas y desde ahí rige toda la lógica de la app. Nunca se envían mensajes desde acá: el contacto es siempre manual.</p>
        </div>
        <div className="panel-head-actions">
          <button type="button" className="primary" onClick={() => { setTab('prospectos'); setForm(blankProspect({ family: familyFilter !== 'Todas' ? familyFilter : '' })); }}><Plus size={16} /> Cargar prospecto</button>
        </div>
      </div>

      {/* 1/12 (Felipe): de 9 pestañas a 4 grupos; adentro de cada uno, sus partes. */}
      <div className="segmented prospect-tabs" role="tablist" aria-label="Secciones de Prospección">
        {PROSPECT_GROUPS.map((group) => (
          <button key={group.key} type="button" role="tab" aria-selected={currentGroup.key === group.key} className={currentGroup.key === group.key ? 'selected' : ''} onClick={() => setTab(group.tabs[0][0])}>{group.label}</button>
        ))}
      </div>
      {currentGroup.tabs.length > 1 && (
        <div className="segmented prospect-subtabs" role="tablist" aria-label={`Partes de ${currentGroup.label}`}>
          {currentGroup.tabs.map(([key, label]) => (
            <button key={key} type="button" role="tab" aria-selected={tab === key} className={tab === key ? 'selected' : ''} onClick={() => setTab(key)}>{label}</button>
          ))}
        </div>
      )}

      {tab === 'hoy' && (
        <DailyQueues
          rules={data.prospectRules} supabase={supabase} clients={filterAllowed(clients, blockList)} prospects={filterAllowed(prospects, blockList)} checks={checks} userEmail={userEmail} setData={setData}
          defaultSender={String(userEmail || '').split('@')[0].split(/[._-]/)[0].replace(/^./, (c) => c.toLocaleUpperCase('es-AR'))}
          onOpenClient={onOpenClient} onMarkProspect={mark} onOpenProspect={(id) => { setTab('prospectos'); setDetailId(id); }}
          skipped={skipped} onSkip={(id) => setSkipped((list) => [...list, id])}
          callsPanel={<ProspectCalls prospects={prospects} blockList={blockList} onResult={recordCallResult} />}
        />
      )}

      {tab === 'salida' && <OutboxPanel account={userEmail} session={session} onReplies={applyGmailReplies} onOtherContact={addOtherContact} outbox={outbox} onChange={(next) => setData((current) => ({ ...current, outbox: next }))} queueCount={Math.min(10, queue.map((id) => prospectsById.get(id)).filter((item) => String(item?.email || '').includes('@')).length)} onArmQueue={() => armMails(queue.map((id) => prospectsById.get(id)).filter((item) => String(item?.email || '').includes('@')).slice(0, 10))} />}
      {tab === 'nocontactar' && <DoNotContactPanel list={blockList} userEmail={userEmail} onChange={(doNotContact) => setData((current) => ({ ...current, doNotContact }))} />}
      {tab === 'respuestas' && <QuickReplies defaultSender={senderName} supabase={supabase} />}
      {tab === 'reglas' && <ProspectRulesPanel rules={data.prospectRules} onChange={(prospectRules) => setData((current) => ({ ...current, prospectRules }))} />}

      {tab === 'campanas' && <ProspectCampaigns campaigns={campaigns} prospects={prospects} cities={cities} provinces={provinces} blockList={blockList} senderName={senderName} sources={sources} online={Boolean(session?.access_token)} onSave={saveCampaign} onDelete={deleteCampaign} searchZone={searchZone} onMark={mark} onBlock={(record) => blockRecord(record, 'Marcado desde una campaña')} onArmMails={armCampaignMails} />}
      {tab === 'limpieza' && <ProspectCleanup prospects={prospects} onDiscard={discardProspects} onKeep={keepProspects} />}
      {tab === 'buscar' && (<>
      <details className="panel research-panel" open>
        <summary><strong>Buscar empresas con IA</strong></summary>
        <div className="prospect-search-head">
          <div>
            <ol className="muted small">
              <li>Elegí familia, zona y cantidad. Antes de buscar más, fijate si ya tenés pendientes en la Orden de llamada: primero lo que ya está.</li>
              <li>«Preparar pedido para otra IA» arma el pedido (con las empresas que ya tenés excluidas): copialo en la IA que prefieras (Claude, ChatGPT, Gemini o Perplexity) con su modo de investigación.</li>
              <li>Pegá acá la tabla que te devuelve y revisá la vista previa: si la IA puso «Valor N/10», las de más valor suben solas en la Orden de llamada.</li>
            </ol>
          </div>
        </div>
        <div className="research-form">
          <label>Familia
            <select aria-label="Familia a investigar" value={research.family || planFamily} onChange={(event) => setResearch({ ...research, family: event.target.value })}>
              {PROSPECT_FAMILIES.map((item) => <option key={item.key}>{item.key}</option>)}
            </select>
          </label>
          <label>Alcance
            <input aria-label="Alcance de la investigación" value={research.scope} onChange={(event) => setResearch({ ...research, scope: event.target.value })} placeholder="todo el país, o provincias y localidades" />
          </label>
          <div className="scope-picker">
            <label>Sumar provincia
              <select aria-label="Agregar provincia al alcance" value={research.scopeProv || ''} onChange={(event) => setResearch({ ...research, scopeProv: event.target.value, scope: addToScope(research.scope, provinces[event.target.value]) })}>
                <option value="">Agregar una provincia</option>
                {Object.entries(provinces).sort((x, y) => x[1].localeCompare(y[1], 'es')).map(([cod, name]) => <option key={cod} value={cod}>{name}</option>)}
              </select>
            </label>
            <label>Sumar localidad
              <select aria-label="Agregar localidad al alcance" disabled={!research.scopeProv} value="" onChange={(event) => setResearch({ ...research, scope: addToScope(research.scope, event.target.value) })}>
                <option value="">{research.scopeProv ? 'Agregar una localidad' : 'Primero la provincia'}</option>
                {cities.filter((item) => item.prov === research.scopeProv).sort((x, y) => y.pob - x.pob).map((item) => <option key={item.id} value={item.nombre}>{item.nombre}</option>)}
              </select>
            </label>
            <button type="button" className="secondary" onClick={() => setResearch({ ...research, scope: 'todo el país', scopeProv: '' })}>Todo el país</button>
          </div>
          <label>Cantidad
            <input type="number" min="5" max="50" value={research.count} onChange={(event) => setResearch({ ...research, count: event.target.value })} />
          </label>
          <label className="research-notes">Indicaciones extra (opcional)
            <input value={research.notes} onChange={(event) => setResearch({ ...research, notes: event.target.value })} placeholder="ej. priorizar empresas con planta propia" />
          </label>
        </div>
        <div className="prospect-search-actions">
          {PROSPECT_AI_UI && session?.access_token && <button type="button" className="primary big" disabled={aiSearching} onClick={searchWithAi}><Search size={18} /> {aiSearching ? 'Buscando con IA…' : 'Buscar con IA ahora'}</button>}
          {requests && <button type="button" className={PROSPECT_AI_UI ? "secondary" : "primary big"} onClick={requestFromClaude}>Pedir a Claude (sin costo, tarda más)</button>}
          <button type="button" className="secondary" onClick={prepareResearch}>{requests ? 'Preparar pedido para otra IA' : <><Search size={18} /> Preparar investigación</>}</button>
          <span className="muted small">Se excluyen {exclusionNames(clients, prospects).length} empresas que ya tenés.</span>
        </div>

        {researchJobs.length > 0 && (
          <details className="research-history" open={researchJobs.some((job) => job.ai && job.status === 'Resultado listo')}>
          <summary><strong>Historial de pedidos</strong> <span className="muted small">{researchJobs.length} {researchJobs.length === 1 ? 'pedido' : 'pedidos'} · {researchJobs.filter((job) => job.status === 'Importada').length} importados</span></summary>
          <div className="history-list">
            {[...researchJobs].sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))).map((job) => {
              const again = new Date(new Date(job.createdAt).getTime() + RESEARCH_COOLDOWN_DAYS * 86400000).toISOString().slice(0, 10);
              return (
                <article key={job.id} className="history-card research-job">
                  <div>
                    <strong>{job.family} · {job.scope}</strong>
                    <span className="muted small">{job.createdAt.slice(0, 10)} · hasta {job.count} empresas · volver a investigar esto a partir del {again}</span>
                    <span>
                      <em className={job.status === 'Importada' ? 'badge ok' : 'badge'}>{job.status}</em>
                      {job.status === 'Importada' && ` · ${job.importedCount ?? 0} prospectos cargados`}
                      {job.status === 'En curso' && ` · la IA tarda entre ${RESEARCH_MINUTES.min} y ${RESEARCH_MINUTES.max} minutos; cuando termine, pegá la tabla acá abajo`}
                    </span>
                    <div className="panel-head-actions">
                      <button type="button" className="primary" onClick={() => copyPrompt(job)}>Copiar pedido</button>
                      <span className="muted small">Pegalo en:</span>
                      {AI_TOOLS.map((tool) => <a key={tool.name} className="secondary link-pill" href={tool.url} target="_blank" rel="noreferrer" title={tool.note}>{tool.name}</a>)}
                    </div>
                    <details>
                      <summary>Ver el pedido</summary>
                      <textarea readOnly rows={10} value={job.prompt} aria-label={`Pedido de ${job.family}`} />
                    </details>
                    {job.status !== 'Importada' && (
                      <details open={job.status === 'En curso'}>
                        <summary>Pegar el resultado de la IA</summary>
                        <textarea rows={6} placeholder="Pegá acá la tabla (o el CSV) que te devolvió la IA" aria-label={`Resultado de ${job.family}`} value={jobText[job.id] || ''} onChange={(event) => setJobText({ ...jobText, [job.id]: event.target.value })} />
                        <button type="button" className="secondary" disabled={!(jobText[job.id] || '').trim()} onClick={() => { setJobStatus(job.id, 'Resultado listo'); analyzeImport(jobText[job.id], job.id); }}>Revisar resultado</button>
                      </details>
                    )}
                    {importPlan && importJobId === job.id && importPreview}
                  </div>
                </article>
              );
            })}
          </div>
          </details>
        )}
      </details>
      </>)}


      {tab === 'buscar' && <details className="panel prospect-experimental">
        <summary><strong>Otras formas de buscar (experimental)</strong> <span className="muted small">búsqueda rápida en OpenStreetMap y en la web desde la app; los resultados pueden ser pocos o incompletos</span></summary>
      <div className="panel prospect-search">
        <div className="prospect-search-head">
          <div>
            <h3>Plan de hoy · búsqueda rápida en OpenStreetMap</h3>
            <p className="muted">Una familia por día, zona por zona sin repetir. Meta: {DAILY_TARGET.min} a {DAILY_TARGET.max} contactos nuevos por día (hoy cargaste {loadedToday} de {planFamily || 'esta familia'}).</p>
          </div>
        </div>

        <ol className="prospect-steps">
          <li>
            <span className="step-title">1 · Familia</span>
            <label className="sr-only-label">Familia de hoy
              <select aria-label="Familia de hoy" value={planFamily} onChange={(event) => setPlanFamily(event.target.value)}>
                {PROSPECT_FAMILIES.map((item) => <option key={item.key}>{item.key}</option>)}
              </select>
            </label>
            <span className="muted small">Alcance: {scopeDescription(planFamily)}</span>
          </li>
          <li>
            <span className="step-title">2 · Zona</span>
            <div className="zone-pickers">
              <label>Provincia
                <select aria-label="Provincia" value={provSel} onChange={(event) => { setProvSel(event.target.value); setZone(null); }}>
                  <option value="">Elegí una provincia</option>
                  {Object.entries(provinces).sort((x, y) => x[1].localeCompare(y[1], 'es')).map(([cod, name]) => <option key={cod} value={cod}>{name}</option>)}
                </select>
              </label>
              <label>Ciudad
                <select aria-label="Ciudad" value={zone && zone.prov === provSel ? zone.id : ''} disabled={!provSel} onChange={(event) => setZone(provinceCities.find((item) => item.id === event.target.value) || null)}>
                  <option value="">{provSel ? 'Elegí una ciudad' : 'Primero la provincia'}</option>
                  {provinceCities.map((item) => <option key={item.id} value={item.id}>{item.nombre}</option>)}
                </select>
              </label>
            </div>
            {cities.length === 0 && <span className="muted">Cargando zonas…</span>}
            {zone && <p className="zone-picked"><strong>{zone.nombre}</strong>{provinces[zone.prov] ? `, ${provinces[zone.prov]}` : ''} · {zoneStatus(planFamily, zone.id, searches, today).status}</p>}
          </li>
          <li>
            <span className="step-title">3 · Qué buscar</span>
            <label>Rubros a buscar (separados por coma)
              <input value={rubrosText} onChange={(event) => setRubrosText(event.target.value)} />
            </label>
            {sources.length > 1 && (
              <label>Fuente
                <select aria-label="Fuente de la búsqueda" value={source} onChange={(event) => setSource(event.target.value)}>
                  {sources.map((item) => <option key={item}>{item}</option>)}
                </select>
              </label>
            )}
          </li>
        </ol>

        <div className="prospect-search-actions">
          <button type="button" className="primary big" disabled={!zone || searching || !session?.access_token} onClick={runSearch}>
            <Search size={18} /> {searching ? 'Buscando… puede tardar hasta 1 minuto' : zone ? `Buscar en ${zone.nombre}` : 'Elegí una zona'}
          </button>
          <button type="button" className="primary big" disabled={!zone || web.running || !session?.access_token} onClick={runWebResearch}>
            <Search size={18} /> {web.running ? 'Investigando…' : 'Investigar en la web (en la app)'}
          </button>
          <button type="button" className="secondary" disabled={!zone} onClick={closeZone}>Terminé esta zona (por ahora)</button>
        </div>
        {(web.running || web.summary) && (
          <div className="web-research" role="status" aria-live="polite">
            <p><strong>{web.summary}</strong></p>
            {web.log.map((entry) => (
              <details key={entry.host}>
                <summary>{entry.title} <span className="muted small">({entry.host})</span> · {entry.status}</summary>
                <ul>{(entry.reasoning || []).map((line, index) => <li key={index}>{line}</li>)}</ul>
              </details>
            ))}
          </div>
        )}
        {searching && (
          <div className="search-progress" role="status" aria-live="polite">
            <span className="bar" />
            <p>Buscando en OpenStreetMap{zone ? ` (${zone.nombre})` : ''}… puede tardar hasta 1 minuto. Podés seguir usando la app; el resultado aparece acá y en el historial. Esta zona vuelve a estar disponible en {60} días.</p>
          </div>
        )}

      </div>
      </details>}
      {message && <div className="system-message">{message}</div>}

      {tab === 'prospectos' && (<>
      {form && (
        <form className="form-grid" onSubmit={submitForm}>
          <label>Empresa<input required value={form.company} onChange={(event) => setForm({ ...form, company: event.target.value })} /></label>
          <label>Familia
            <select value={form.family} onChange={(event) => setForm({ ...form, family: event.target.value })}>
              <option value="">Sin definir</option>
              {PROSPECT_FAMILIES.map((item) => <option key={item.key}>{item.key}</option>)}
            </select>
          </label>
          <label>Rubro<input value={form.rubro} onChange={(event) => setForm({ ...form, rubro: event.target.value })} /></label>
          <label>Localidad<input value={form.city} onChange={(event) => setForm({ ...form, city: event.target.value })} /></label>
          <label>Provincia<input value={form.province} onChange={(event) => setForm({ ...form, province: event.target.value })} /></label>
          <label>Teléfono<input value={form.phone} onChange={(event) => setForm({ ...form, phone: event.target.value })} /></label>
          <label>Sitio web<input value={form.website} onChange={(event) => setForm({ ...form, website: event.target.value })} /></label>
          <label>Email<input value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} /></label>
          <div className="panel-head-actions span-2">
            <button type="submit" className="primary">Guardar prospecto</button>
            <button type="button" className="secondary" onClick={() => setForm(null)}>Cancelar</button>
          </div>
        </form>
      )}

      <details className="import-box">
        <summary><FileUp size={14} /> Importar o pegar una lista de prospectos</summary>
        <p className="muted small">Subí un CSV o pegá las filas copiadas de la planilla, con los encabezados en la primera fila (Nombre empresa, Familia, Subfamilia, provincia, ciudad, Maquina, Proveedor, telefono, email, Estado, Comercial, Contacto, observaciones, Fecha de seguimiento, Tipo entidad, Producto / propuesta, Estado comercial, Valor potencial, Próxima acción, Fecha próxima acción). Antes de guardar vas a ver cuántas son nuevas, cuántas ya están en la app y cuántas son posibles duplicadas.</p>
        <textarea rows={6} value={importText} onChange={(event) => setImportText(event.target.value)} aria-label="Lista de prospectos" placeholder="Pegá acá las filas copiadas de la planilla (con la fila de encabezados)" />
        <div className="import-box-actions">
          <button type="button" className="primary" disabled={!importText.trim()} onClick={() => analyzeImport(importText)}>Revisar lista pegada</button>
          <label className="secondary upload-button"><FileUp size={14} /> Elegir un CSV
            <input type="file" accept=".csv,.txt,text/csv" hidden aria-label="Archivo de prospectos" onChange={importFile} />
          </label>
        </div>
        {importPlan && !importJobId && importPreview}
      </details>

      <div className="panel-head-actions prospect-toolbar">
        <select aria-label="Familia" value={familyFilter} onChange={(event) => { setFamilyFilter(event.target.value); setDailyList(null); }}>
          <option value="Todas">Todas las familias</option>
          {PROSPECT_FAMILIES.map((item) => <option key={item.key}>{item.key}</option>)}
        </select>
        <select aria-label="Estado" value={stateFilter} onChange={(event) => { setStateFilter(event.target.value); setDailyList(null); }}>
          <option value="Todos">Todos los estados</option>
          {PROSPECT_STATES.map((item) => <option key={item}>{item}</option>)}
        </select>
        <button type="button" className="secondary" onClick={buildDailyList}>Generar mi lista del día</button>
        {dailyList && <button type="button" className="link-button" onClick={() => setDailyList(null)}>Ver todos</button>}
      </div>
      {dailyList && <p className="form-notice">Lista del día: {dailyList.length} prospectos nuevos, sin duplicados, de familias activas y con más datos de contacto primero.</p>}

      <div className="panel-head-actions prospect-toolbar">
        {/* 1/12 (revisión de UX): la forma de ver la lista es un selector con rótulo, no un tercer nivel de pestañas. */}
        <label className="filter-field"><span>Ver la lista como</span>
          <select value={listView} onChange={(event) => setListView(event.target.value)}>
            <option value="cola">Cola de trabajo</option>
            <option value="planilla">Planilla</option>
            <option value="tarjetas">Tarjetas</option>
          </select>
        </label>
        <button type="button" className="secondary" disabled={!shown.length} onClick={() => downloadCsv(shown)}>Descargar CSV ({shown.length})</button>
      </div>
      {visible.length > 0 && (
        <div className="queue-actions" role="group" aria-label="Mails a los prospectos">
          <span className="muted small">✉ {withMail.length} de {visible.length} prospectos tienen mail{visible.length - withMail.length ? ` (a ${visible.length - withMail.length} les falta: se pueden buscar con «Investigar»)` : ''} · {mailable.length} sin mails armados todavía</span>
          {mailable.length > 0 && <button type="button" className="primary" onClick={() => { const batch = mailable.slice(0, 100); if (window.confirm(`Se arman los 3 mails (en borrador) de ${batch.length} ${batch.length === 1 ? 'prospecto' : 'prospectos'}. Después los revisás en Bandeja de salida y los aprobás. ¿Seguimos?`)) setMessage(armMails(batch)); }}>Armar los mails de {Math.min(100, mailable.length)} {Math.min(100, mailable.length) === 1 ? 'prospecto' : 'prospectos'} con mail</button>}
          {(readable.length > 0 || siteBatch) && <button type="button" className="secondary" disabled={Boolean(siteBatch)} onClick={() => { if (window.confirm(`Se leen los sitios web de ${Math.min(100, readable.length)} prospecto(s) para buscar su mail (respeta robots.txt, de a 3 por vez). Podés detener cuando quieras.`)) readSitesInBatch(readable); }}>
            {siteBatch ? `Leyendo sitios… ${siteBatch.done} de ${siteBatch.total} · ${siteBatch.found} con mail` : `Buscar mails en sus sitios web (${readable.length} por leer)`}
          </button>}
          {siteBatch && <button type="button" className="danger-link" onClick={() => { stopSites.current = true; }}>Detener</button>}
        </div>
      )}
      {listView === 'cola' && <ProspectQueue queue={queue} byId={prospectsById} checks={checks} onMark={mark} onBlock={blockRecord} onArmMail={(record) => setMessage(armMails([record]))} onSkip={(id) => setSkipped((list) => [...list, id])} onOpen={setDetailId} onEnrich={async (prospect) => setMessage(await enrich(prospect))} onResearch={async (prospect) => setMessage(await researchProspect(prospect))} />}
      {listView !== 'cola' && shown.length === 0 && <p className="muted">{prospects.length ? 'No hay prospectos con ese filtro.' : 'Todavía no cargaste prospectos.'}</p>}
      {listView === 'planilla' && shown.length > 0 && <ProspectSheet rows={page} checks={checks} onMark={mark} onOpenClient={onOpenClient} onDelete={remove} onOpen={setDetailId} onArmMail={(record) => setMessage(armMails([record]))} />}
      {listView === 'tarjetas' && (
        <div className="units-list">
          {page.map((item) => (
            <ProspectRow key={item.id} prospect={item} check={checks.get(item.id) || { status: 'Nuevo', matches: [] }} onMark={mark} onOpenClient={onOpenClient} onDelete={remove} onEnrich={enrich} />
          ))}
        </div>
      )}

      {listView !== 'cola' && <Pager paged={paged} label="prospectos" />}
      {undo && (
        <div className="undo-toast" role="status" aria-live="polite">
          <span>{undo.text}</span>
          <button type="button" className="secondary" onClick={runUndo}>Deshacer</button>
          <button type="button" className="icon-button" aria-label="Cerrar aviso" onClick={() => setUndo(null)}>×</button>
        </div>
      )}

      <SearchHistory searches={searches} prospects={prospects} activeId={searchFilter} onShow={setSearchFilter} onDelete={deleteSearch} />

      {coverage.length > 0 && (
        <details className="prospect-coverage">
          <summary><strong>Cobertura por familia y localidad</strong> <span className="muted small">({coverage.length} zonas)</span></summary>
          <div className="table-scroll"><table className="sales-history-table">
            <thead><tr><th>Familia</th><th>Localidad</th><th>Cargados</th><th>Contactados</th><th>Con interés</th></tr></thead>
            <tbody>
              {coverage.map((row) => (
                <tr key={`${row.family}|${row.city}`}><td>{row.family}</td><td>{row.city}</td><td>{row.total}</td><td>{row.contacted}</td><td>{row.interested}</td></tr>
              ))}
            </tbody>
          </table></div>
        </details>
      )}
      </>)}
      {detail && (
        <ProspectDetail
          key={detail.id} defaultSender={String(userEmail || '').split('@')[0].split(/[._-]/)[0].replace(/^./, (c) => c.toLocaleUpperCase('es-AR'))} prospect={detail} check={checks.get(detail.id) || { status: 'Nuevo', matches: [] }}
          onClose={() => setDetailId(null)} onSave={saveProspect} onMark={mark} onBlock={blockRecord} onArmMail={(record) => setMessage(armMails([record]))} onOpenClient={onOpenClient} onDelete={remove}
          onEnrich={async (prospect) => setMessage(await enrich(prospect))}
        />
      )}
    </section>
  );
}

export const Prospeccion = memo(ProspeccionBase);
