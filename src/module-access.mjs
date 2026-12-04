import { ownsFelipeTools } from './personal-tools.mjs';
import { ML_TABS, RADAR_TABS } from './screen-tabs.mjs';
// Permisos por módulo y submódulo (24/10). Por defecto todos ven todo; la tabla module_access guarda solo lo que se
// le quitó a alguien. Los administradores ven siempre todo. Perfil y Datos no se pueden quitar (cada uno maneja lo suyo).
// Ojo: esto controla lo que muestra la app. Lo que protege los datos de verdad son las reglas de la base (RLS).
import { isChannelAdmin } from './user-channels.mjs';

export const MODULES = [
  { id: 'dashboard', label: 'Inicio' },
  { id: 'inbox', label: 'Por revisar' },
  { id: 'tasks', label: 'Tareas' },
  { id: 'sales', label: 'Ventas' },
  { id: 'quoter', label: 'Presupuestos' },
  { id: 'entregas', label: 'Entregas' },
  { id: 'stock', label: 'Stock' },
  { id: 'prospecting', label: 'Prospección' },
  { id: 'conversations', label: 'Historial' },
  { id: 'productos', label: 'Productos' },
  // 03/12: RADAR. Claves radar.ml / radar.shopify / radar.directa (del id de cada canal, no del rótulo).
  { id: 'radar', label: 'RADAR', children: RADAR_TABS.filter((tab) => tab.que).map((tab) => [tab.id, tab.que]) },
  {
    id: 'mercadolibre', label: 'Mercado Libre',
    // 03/12: rótulos de «Qué ve» (src/screen-tabs.mjs ML_TABS); las claves guardadas no cambian.
    children: ML_TABS.map((tab) => [tab.id, tab.que]),
  },
  {
    id: 'shopify', label: 'Shopify',
    children: [['resumen', 'Resumen'], ['mejorar', 'Qué mejorar'], ['faltan', 'Faltan en Shopify'], ['operacion', 'Operación'], ['ordenar', 'Ordenar catálogo']],
  },
  { id: 'clients', label: 'Clientes y contactos' },
  { id: 'map', label: 'Mapa' },
  { id: 'academy', label: 'Academia' },
  { id: 'pdf', label: 'Editor de PDF' },
];

export const ALWAYS_ALLOWED = ['profile', 'settings'];

// Solo administradores (Felipe, 21/11): Por revisar es de Felipe e Historial (WhatsApp) queda para más adelante.
// 28/11 (producción): «Cómo queda la app», «Equipo y cuentas» y «Avisos del equipo» también son solo de administradores.
export const ADMIN_ONLY = ['inbox', 'conversations', 'plan', 'team', 'avisos'];
// 1/12 (Felipe: «dejámelo para mí SOLO»): Prospección era solo Felipe. 03/12 (Felipe: «sacá los candados»): ya no se
// fija acá; arranca oculta para todos y se habilita tildándola en «Qué ve» (OWNER_KEYS en team-access.mjs).
export const OWNER_ONLY = [];

// 30/11 (Felipe): Por revisar e Historial quedan ocultos para todos (también administradores) hasta que
// WhatsApp funcione con una o dos cuentas de prueba; si no, confunden. Para volver a mostrarlos: vaciar la lista.
export const PAUSED_MODULES = ['inbox', 'conversations'];

export const moduleKey = (module, child = '') => (child ? `${module}.${child}` : module);

// Conjunto de claves quitadas a una persona a partir de las filas de la tabla.
export function deniedSet(rows = []) {
  return new Set((Array.isArray(rows) ? rows : []).filter((row) => row && row.allowed === false).map((row) => String(row.module)));
}

export function canSee(email, denied, module, child = '') {
  if (PAUSED_MODULES.includes(module)) return false;
  // 2/12 (Felipe): «Datos y conexiones» no les interesa a los administradores que no son él (dueño y programador).
  if (module === 'settings' && isChannelAdmin(email) && !ownsFelipeTools(email)) return false;
  if (ALWAYS_ALLOWED.includes(module) || isChannelAdmin(email)) return true;
  if (ADMIN_ONLY.includes(module)) return false;
  if (!(denied instanceof Set) || denied.size === 0) return true;
  if (denied.has(module)) return false;
  return child ? !denied.has(moduleKey(module, child)) : true;
}

// Para el menú: saca los grupos que quedan vacíos.
export function filterNav(groups, email, denied) {
  return groups
    .map(([name, items]) => [name, items.filter(([id]) => canSee(email, denied, id))])
    .filter(([, items]) => items.length > 0);
}

// Primera pantalla permitida (por si la guardada ya no se puede ver).
export function firstAllowedView(email, denied, preferred = 'dashboard') {
  if (canSee(email, denied, preferred)) return preferred;
  return MODULES.find((module) => canSee(email, denied, module.id))?.id || 'profile';
}

// Filas a guardar al cambiar un permiso: se borra la excepción al volver a permitir (la tabla guarda solo lo quitado).
export function accessChange(email, key, allowed) {
  return allowed
    ? { op: 'delete', email: String(email).toLowerCase(), module: key }
    : { op: 'upsert', row: { email: String(email).toLowerCase(), module: key, allowed: false, updated_at: new Date().toISOString() } };
}
