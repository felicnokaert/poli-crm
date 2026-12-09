// Poliplast App (25/11): el asistente según los módulos de cada persona, decidido en el SERVIDOR.
// El navegador manda el contexto en partes etiquetadas con su módulo ({ module, text }); acá se sacan las partes
// de módulos que la persona no tiene (por su rol o porque Felipe se los quitó) y las herramientas que no le tocan.
// Así expedición nunca recibe, por ejemplo, cuánto compró un cliente, aunque el navegador lo mandara.
import { db } from './mercadolibre.mjs';
import { isAdminEmail } from './admin-users.mjs';
import { OPT_IN, ROLE_ACCESS_KEY, cleanRoleChanges, roleAllows, roleChildAllows } from '../src/poliplast-app-plan.mjs';
import { EXPEDICION_EMAILS, FICHAR_EMAILS } from '../src/expedicion-accounts.mjs';

// Herramientas del chat y el módulo que necesitan.
export const TOOL_MODULES = { crear_tarea: 'tasks', anotar_en_cliente: 'clients', redactar_mensaje: 'clients', guardar_respuesta: null };

// Cuentas compartidas con rol fijo aunque no se pueda leer la tabla (expedición nunca ve datos de ventas).
export const FIXED_ROLES = Object.fromEntries(EXPEDICION_EMAILS.map((email) => [email, 'expedicion']));

// Lee el rol (tabla app_user_roles, si existe) y los módulos quitados (module_access). Si no se puede leer,
// queda como hoy (sin recortes), salvo las cuentas con rol fijo.
export async function scopeFor(email, environment = process.env, http = fetch) {
  const who = String(email || '').toLowerCase();
  if (isAdminEmail(who)) return { admin: true, role: 'admin', denied: new Set(), known: true };
  const fixed = FIXED_ROLES[who] || null;
  try {
    const store = db(environment, http);
    const enc = encodeURIComponent(who);
    const [access, roles, profiles] = await Promise.all([
      store.select(`module_access?select=module,allowed&email=eq.${enc}`),
      store.select(`app_user_roles?select=role&email=eq.${enc}`).catch(() => []),
      // 02/12: lo que el administrador cambió en cada perfil (Equipo y cuentas → Perfiles).
      store.select(`crm_system_status?select=detail&key=eq.${ROLE_ACCESS_KEY}`).catch(() => []),
    ]);
    const roleChanges = cleanRoleChanges(profiles?.[0]?.detail);
    const denied = new Set((access || []).filter((row) => row.allowed === false).map((row) => String(row.module)));
    // 30/11: módulos sumados a mano por encima del rol (ej. Compras para Diego, que es jefe de depósito).
    const granted = new Set((access || []).filter((row) => row.allowed === true).map((row) => String(row.module)));
    const role = fixed || roles?.[0]?.role || null;
    if (role === 'admin') return { admin: true, role: 'admin', denied: new Set(), known: true };
    return { admin: false, role, email: who, denied, granted, roleChanges, known: true };
  } catch {
    return { admin: false, role: fixed, denied: new Set(), granted: new Set(), known: !fixed ? true : false };
  }
}

export function scopeAllows(scope, module) {
  if (!module) return true;
  if (!scope || scope.admin) return true;
  if (!scope.known) return false;
  if (scope.denied.has(module)) return false;
  if (scope.granted?.has(module)) return true;
  // 7/12: sin perfil asignado (cuenta que se registró sola) no usa nada hasta que un administrador le asigna uno.
  return scope.role ? roleAllows(scope.role, module, scope.roleChanges || {}) : false;
}

/** Módulo con rol obligatorio (Compras, Recibos): admin, o rol que lo trae, o sumado a mano; nunca si se lo quitaron. */
export function scopeHasModule(scope, module) {
  if (!scope) return false;
  if (scope.admin) return true;
  if (!scope.known || scope.denied?.has(module)) return false;
  if (scope.granted?.has(module)) return true;
  // 9/12: Fichar sigue la misma regla que la pantalla (team-access): la cuenta de Expedición de Villa Domínico lo tiene
  // aunque el perfil no lo traiga (antes la pantalla lo mostraba y el servidor decía «Esta cuenta no tiene Fichar»).
  if (module === 'fichar' && !('fichar' in ((scope.roleChanges || {})[scope.role] || {})) && scope.role === 'expedicion' && FICHAR_EMAILS.includes(String(scope.email || '').toLowerCase())) return true;
  return Boolean(scope.role) && roleAllows(scope.role, module, scope.roleChanges || {});
}

/** 06/12 (QA permisos): pestaña de un módulo («gerencia.resumen»). Mismo criterio que la pantalla (accessAllows):
 *  tiene que tener el módulo y la pestaña (de fábrica del perfil, sumada a mano, o no quitada). */
export function scopeHasChild(scope, key = '') {
  const [module] = String(key).split('.');
  if (!scopeHasModule(scope, module)) return false;
  if (scope.admin) return true;
  if (scope.denied?.has(key)) return false;
  if (scope.granted?.has(key)) return true;
  return roleChildAllows(scope.role, key, scope.roleChanges || {});
}

// 06/12 (pulido de Poli): una parte puede pedir una pestaña («gerencia.ventas», mismo criterio que la pantalla) o una
// lista de módulos (alcanza con uno: las métricas de cobranzas las ve quien tiene Academia o Cobros).
export function scopeAllowsPart(scope, module) {
  if (Array.isArray(module)) return module.length === 0 || module.some((one) => scopeAllowsPart(scope, one));
  if (!module) return true;
  if (!scope || scope.admin) return true;
  const key = String(module);
  if (key.includes('.')) {
    if (!scope.known) return false;
    if (scope.role) return scopeHasChild(scope, key);
    // Sin perfil (ve todo el menú): la pestaña sale salvo que se la hayan quitado o sea de las ocultas de fábrica.
    if (scope.denied?.has(key) || scope.denied?.has(key.split('.')[0])) return false;
    return Boolean(scope.granted?.has(key)) || !OPT_IN.has(key);
  }
  return scopeAllows(scope, module);
}

// Junta las partes permitidas. Si el navegador mandó solo texto (versión vieja), se usa tal cual solo para
// administradores o para quien no tiene rol ni módulos quitados (lo mismo que ve hoy).
export function scopedContext(body = {}, scope) {
  if (Array.isArray(body.contextParts)) {
    return body.contextParts
      .filter((part) => part && typeof part.text === 'string' && part.text.trim())
      .filter((part) => scopeAllowsPart(scope, part.module || null))
      .map((part) => part.text)
      .join('\n');
  }
  const unrestricted = !scope || scope.admin || (scope.known && !scope.role && scope.denied.size === 0);
  return unrestricted ? String(body.context || '') : '';
}

export function scopedTools(tools = [], scope) {
  return tools.filter((tool) => scopeAllows(scope, TOOL_MODULES[tool.name] ?? null));
}

// Una línea para el prompt: qué módulos tiene la persona, así no ofrece cosas de otros.
export function scopeNote(scope) {
  if (!scope || scope.admin) return '';
  const parts = [];
  if (scope.role) parts.push(`Rol de quien pregunta: ${scope.role}.`);
  parts.push('Solo hablá de los módulos que esta persona usa; si pregunta por datos de ventas, clientes o facturación que no están en el contexto, decile que no los tiene habilitados y que lo consulte con su responsable. Ayudala a usar sus pantallas.');
  return ` ${parts.join(' ')}`;
}
