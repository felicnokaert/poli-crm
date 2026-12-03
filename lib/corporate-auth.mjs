import { noteMfa, noteRole } from './role-admins.mjs';

const BACKUP_EMAIL = 'felipecnokaert@gmail.com';

export function isCorporateEmail(email = '') {
  const normalized = String(email).trim().toLowerCase();
  return normalized.endsWith('@grupopoliplast.com.ar') || normalized === BACKUP_EMAIL;
}

export async function authenticatedCorporateUser(request, environment = process.env, http = fetch) {
  const authorization = request.headers.authorization || '';
  if (!authorization.startsWith('Bearer ') || !environment.SUPABASE_URL || !environment.SUPABASE_SERVICE_ROLE_KEY) return null;
  const result = await http(`${environment.SUPABASE_URL}/auth/v1/user`, {
    headers: { Authorization: authorization, apikey: environment.SUPABASE_SERVICE_ROLE_KEY },
  });
  if (!result.ok) return null;
  const user = await result.json();
  // 4/11: el mail tiene que estar CONFIRMADO; si no, cualquiera que se registre con un mail de la empresa (sin ser dueño de esa casilla) entraría.
  if (!user.email_confirmed_at && !user.confirmed_at) return null;
  if (!isCorporateEmail(user.email)) return null;
  // 3/12: si activó la verificación en dos pasos y esta sesión no la completó, no tiene poderes de administrador.
  user.mfaPending = mfaPendingFor(user, authorization.slice(7));
  noteMfa(user.email, user.mfaPending);
  const role = await crmRoleOf(user.email, environment, http);
  user.crmRole = user.mfaPending && role === 'admin' ? '' : role;
  noteRole(user.email, user.crmRole);
  return user;
}

// Lo que dice el token (ya validado por Supabase en /auth/v1/user): acá solo se lee, no se confía en él para la identidad.
export function tokenClaims(token = '') {
  try {
    const part = String(token).split('.')[1] || '';
    return JSON.parse(Buffer.from(part.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8')) || {};
  } catch {
    return {};
  }
}

// Tiene un factor verificado (código de 6 números) y el token no llegó al nivel aal2.
export function mfaPendingFor(user = {}, token = '') {
  const verified = (Array.isArray(user.factors) ? user.factors : []).some((factor) => factor?.status === 'verified');
  return verified && tokenClaims(token).aal !== 'aal2';
}

// Perfil en app_user_roles (comercial, deposito, admin…). Si no se puede leer, sin perfil (no es administrador).
async function crmRoleOf(email, environment, http) {
  try {
    const result = await http(`${environment.SUPABASE_URL}/rest/v1/app_user_roles?select=role&email=eq.${encodeURIComponent(String(email).toLowerCase())}`, { headers: serviceHeaders(environment) });
    if (!result?.ok) return '';
    const rows = await result.json();
    return Array.isArray(rows) && rows[0]?.role ? String(rows[0].role) : '';
  } catch {
    return '';
  }
}

export function serviceHeaders(environment = process.env, extra = {}) {
  return {
    apikey: environment.SUPABASE_SERVICE_ROLE_KEY,
    Authorization: `Bearer ${environment.SUPABASE_SERVICE_ROLE_KEY}`,
    ...extra,
  };
}

