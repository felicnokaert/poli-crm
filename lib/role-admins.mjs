// 30/11 (Felipe: «el administrador tiene el poder de todo y nombra a otros»): además de la lista fija
// (ADMIN_EMAILS), es administrador quien tenga el perfil «admin» en app_user_roles. authenticatedCorporateUser
// lee el perfil en CADA pedido y lo anota acá, así isAdminEmail (sincrónica) lo sabe para quien hizo el pedido.
// Solo los administradores pueden escribir app_user_roles (RLS), así que nadie se nombra solo.
import { EXPEDICION_EMAILS } from '../src/expedicion-accounts.mjs';
const roleAdmins = new Set();
const NEVER = new Set(EXPEDICION_EMAILS);

export function noteRole(email, role) {
  const who = String(email || '').trim().toLowerCase();
  if (role === 'admin' && !NEVER.has(who)) roleAdmins.add(who);
  else roleAdmins.delete(who);
}

export const isRoleAdmin = (email = '') => roleAdmins.has(String(email).trim().toLowerCase());

// 3/12 (seguridad): verificación en dos pasos. Quien activó el código de 6 números (TOTP) y entró solo con la
// contraseña (sesión «aal1») NO es administrador hasta completar el segundo paso. Quien no lo activó sigue igual.
const mfaPending = new Set();

export function noteMfa(email, pending) {
  const who = String(email || '').trim().toLowerCase();
  if (pending) mfaPending.add(who);
  else mfaPending.delete(who);
}

export const isMfaPending = (email = '') => mfaPending.has(String(email).trim().toLowerCase());
