// 30/11 (Felipe: «el administrador tiene el poder de todo y nombra a otros»): además de la lista fija
// (ADMIN_EMAILS), es administrador quien tenga el perfil «admin» en app_user_roles. authenticatedCorporateUser
// lee el perfil en CADA pedido y lo anota acá, así isAdminEmail (sincrónica) lo sabe para quien hizo el pedido.
// Solo los administradores pueden escribir app_user_roles (RLS), así que nadie se nombra solo.
const roleAdmins = new Set();
const NEVER = new Set(['expedicion@grupopoliplast.com.ar']);

export function noteRole(email, role) {
  const who = String(email || '').trim().toLowerCase();
  if (role === 'admin' && !NEVER.has(who)) roleAdmins.add(who);
  else roleAdmins.delete(who);
}

export const isRoleAdmin = (email = '') => roleAdmins.has(String(email).trim().toLowerCase());
