// Stock → Conciliar (7/12). Guarda las decisiones («es correcto el de la app» / «es correcto Contabilium», con nota), el
// pedido de reconteo (una tarea en la lista de Diego) y la foto semanal de la exactitud de inventario. Sin tablas nuevas:
// crm_system_status key 'stock-conciliacion' (lo lee el equipo; escribe solo el servidor). NUNCA escribe en Contabilium.
import { db } from './mercadolibre.mjs';
import { buildIntakeTask, insertIntakeTaskAtomically } from './tasks-intake.mjs';
import { serviceHeaders } from './corporate-auth.mjs';
import { cleanDecision, depotName, mergeAccuracy } from '../src/stock-reconcile.mjs';
import { isExpedicionEmail } from '../src/expedicion-accounts.mjs';

export const CONCILIAR_KEY = 'stock-conciliacion';
/** Quien hace el reconteo (Diego, jefe de depósito). Se cambia con STOCK_RECONTEO_EMAIL. */
export const RECONTEO_DEFAULT = 'diegoraul@grupopoliplast.com.ar';
/** Además de los administradores, deciden quién tiene razón Diego, Juan y David (los mismos de «Costos a mano»). */
export const DECIDEN = ['diegoraul@grupopoliplast.com.ar', 'juan@grupopoliplast.com.ar', 'david@grupopoliplast.com.ar'];

export async function readConciliar(store) {
  const rows = await store.select(`crm_system_status?select=detail&key=eq.${CONCILIAR_KEY}`).catch(() => []);
  const detail = rows?.[0]?.detail || {};
  return { decisions: detail.decisions && typeof detail.decisions === 'object' ? detail.decisions : {}, accuracy: detail.accuracy && typeof detail.accuracy === 'object' ? detail.accuracy : {} };
}

async function writeConciliar(store, detail) {
  // Máximo 3.000 decisiones (las más nuevas): alcanza de sobra para todo el catálogo por depósito.
  const entries = Object.entries(detail.decisions || {}).sort(([, a], [, b]) => String(b.at || '').localeCompare(String(a.at || ''))).slice(0, 3000);
  const clean = { decisions: Object.fromEntries(entries), accuracy: detail.accuracy || {} };
  await store.upsert('crm_system_status', [{ key: CONCILIAR_KEY, ok: true, last_run_at: new Date().toISOString(), detail: clean }]);
  return clean;
}

const arDay = (now = Date.now()) => new Date(now - 3 * 3600000).toISOString().slice(0, 10);
function nextWorkingDay(day) {
  const date = new Date(`${day}T12:00:00Z`);
  do date.setUTCDate(date.getUTCDate() + 1); while (date.getUTCDay() === 0 || date.getUTCDay() === 6);
  return date.toISOString().slice(0, 10);
}

/** La tarea de reconteo para la lista de Diego (mismo formato que las tareas automáticas; no se repite en la semana). */
export function reconteoTask(input = {}, caller = '', now = Date.now()) {
  const sku = String(input.sku || '').trim().toUpperCase();
  const slot = input.slot === 'mdq' ? 'mdq' : 'vd';
  const day = arDay(now);
  const diff = Number(input.diff);
  const detail = [
    `Stock app: ${input.app ?? '—'} · Contabilium: ${input.cb ?? '—'}${Number.isFinite(diff) ? ` · diferencia ${diff > 0 ? '+' : ''}${diff}` : ''}.`,
    input.cause ? `Causa probable: ${input.cause}.` : '',
    input.note ? `Nota: ${String(input.note).slice(0, 200)}` : '',
    `Lo pidió ${caller} desde Stock → Conciliar.`,
  ].filter(Boolean).join(' ');
  return {
    externalId: `reconteo-${sku}-${slot}-${day.slice(0, 7)}-${day.slice(8, 10) > '15' ? 2 : 1}`,
    origin: 'Stock · Conciliar',
    title: `Recontar ${sku}${input.name ? ` (${String(input.name).slice(0, 60)})` : ''} en ${depotName(slot)}`,
    description: detail,
    category: 'Reconteo',
    priority: Number(input.usd) >= 200 ? 'Alta' : 'Media',
    dueDate: nextWorkingDay(day),
  };
}

export async function userIdByEmail(environment, http, email) {
  for (let page = 1; page < 10; page += 1) {
    const response = await http(`${environment.SUPABASE_URL}/auth/v1/admin/users?page=${page}&per_page=200`, { headers: serviceHeaders(environment) });
    if (!response.ok) throw new Error(`No se pudo leer la lista de usuarios (HTTP ${response.status}).`);
    const body = await response.json();
    const users = body.users || [];
    const found = users.find((user) => String(user.email || '').toLowerCase() === email);
    if (found) return found.id;
    if (users.length < 200) break;
  }
  return '';
}

export async function stockConciliarAdmin(request, environment = process.env, http = fetch, { authenticate, isAdmin } = {}) {
  const caller = await authenticate(request, environment, http);
  if (!caller?.id) return { status: 401, body: { error: 'Sesión no autorizada.' } };
  const email = String(caller.email || '').toLowerCase();
  if (isExpedicionEmail(email)) return { status: 403, body: { error: 'Esta cuenta no concilia stock.' } };
  const store = db(environment, http);
  const op = request.body?.op || 'list';
  const canDecide = isAdmin(email) || DECIDEN.includes(email);
  if (op === 'list') return { status: 200, body: { ok: true, canDecide, ...(await readConciliar(store)) } };
  if (op === 'decide') {
    if (!canDecide) return { status: 403, body: { error: 'Deciden Diego, Juan, David o un administrador.' } };
    const { key, decision, error } = cleanDecision(request.body, email);
    if (error) return { status: 400, body: { error } };
    const current = await readConciliar(store);
    const previous = current.decisions[key] || {};
    const decisions = { ...current.decisions };
    if (!decision.choice && !decision.note && !previous.reconteoAt) delete decisions[key];
    else decisions[key] = { ...previous, ...decision };
    const saved = await writeConciliar(store, { ...current, decisions });
    return { status: 200, body: { ok: true, decisions: saved.decisions } };
  }
  if (op === 'reconteo') {
    const { key, error } = cleanDecision(request.body, email);
    if (error) return { status: 400, body: { error } };
    const target = String(environment.STOCK_RECONTEO_EMAIL || RECONTEO_DEFAULT).toLowerCase();
    const userId = await userIdByEmail(environment, http, target);
    if (!userId) return { status: 404, body: { error: `No encontré la cuenta de ${target} en la app.` } };
    const task = buildIntakeTask(reconteoTask(request.body, email), new Date().toISOString());
    const { wasNew } = await insertIntakeTaskAtomically(environment, userId, task, http);
    const current = await readConciliar(store);
    const decisions = { ...current.decisions, [key]: { ...(current.decisions[key] || {}), reconteoAt: new Date().toISOString(), reconteoBy: email } };
    const saved = await writeConciliar(store, { ...current, decisions });
    return { status: 200, body: { ok: true, wasNew, to: target, decisions: saved.decisions } };
  }
  if (op === 'accuracy') {
    // La foto semanal la guarda quien puede decidir al abrir la pantalla (como el Centro de mejoras).
    if (!canDecide) return { status: 200, body: { ok: true, skipped: true } };
    const snap = request.body?.snapshot || {};
    const pct = Number(snap.pct);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(snap.week || '')) || !Number.isFinite(pct) || pct < 0 || pct > 100) return { status: 400, body: { error: 'Foto inválida.' } };
    const clean = { week: snap.week, day: String(snap.day || '').slice(0, 10), pct, checked: Number(snap.checked) || 0, matching: Number(snap.matching) || 0, usd: Number(snap.usd) || 0, pending: Number(snap.pending) || 0, by: email };
    const current = await readConciliar(store);
    const saved = await writeConciliar(store, { ...current, accuracy: mergeAccuracy(current.accuracy, clean) });
    return { status: 200, body: { ok: true, accuracy: saved.accuracy } };
  }
  return { status: 400, body: { error: 'Operación desconocida.' } };
}
