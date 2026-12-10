// Gerencia → Explorar → «Mandame esto cada lunes» (07/12). Cada persona (administradores y Gerencia) guarda vistas para
// recibirlas por mail; se mandan SOLO a su propia casilla (nunca a otra), desde info@ (lib/company-mailbox.mjs), el lunes
// o, si el lunes no es día hábil, el primer día hábil de esa semana (lib/working-day.mjs), desde las 8 argentinas.
// Sin cron nuevo de Vercel (ya hay 80): lo dispara el cron de alertas, que corre cada hora (lib/crm-alerts.mjs alertsCron).
// Se guarda en crm_system_status key 'explorar-envios' (sin tabla nueva). Solo lee ventas; respeta la pausa global.
import { db } from './mercadolibre.mjs';
import { serviceHeaders } from './corporate-auth.mjs';
import { scopeFor } from './assistant-scope.mjs';
import { senderFor } from './company-mailbox.mjs';
import { buildRawMessage, gmailEnabled, refreshAccessToken, sendMessage } from './gmail.mjs';
import { horaAR, workingDays } from './working-day.mjs';
import { arToday } from '../src/ar-date.mjs';
import {
  DEFAULT_NO_VENDEDORES, MEASURE, SCHEDULE_FROM_HOUR, SCHEDULE_KEY, buildView, comparePeriod, encodeSpec, normalizeSpec,
  resolvePeriod, scheduleDue, viewMail, weekOf,
} from '../src/explore.mjs';

const MAX_PER_PERSON = 10;
const APP_URL = 'https://app.grupopoliplast.com.ar';

export async function readSchedules(store) {
  try {
    const [row] = await store.select(`crm_system_status?select=detail&key=eq.${SCHEDULE_KEY}`);
    return Array.isArray(row?.detail?.items) ? row.detail.items : [];
  } catch { return []; }
}
const writeSchedules = (store, items, extra = {}) => store.upsert('crm_system_status', [{ key: SCHEDULE_KEY, ok: true, last_run_at: new Date().toISOString(), detail: { items, ...extra } }]);

/** Filas de gerencia_explorar con la clave de servicio (el envío corre en el servidor). */
export async function explorarRows(spec, period, environment = process.env, http = fetch) {
  const response = await http(`${environment.SUPABASE_URL}/rest/v1/rpc/gerencia_explorar`, {
    method: 'POST',
    headers: serviceHeaders(environment, { 'Content-Type': 'application/json' }),
    body: JSON.stringify({ desde: period.from, hasta: period.to, dim1: spec.dim, dim2: spec.dim2 || '', filtros: spec.filters || {}, no_vendedores: DEFAULT_NO_VENDEDORES }),
  });
  if (!response.ok) {
    const text = await response.text().catch(() => '');
    throw new Error(/PGRST202|could not find the function/i.test(text) ? 'falta aplicar la función gerencia_explorar en la base' : `la base respondió ${response.status}`);
  }
  return response.json();
}

/** Arma el mail de una vista guardada (solo ventas: deuda y cobros se ven en la app). */
export async function mailFor(item, { environment = process.env, http = fetch, today = arToday() } = {}) {
  const { spec } = normalizeSpec(item.spec);
  if (MEASURE[spec.measure].source !== 'ventas') throw new Error('por mail solo van las vistas de ventas');
  const period = resolvePeriod(spec, today);
  const cmp = comparePeriod(period, spec.compare);
  const store = db(environment, http);
  const [rows, compareRows, names] = await Promise.all([
    explorarRows(spec, period, environment, http),
    cmp ? explorarRows(spec, cmp, environment, http) : null,
    store.select('crm_system_status?select=detail&key=eq.contabilium-vendedores').then((r) => r?.[0]?.detail?.names || {}).catch(() => ({})),
  ]);
  const view = buildView(rows, spec, { compareRows, period, comparePeriod: cmp, names, fold: false });
  return viewMail(view, { ...spec, name: item.name || spec.name }, { period, link: `${APP_URL}/#explorar=${encodeSpec(spec)}` });
}

async function deliver(store, to, mail, environment, http) {
  if (!gmailEnabled(environment)) throw new Error('Gmail sin configurar en el servidor');
  const sender = await senderFor(store, { environment });
  if (!sender.account) throw new Error(sender.aviso || 'info@ no está conectada');
  const accessToken = await refreshAccessToken({ refreshToken: sender.account.refresh_token, clientId: environment.GOOGLE_CLIENT_ID, clientSecret: environment.GOOGLE_CLIENT_SECRET }, http);
  await sendMessage({ accessToken, raw: buildRawMessage({ from: sender.from, to, subject: mail.subject, body: mail.body }) }, http);
}

/** Lo llama el cron de alertas (cada hora): manda lo que toca esta semana. */
export async function sendDueSchedules({ environment = process.env, http = fetch, now = Date.now(), calendar = null } = {}) {
  const store = db(environment, http);
  const items = await readSchedules(store);
  if (!items.length) return { ok: true, vistas: 0 };
  try {
    const [pause] = await store.select('crm_system_status?select=detail&key=eq.automations-pause');
    if (pause?.detail?.paused) return { ok: true, skipped: 'lo automático está en pausa' };
  } catch { /* sigue */ }
  if (horaAR(now) < SCHEDULE_FROM_HOUR) return { ok: true, skipped: 'antes de las 8' };
  const cal = calendar || workingDays({ store, http });
  const today = arToday(now);
  const hoy = await cal.hoy(now);
  const esHabil = (day) => (day === today ? Boolean(hoy.habil) : true);
  const due = items.filter((item) => scheduleDue(item, today, esHabil));
  if (!due.length) return { ok: true, enviadas: 0 };
  const results = {};
  for (const item of due.slice(0, 8)) {
    try { await deliver(store, item.email, await mailFor(item, { environment, http, today }), environment, http); results[item.id] = { ok: true }; }
    catch (error) { results[item.id] = { ok: false, error: String(error?.message || error).slice(0, 160) }; }
  }
  const week = weekOf(today);
  const fresh = await readSchedules(store);
  const next = fresh.map((item) => (results[item.id] ? { ...item, lastWeek: results[item.id].ok ? week : item.lastWeek, lastError: results[item.id].ok ? '' : results[item.id].error, lastAt: new Date(now).toISOString() } : item));
  await writeSchedules(store, next);
  const errors = Object.entries(results).filter(([, r]) => !r.ok).map(([id, r]) => `${id}: ${r.error}`);
  return { ok: errors.length === 0, enviadas: Object.values(results).filter((r) => r.ok).length, ...(errors.length ? { errors } : {}) };
}

/** action 'explorar': ops list, save, delete y send-now (mandarse la vista ahora, de prueba). Administradores y Gerencia. */
export async function exploreAdmin(request, environment = process.env, http = fetch, { authenticate, isAdmin, scope = scopeFor } = {}) {
  const caller = await authenticate(request, environment, http);
  if (!caller?.id) return { status: 401, body: { error: 'Sesión no autorizada.' } };
  const mail = String(caller.email || '').toLowerCase();
  const admin = Boolean(isAdmin?.(mail));
  const who = admin ? { role: 'admin' } : await scope(mail, environment, http);
  if (!admin && who?.role !== 'gerencia') return { status: 403, body: { error: 'Solo administradores y Gerencia.' } };
  const store = db(environment, http);
  const op = request.body?.op || 'list';
  const items = await readSchedules(store);
  const mine = (list) => list.filter((item) => item.email === mail).map(({ email: _email, ...item }) => item);
  if (op === 'list') return { status: 200, body: { ok: true, items: mine(items) } };
  if (op === 'save') {
    const { spec } = normalizeSpec(request.body?.spec);
    if (MEASURE[spec.measure].source !== 'ventas') return { status: 400, body: { error: 'Por mail solo van las vistas de ventas (deuda y cobros se miran en la app).' } };
    if (items.filter((item) => item.email === mail).length >= MAX_PER_PERSON) return { status: 400, body: { error: `Ya tenés ${MAX_PER_PERSON} vistas programadas: sacá alguna primero.` } };
    const item = { id: `x${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, email: mail, name: String(request.body?.name || '').trim().slice(0, 80), spec, dia: 'lunes', created: new Date().toISOString(), lastWeek: '' };
    await writeSchedules(store, [...items, item]);
    return { status: 200, body: { ok: true, items: mine([...items, item]) } };
  }
  if (op === 'delete') {
    const id = String(request.body?.id || '');
    const next = items.filter((item) => !(item.id === id && item.email === mail));
    await writeSchedules(store, next);
    return { status: 200, body: { ok: true, items: mine(next) } };
  }
  if (op === 'send-now') {
    const { spec } = normalizeSpec(request.body?.spec);
    try {
      await deliver(store, mail, await mailFor({ spec, name: String(request.body?.name || '') }, { environment, http }), environment, http);
      return { status: 200, body: { ok: true, para: mail } };
    } catch (error) { return { status: 200, body: { ok: false, error: `No salió: ${String(error?.message || error).slice(0, 200)}` } }; }
  }
  return { status: 400, body: { error: 'Operación desconocida.' } };
}
