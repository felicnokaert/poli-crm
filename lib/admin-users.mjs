// Borrado de usuarios por el administrador (Felipe). La lista sale de la función SQL admin_list_users();
// el borrado necesita la clave de servicio, por eso pasa por el servidor y no por el navegador.
import { authenticatedCorporateUser, serviceHeaders } from './corporate-auth.mjs';
import { isMfaPending, isRoleAdmin } from './role-admins.mjs';

// 06/12 (Felipe): Yuliani es Jefa de ventas, NO administradora (sale de esta lista y de las funciones SQL, migración 20261206_yuliani_no_admin).
export const ADMIN_EMAILS = ['felipe@grupopoliplast.com.ar', 'felipecnokaert@gmail.com'];
// Lista fija (siempre administradores) o perfil «Administrador» en Equipo y cuentas (ver role-admins.mjs).
export const isFixedAdmin = (email = '') => ADMIN_EMAILS.includes(String(email).trim().toLowerCase());
// Con la verificación en dos pasos activada y sin completar (sesión aal1), no es administrador.
export const isAdminEmail = (email = '') => (isFixedAdmin(email) || isRoleAdmin(email)) && !isMfaPending(email);

export async function deleteUser(request, environment = process.env, http = fetch) {
  const caller = await authenticatedCorporateUser(request, environment, http);
  if (!caller?.id) return { status: 401, body: { error: 'Sesión no autorizada.' } };
  if (!isAdminEmail(caller.email)) return { status: 403, body: { error: 'Solo un administrador puede borrar usuarios.' } };
  const userId = String(request.body?.userId || '').trim();
  // 9/12 (Felipe): confirmar el mail de alguien que se registró y no tiene casilla (Marcos). Mismo panel, op 'confirm'.
  if (request.body?.op === 'confirm') return confirmUser(userId, environment, http);
  // 2/12 (Felipe): «Equipo y cuentas» también borra con ✕ a quien todavía no se registró (solo su rol y permisos).
  const pendingEmail = String(request.body?.email || '').trim().toLowerCase();
  if (!userId && pendingEmail) return removePendingPerson(pendingEmail, caller, environment, http);
  if (!/^[0-9a-f-]{36}$/i.test(userId)) return { status: 400, body: { error: 'Usuario inválido.' } };
  if (userId === caller.id) return { status: 400, body: { error: 'No podés borrar tu propia cuenta.' } };

  const target = await http(`${environment.SUPABASE_URL}/auth/v1/admin/users/${userId}`, { headers: serviceHeaders(environment) });
  if (!target.ok) return { status: 404, body: { error: 'No encontré ese usuario.' } };
  const user = await target.json();
  if (isFixedAdmin(user.email) || isRoleAdmin(user.email)) return { status: 400, body: { error: 'No se puede borrar a un administrador. Primero cambiale el perfil.' } };
  const roleRows = await http(`${environment.SUPABASE_URL}/rest/v1/app_user_roles?select=role&email=eq.${encodeURIComponent(String(user.email || '').toLowerCase())}`, { headers: serviceHeaders(environment) }).then((r) => (r?.ok ? r.json() : [])).catch(() => []);
  if (Array.isArray(roleRows) && roleRows[0]?.role === 'admin') return { status: 400, body: { error: 'No se puede borrar a un administrador. Primero cambiale el perfil.' } };

  const removed = await http(`${environment.SUPABASE_URL}/auth/v1/admin/users/${userId}`, { method: 'DELETE', headers: serviceHeaders(environment) });
  if (!removed.ok) return { status: 502, body: { error: 'No se pudo borrar el usuario.' } };
  // Su descripción personal sale con él; su espacio de trabajo (workspace_states) queda guardado.
  await http(`${environment.SUPABASE_URL}/rest/v1/team_self_profiles?email=eq.${encodeURIComponent(String(user.email || '').toLowerCase())}`, { method: 'DELETE', headers: serviceHeaders(environment, { Prefer: 'return=minimal' }) });
  await clearRoleRows(String(user.email || '').toLowerCase(), environment, http);
  return { status: 200, body: { ok: true, email: user.email } };
}

// Rol y permisos de la persona: sin esto, después de borrarla seguía en la lista como «Todavía no se registró».
async function clearRoleRows(email, environment, http) {
  if (!email) return;
  for (const table of ['app_user_roles', 'module_access']) {
    await http(`${environment.SUPABASE_URL}/rest/v1/${table}?email=eq.${encodeURIComponent(email)}`, { method: 'DELETE', headers: serviceHeaders(environment, { Prefer: 'return=minimal' }) }).catch(() => null);
  }
}

async function removePendingPerson(email, caller, environment, http) {
  if (!/^[^@\s]+@[^@\s]+$/.test(email)) return { status: 400, body: { error: 'Mail inválido.' } };
  if (email === String(caller.email || '').toLowerCase()) return { status: 400, body: { error: 'No podés borrar tu propia cuenta.' } };
  if (isFixedAdmin(email) || isRoleAdmin(email)) return { status: 400, body: { error: 'No se puede borrar a un administrador. Primero cambiale el perfil.' } };
  const roleRows = await http(`${environment.SUPABASE_URL}/rest/v1/app_user_roles?select=role&email=eq.${encodeURIComponent(email)}`, { headers: serviceHeaders(environment) }).then((r) => (r?.ok ? r.json() : [])).catch(() => []);
  if (Array.isArray(roleRows) && roleRows[0]?.role === 'admin') return { status: 400, body: { error: 'No se puede borrar a un administrador. Primero cambiale el perfil.' } };
  await clearRoleRows(email, environment, http);
  return { status: 200, body: { ok: true, email } };
}

// 9/12 (Felipe: «Marcos no tiene el mail en casilla: que me avise que se registró y lo confirmamos»). Solo mails de la
// empresa; no toca la contraseña ni el perfil (sin perfil sigue «pendiente» hasta que se le asigne uno).
export async function confirmUser(userId, environment = process.env, http = fetch) {
  if (!/^[0-9a-f-]{36}$/i.test(String(userId || ''))) return { status: 400, body: { error: 'Usuario inválido.' } };
  const target = await http(`${environment.SUPABASE_URL}/auth/v1/admin/users/${userId}`, { headers: serviceHeaders(environment) });
  if (!target.ok) return { status: 404, body: { error: 'No encontré ese usuario.' } };
  const user = await target.json();
  const email = String(user.email || '').toLowerCase();
  if (!email.endsWith('@grupopoliplast.com.ar')) return { status: 400, body: { error: 'Solo se confirman mails @grupopoliplast.com.ar.' } };
  if (user.email_confirmed_at) return { status: 200, body: { ok: true, email, already: true } };
  const done = await http(`${environment.SUPABASE_URL}/auth/v1/admin/users/${userId}`, { method: 'PUT', headers: { ...serviceHeaders(environment), 'Content-Type': 'application/json' }, body: JSON.stringify({ email_confirm: true }) });
  if (!done.ok) return { status: 502, body: { error: 'No se pudo confirmar el mail.' } };
  return { status: 200, body: { ok: true, email } };
}
