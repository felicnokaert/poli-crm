// Gerencia v3 (02/12, Felipe): quién es vendedor y los objetivos mensuales por vendedor. Sin tablas nuevas:
// crm_system_status (lo lee el equipo, escribe solo el servidor), como company-days y role-access.
//   'vendedores-app'        detail { overrides: { IDVendedor: true|false }, by, at }   → escribe un administrador
//   'objetivos-vendedores'  detail { meses: { 'AAAA-MM': { claveVendedor: USD } }, by, at } → administrador o gerencia
// claveVendedor = mail de la cuenta, o «cb:<IDVendedor>» si no tiene cuenta (Ezequiel).
// 'read' también devuelve el perfil de cada cuenta (app_user_roles), que Gerencia no puede leer desde el navegador.
import { db } from './mercadolibre.mjs';
import { scopeFor, scopeHasModule } from './assistant-scope.mjs';

export const SELLERS_APP_KEY = 'vendedores-app';
export const GOALS_KEY = 'objetivos-vendedores';
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
// 04/12: también objetivos por razón social, unidad o familia: «vendedor|rs:poliplast», «vendedor|un:…», «vendedor|fa:…».
const SELLER_KEY = /^(cb:\d{1,12}|[a-z0-9._%+-]{1,64}@[a-z0-9.-]{1,120})(\|(rs|un|ru|fa):[a-z0-9 ._-]{1,40})?$/;

async function readDetail(store, key) {
  const rows = await store.select(`crm_system_status?select=detail&key=eq.${encodeURIComponent(key)}`).catch(() => []);
  return rows?.[0]?.detail && typeof rows[0].detail === 'object' ? rows[0].detail : {};
}
async function writeDetail(store, key, detail) {
  await store.upsert('crm_system_status', [{ key, ok: true, last_run_at: new Date().toISOString(), detail }]);
  return detail;
}

export function cleanOverrides(input = {}) {
  const out = {};
  for (const [id, value] of Object.entries(input || {})) {
    if (!/^\d{1,12}$/.test(String(id)) || typeof value !== 'boolean') continue;
    out[String(id)] = value;
  }
  return out;
}

/** Objetivos de UN mes: { claveVendedor: USD } (0 o vacío = sin objetivo, se borra). */
export function cleanGoals(input = {}) {
  const out = {};
  for (const [key, value] of Object.entries(input || {})) {
    const clean = String(key || '').trim().toLowerCase();
    if (!SELLER_KEY.test(clean)) continue;
    // Número tal cual; texto argentino «12.500,50» → 12500.5.
    const amount = typeof value === 'number' ? value : Number(String(value ?? '').trim().replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.'));
    if (Number.isFinite(amount) && amount > 0 && amount < 1e9) out[clean] = Math.round(amount * 100) / 100;
  }
  return out;
}

export async function gerenciaConfigAdmin(request, environment = process.env, http = fetch, { authenticate, isAdmin, scope = scopeFor } = {}) {
  const caller = await authenticate(request, environment, http);
  if (!caller?.id) return { status: 401, body: { error: 'Sesión no autorizada.' } };
  const mail = String(caller.email || '').toLowerCase();
  const admin = Boolean(isAdmin?.(mail));
  const who = admin ? { admin: true, role: 'admin' } : await scope(mail, environment, http);
  if (!admin && !scopeHasModule(who, 'gerencia')) return { status: 403, body: { error: 'Tu usuario no tiene Gerencia.' } };
  const canGoals = admin || who?.role === 'gerencia';
  const store = db(environment, http);
  const op = request.body?.op || 'read';
  if (op === 'read') {
    const [sellers, goals, roles] = await Promise.all([
      readDetail(store, SELLERS_APP_KEY),
      readDetail(store, GOALS_KEY),
      store.select('app_user_roles?select=email,role').catch(() => []),
    ]);
    const roleMap = {};
    for (const row of roles || []) if (row?.email) roleMap[String(row.email).toLowerCase()] = row.role || '';
    return { status: 200, body: { ok: true, overrides: cleanOverrides(sellers.overrides), meses: goals.meses || {}, roles: roleMap, canSellers: admin, canGoals, by: { sellers: sellers.by || '', goals: goals.by || '' } } };
  }
  const at = new Date().toISOString();
  if (op === 'save-sellers') {
    if (!admin) return { status: 403, body: { error: 'Solo un administrador marca quién es vendedor.' } };
    const detail = { overrides: cleanOverrides(request.body?.overrides), by: mail, at };
    await writeDetail(store, SELLERS_APP_KEY, detail);
    return { status: 200, body: { ok: true, overrides: detail.overrides } };
  }
  if (op === 'save-goals') {
    if (!canGoals) return { status: 403, body: { error: 'Solo administración o gerencia cargan objetivos.' } };
    const month = String(request.body?.month || '');
    if (!MONTH.test(month)) return { status: 400, body: { error: 'Elegí el mes (AAAA-MM).' } };
    const current = await readDetail(store, GOALS_KEY);
    const meses = { ...(current.meses || {}) };
    const goals = cleanGoals(request.body?.goals);
    if (Object.keys(goals).length) meses[month] = goals; else delete meses[month];
    // Se guardan como mucho 36 meses (los más nuevos).
    const kept = Object.fromEntries(Object.entries(meses).sort(([a], [b]) => b.localeCompare(a)).slice(0, 36));
    await writeDetail(store, GOALS_KEY, { meses: kept, by: mail, at });
    return { status: 200, body: { ok: true, meses: kept } };
  }
  return { status: 400, body: { error: 'Operación desconocida.' } };
}
