// Aviso quincenal a comerciales (04/12). Servidor: lee los saldos (la misma cuenta que Facturación → Saldos y Ventas →
// Deudores: clientBalances, con el corte al 01/01/2026), reparte por comercial (src/aviso-deudas.mjs) y manda UN mail por
// comercial desde info@ (casilla de la empresa). Respuestas de los comerciales («¿por qué no pagó?») y la configuración
// en crm_system_status key «aviso-deudas» (sin migración; escribe solo el servidor).
//
// action 'aviso-deudas', ops:
//   status   · administradores y Facturación: interruptor, últimos envíos.
//   preview  · administradores: qué saldría (sin mandar nada); con `seller` devuelve además el HTML de ese mail.
//   send     · administradores: `prueba: true` manda cada mail (o solo `seller`) a la casilla del administrador con
//              «[PRUEBA]»; el envío real pide `confirmar: 'ENVIAR'`. Si existe AVISO_DEUDAS_PRUEBA_A, TODO va a esa casilla.
//   config   · administradores: `enabled` (envío automático cada 15 días).
//   mine     · cualquiera del equipo: respuestas de sus clientes (`keys`).
//   answer   · el comercial del cliente (o un administrador): guarda el motivo.
//   answers  · administradores y Facturación: todas las respuestas.
// Cron ?cron=aviso-deudas (todos los días 12:30 UTC; manda el 1 y el 16 o el próximo día hábil si caen sábado,
// domingo o feriado — lib/working-day.mjs): no hace nada si el interruptor está apagado o lo automático en pausa.
// Nunca manda a clientes, nunca lleva productos, nunca escribe en Contabilium.
import { db } from './mercadolibre.mjs';
import { safeEqual } from './safe-equal.mjs';
import { scopeFor, scopeHasModule } from './assistant-scope.mjs';
import { listUsers } from './workspace-cleanup-admin.mjs';
import { readPause } from './automation-pause.mjs';
import { senderFor } from './company-mailbox.mjs';
import { recipientsFor } from './mail-alerts.mjs';
import { gmailEnabled, refreshAccessToken, sendMessage } from './gmail.mjs';
import { mimeLogistica } from './logistica-mail.mjs';
import { clientBalances } from '../src/client-balances.mjs';
import { sellerDirectory } from '../src/gerencia-model.mjs';
import { vendedoresDeMail } from '../src/entregas-parciales.mjs';
import { NO_COMERCIALES } from '../src/commissions.mjs';
import { arToday } from '../src/ar-date.mjs';
import { workingDays } from './working-day.mjs';
import { AVISO_KEY, answersList, avisoMail, avisoToca, quincenaDe, buildAvisos, cleanAvisoAnswer, previewSummary, withAvisoAnswer } from '../src/aviso-deudas.mjs';

const FAST = 'company,id,numero,cliente_id,cliente,tipo,fecha,total,saldo,moneda,tc,synced_at,asociado,vendedor,origen';
const SLOW = 'company,id,numero,cliente_id,cliente,tipo,fecha,total,saldo,moneda,tc,synced_at,asociado:raw->>IdComprobanteAsociado,vendedor:raw->>IDVendedor,origen:raw->>Origen';
const PAGE = 1000;
const MAX_RUNS = 12;

async function readDetail(store) {
  const rows = await store.select(`crm_system_status?select=detail&key=eq.${AVISO_KEY}`).catch(() => []);
  return rows?.[0]?.detail && typeof rows[0].detail === 'object' ? rows[0].detail : {};
}
async function writeDetail(store, detail, now = new Date()) {
  await store.upsert('crm_system_status', [{ key: AVISO_KEY, ok: true, last_run_at: now.toISOString(), detail }]);
}

/** Comprobantes con saldo (todas las empresas). Sin las columnas rápidas, las lee del JSON. */
export async function loadSaldoRows(store) {
  const read = async (columns) => {
    const rows = [];
    for (let offset = 0; offset < 50000; offset += PAGE) {
      const batch = await store.select(`contabilium_comprobantes?select=${encodeURIComponent(columns)}&or=(saldo.gt.0.5,saldo.lt.-0.5)&order=company,id&limit=${PAGE}&offset=${offset}`);
      rows.push(...batch);
      if (batch.length < PAGE) break;
    }
    return rows;
  };
  try { return await read(FAST); } catch { return read(SLOW); }
}

export async function loadCuits(store, clients) {
  const map = new Map();
  const ids = [...new Set(clients.map((client) => client.clienteId).filter((id) => /^\d+$/.test(String(id))))];
  for (let from = 0; from < ids.length; from += 150) {
    const rows = await store.select(`contabilium_clientes?select=company,id,cuit&id=in.(${ids.slice(from, from + 150).join(',')})`).catch(() => []);
    for (const row of rows || []) if (row.cuit) map.set(`${row.company}|${row.id}`, String(row.cuit));
  }
  return map;
}

export async function loadAssignments(store) {
  const rows = await store.select('cliente_vendedores?select=cliente_key,vendedor&limit=5000').catch(() => []);
  const map = new Map();
  for (const row of rows || []) {
    const key = String(row.cliente_key || '');
    if (!key || !/^\d+$/.test(String(row.vendedor || ''))) continue;
    if (!map.has(key)) map.set(key, []);
    map.get(key).push({ vendedor: String(row.vendedor) });
  }
  return map;
}

export async function loadDirectory(store, environment, http) {
  const [names, overrides, users, roles] = await Promise.all([
    store.select('crm_system_status?select=detail&key=eq.contabilium-vendedores').then((rows) => rows?.[0]?.detail || {}).catch(() => ({})),
    store.select('crm_system_status?select=detail&key=eq.vendedores-app').then((rows) => rows?.[0]?.detail?.overrides || {}).catch(() => ({})),
    listUsers(environment, http).catch(() => []),
    store.select('app_user_roles?select=email,role').catch(() => null),
  ]);
  const roleMap = Array.isArray(roles) ? Object.fromEntries(roles.map((row) => [String(row.email || '').toLowerCase(), row.role])) : null;
  const userList = users.map((user) => ({ email: String(user.email || '').toLowerCase(), full_name: user.user_metadata?.full_name || '' })).filter((user) => user.email);
  const directory = sellerDirectory({ names: names.names || {}, emails: names.emails || {}, users: userList, roles: roleMap, overrides });
  // Vendedor sin cuenta en la app (Ezequiel): si tiene el mail cargado en Datos → Contabilium → Vendedores, le llega igual.
  for (const [id, entry] of directory) if (!entry.email && /@/.test(String(names.emails?.[id] || ''))) entry.email = String(names.emails[id]).trim().toLowerCase();
  return { directory, names: names.names || {}, emails: names.emails || {} };
}

/** Todo lo que hace falta para armar los avisos. */
export async function buildFromStore(store, environment, http, { today, answers = {} } = {}) {
  const [rows, { directory }, assignments] = await Promise.all([loadSaldoRows(store), loadDirectory(store, environment, http), loadAssignments(store)]);
  const { clients } = clientBalances(rows, { today });
  const owing = clients.filter((client) => client.owes);
  const cuits = await loadCuits(store, owing);
  return buildAvisos({ clients: owing, directory, assignments, cuits, answers });
}

/** Manda los mails. to(seller) = destinatario. Devuelve [{ email, to, clients, usd, ok, error }]. */
async function sendAll(sellers, { store, environment, http, today, prueba, to, cc = '' }) {
  if (!gmailEnabled(environment)) return { error: 'Gmail sin configurar en la app.' };
  const sender = await senderFor(store, { fallback: '', environment });
  if (!sender.account || !sender.empresa) return { error: sender.aviso || 'info@ no está conectada.' };
  const accessToken = await refreshAccessToken({ refreshToken: sender.account.refresh_token, clientId: environment.GOOGLE_CLIENT_ID, clientSecret: environment.GOOGLE_CLIENT_SECRET }, http);
  const results = [];
  for (const seller of sellers) {
    const recipient = to(seller);
    const { subject, html } = avisoMail(seller, { today, prueba });
    try {
      await sendMessage({ accessToken, raw: mimeLogistica({ from: sender.from, to: recipient, cc: cc && !cc.split(',').includes(recipient) ? cc : '', subject, html, nombre: 'Grupo Poliplast' }) }, http);
      results.push({ email: seller.email, to: recipient, clients: seller.totals.clients, usd: seller.totals.usd, ok: true });
    } catch (error) {
      results.push({ email: seller.email, to: recipient, clients: seller.totals.clients, usd: seller.totals.usd, ok: false, error: String(error?.message || error).slice(0, 200) });
    }
  }
  return { from: sender.from, results };
}

const testAddress = (environment) => String(environment.AVISO_DEUDAS_PRUEBA_A || '').trim().toLowerCase();

/** Envío real (cron o administrador con confirmación). Guarda la lista de cada comercial para sus respuestas. */
async function realSend(store, environment, http, { now, by, auto, periodo = '' }) {
  const today = arToday(now.getTime());
  const detail = await readDetail(store);
  const built = await buildFromStore(store, environment, http, { today, answers: detail.answers || {} });
  const override = testAddress(environment);
  const sellers = built.sellers.filter((seller) => seller.totals.clients > 0);
  // 5/12: copia a administración si está prendida en «Avisos por mail» (deudas-copia). Nunca en modo prueba.
  const copia = override ? null : await recipientsFor('deudas-copia', store);
  const sent = await sendAll(sellers, { store, environment, http, today, prueba: Boolean(override), to: (seller) => override || seller.email, cc: copia?.activo ? copia.to : '' });
  const fresh = await readDetail(store); // pudo cambiar mientras se mandaba (respuestas)
  const run = { at: now.toISOString(), day: today, by, auto: Boolean(auto), prueba: Boolean(override), to: override || '', from: sent.from || '', error: sent.error || '', results: sent.results || [], unassigned: built.unassigned.clients.length };
  const next = { ...fresh, runs: [run, ...(fresh.runs || [])].slice(0, MAX_RUNS) };
  if (auto) next.lastAuto = { day: today, at: run.at, ...(periodo ? { periodo } : {}) };
  if (!sent.error && !override) {
    const lists = { ...(fresh.lists || {}) };
    for (const seller of sellers) lists[seller.email] = { at: run.at, clients: seller.clients.map((row) => ({ key: row.key, cliente: row.cliente, company: row.company, usd: row.usd })) };
    next.lists = lists;
  }
  await writeDetail(store, next, now);
  return run;
}

/** ¿El cliente es de este comercial? (estaba en su último aviso, o tiene comprobantes con saldo a su nombre o asignados en la ficha). */
async function ownsClient(store, detail, email, key) {
  if ((detail.lists?.[email]?.clients || []).some((row) => row.key === key)) return true;
  const [company, clienteId] = String(key).split('|');
  if (!/^[A-Z0-9_]+$/.test(company || '') || !/^\d+$/.test(clienteId || '')) return false;
  const names = await store.select('crm_system_status?select=detail&key=eq.contabilium-vendedores').then((rows) => rows?.[0]?.detail || {}).catch(() => ({}));
  const mine = new Set(vendedoresDeMail(email, { names: names.names || {}, emails: names.emails || {} }).filter((id) => !NO_COMERCIALES.has(id)));
  if (!mine.size) return false;
  const rows = await store.select(`contabilium_comprobantes?select=vendedor&company=eq.${company}&cliente_id=eq.${clienteId}&or=(saldo.gt.0.5,saldo.lt.-0.5)&limit=200`)
    .catch(() => store.select(`contabilium_comprobantes?select=vendedor:raw->>IDVendedor&company=eq.${company}&cliente_id=eq.${clienteId}&or=(saldo.gt.0.5,saldo.lt.-0.5)&limit=200`).catch(() => []));
  if ((rows || []).some((row) => mine.has(String(row.vendedor ?? '')))) return true;
  const assigned = await store.select(`cliente_vendedores?select=vendedor&cliente_key=eq.${encodeURIComponent(`ficha:${company}:${clienteId}`)}`).catch(() => []);
  return (assigned || []).some((row) => mine.has(String(row.vendedor)));
}

const statusBody = (detail) => ({ enabled: detail.enabled === true, by: detail.enabledBy || '', at: detail.enabledAt || '', lastAuto: detail.lastAuto || null, runs: (detail.runs || []).slice(0, MAX_RUNS) });

export async function avisoDeudasAdmin(request, environment = process.env, http = fetch, { authenticate, isAdmin, scope = scopeFor, now = () => new Date() } = {}) {
  const caller = await authenticate(request, environment, http);
  if (!caller?.id) return { status: 401, body: { error: 'Sesión no autorizada.' } };
  const email = String(caller.email || '').toLowerCase();
  const admin = isAdmin(email);
  const store = db(environment, http);
  const op = request.body?.op || 'status';
  const billing = async () => admin || scopeHasModule(await scope(email, environment, http), 'facturacion');

  if (op === 'mine') {
    const detail = await readDetail(store);
    const keys = new Set((Array.isArray(request.body?.keys) ? request.body.keys : []).slice(0, 5000).map(String));
    const all = await billing();
    const mineList = new Set((detail.lists?.[email]?.clients || []).map((row) => row.key));
    const answers = {};
    for (const [key, value] of Object.entries(detail.answers || {})) {
      if (keys.size && !keys.has(key)) continue;
      if (all || mineList.has(key) || value.by === email) answers[key] = value;
    }
    return { status: 200, body: { ok: true, answers } };
  }
  if (op === 'answer') {
    const { answer, error } = cleanAvisoAnswer(request.body, caller, now());
    if (error) return { status: 400, body: { error } };
    const key = String(request.body.key);
    const detail = await readDetail(store);
    if (!admin && !(await ownsClient(store, detail, email, key))) return { status: 403, body: { error: 'Ese cliente no figura entre tus deudores.' } };
    const next = withAvisoAnswer(detail, key, answer, now());
    await writeDetail(store, next, now());
    return { status: 200, body: { ok: true, answer: next.answers[key] } };
  }
  if (op === 'answers' || op === 'status') {
    if (!(await billing())) return { status: 403, body: { error: 'Las respuestas de los comerciales las ve administración.' } };
    const detail = await readDetail(store);
    return { status: 200, body: { ok: true, admin, ...statusBody(detail), answers: op === 'answers' ? answersList(detail) : undefined, testTo: admin ? testAddress(environment) : '' } };
  }
  if (!admin) return { status: 403, body: { error: 'Solo un administrador maneja el aviso a comerciales.' } };
  if (op === 'config') {
    const detail = await readDetail(store);
    const next = { ...detail, enabled: request.body?.enabled === true, enabledBy: email, enabledAt: now().toISOString() };
    await writeDetail(store, next, now());
    return { status: 200, body: { ok: true, admin, ...statusBody(next) } };
  }
  if (op === 'preview') {
    const today = arToday(now().getTime());
    const detail = await readDetail(store);
    const built = await buildFromStore(store, environment, http, { today, answers: detail.answers || {} });
    const pick = String(request.body?.seller || '').toLowerCase();
    const seller = pick ? built.sellers.find((row) => row.email === pick) : null;
    return { status: 200, body: { ok: true, today, ...previewSummary(built), mail: seller ? avisoMail(seller, { today }) : null } };
  }
  if (op === 'send') {
    const prueba = request.body?.prueba === true;
    if (!prueba) {
      if (request.body?.confirmar !== 'ENVIAR') return { status: 400, body: { error: 'Para mandarlo a los comerciales hay que confirmar.' } };
      const run = await realSend(store, environment, http, { now: now(), by: email, auto: false });
      return { status: run.error ? 502 : 200, body: { ok: !run.error, run } };
    }
    const today = arToday(now().getTime());
    const detail = await readDetail(store);
    const built = await buildFromStore(store, environment, http, { today, answers: detail.answers || {} });
    const pick = String(request.body?.seller || '').toLowerCase();
    const sellers = built.sellers.filter((row) => row.totals.clients > 0 && (!pick || row.email === pick));
    if (!sellers.length) return { status: 400, body: { error: 'No hay comerciales con clientes que deban.' } };
    const to = testAddress(environment) || email;
    const sent = await sendAll(sellers, { store, environment, http, today, prueba: true, to: () => to });
    const fresh = await readDetail(store);
    const run = { at: now().toISOString(), day: today, by: email, auto: false, prueba: true, to, from: sent.from || '', error: sent.error || '', results: sent.results || [], unassigned: built.unassigned.clients.length };
    await writeDetail(store, { ...fresh, runs: [run, ...(fresh.runs || [])].slice(0, MAX_RUNS) }, now());
    return { status: sent.error ? 502 : 200, body: { ok: !sent.error, run } };
  }
  return { status: 400, body: { error: 'Operación desconocida.' } };
}

/** Cron diario: manda el 1 y el 16 (o el próximo día hábil). Solo manda si el interruptor está prendido y lo automático no está en pausa. */
export async function avisoDeudasCron(request, environment = process.env, http = fetch, now = new Date(), { calendar = null } = {}) {
  const secret = environment.CRON_SECRET;
  if (!secret || !safeEqual(request.headers?.authorization || '', `Bearer ${secret}`)) return { status: 401, body: { error: 'No autorizado.' } };
  try {
    const store = db(environment, http);
    const detail = await readDetail(store);
    const today = arToday(now.getTime());
    // 5/12: el cron corre todos los días; sale el 1 y el 16 o, si caen en día no hábil, el próximo día hábil.
    const periodo = quincenaDe(today);
    const diaEnvio = await (calendar || workingDays({ store, http })).proximo(periodo, { incluir: true });
    const toca = avisoToca(detail, today, { periodo, diaEnvio });
    if (!toca.toca) return { status: 200, body: { ok: true, skipped: toca.motivo } };
    const pause = await readPause(environment, http);
    if (pause.paused) return { status: 200, body: { ok: true, skipped: 'Lo automático está en pausa.' } };
    const run = await realSend(store, environment, http, { now, by: 'automático', auto: true, periodo });
    return { status: 200, body: { ok: !run.error && run.results.every((row) => row.ok), error: run.error || undefined, sent: run.results.filter((row) => row.ok).length, errors: run.results.filter((row) => !row.ok).map((row) => `${row.email}: ${row.error}`) } };
  } catch (error) {
    return { status: 200, body: { ok: false, error: String(error?.message || error).slice(0, 300) } };
  }
}
