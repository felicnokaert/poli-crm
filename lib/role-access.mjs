// 02/12 (Felipe: «en Equipo y cuentas, un módulo de PERFILES: asignar a cada perfil qué puede ver y qué no»).
// Lo que el administrador cambia de cada perfil se guarda SIN tablas nuevas en crm_system_status key «role-access»
// (detail = { perfil: { módulo o módulo.sub: true|false } }, solo lo que difiere de fábrica). El equipo lo lee
// directo de la base (política de lectura de crm_system_status); escribe solo el servidor y solo un administrador.
import { db } from './mercadolibre.mjs';
import { ROLE_ACCESS_KEY, cleanRoleChanges } from '../src/poliplast-app-plan.mjs';

export async function readRoleChanges(store) {
  const rows = await store.select(`crm_system_status?select=detail&key=eq.${ROLE_ACCESS_KEY}`).catch(() => []);
  return cleanRoleChanges(rows?.[0]?.detail);
}

export async function roleAccessAdmin(request, environment = process.env, http = fetch, { authenticate, isAdmin } = {}) {
  const caller = await authenticate(request, environment, http);
  if (!caller?.id) return { status: 401, body: { error: 'Sesión no autorizada.' } };
  const store = db(environment, http);
  const op = request.body?.op || 'list';
  if (op === 'list') return { status: 200, body: { ok: true, changes: await readRoleChanges(store) } };
  if (!isAdmin(caller.email)) return { status: 403, body: { error: 'Solo un administrador cambia lo que ve cada perfil.' } };
  if (op === 'save') {
    const changes = cleanRoleChanges(request.body?.changes);
    await store.upsert('crm_system_status', [{ key: ROLE_ACCESS_KEY, ok: true, last_run_at: new Date().toISOString(), detail: changes }]);
    return { status: 200, body: { ok: true, changes } };
  }
  return { status: 400, body: { error: 'Operación desconocida.' } };
}
