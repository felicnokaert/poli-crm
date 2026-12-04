// Mostrador en el menú (4/12, Felipe: «Mostrador sale de Ventas y va como módulo propio en Vender: Clientes, Presupuestos,
// Ventas, Mostrador; solo administradores y Ezequiel»). Como RRHH, NO es un permiso por perfil: no está en NAV_GROUPS ni
// en «Qué ve»; se suma al menú con withMostrador si la persona puede verlo. La base no cambia: mostrador_pedidos sigue
// protegida por puede_usar_mostrador() (administradores o module_access 'sales.mostrador' = true).
export const MOSTRADOR_VIEW = 'mostrador';
export const MOSTRADOR_GROUP = 'Vender';
export const MOSTRADOR_EMAILS = new Set(['ezequiel@grupopoliplast.com.ar']);

const norm = (email = '') => String(email || '').trim().toLowerCase();

/**
 * ¿Ve Mostrador? Un administrador lo ve mirando como administrador (o «como» Ezequiel); al «ver como» otro perfil no.
 * El resto, solo los mails de MOSTRADOR_EMAILS.
 */
export function canSeeMostrador({ email = '', isAdmin = false, previewRole = 'admin' } = {}) {
  if (isAdmin) {
    if (!previewRole || previewRole === 'admin') return true;
    const person = String(previewRole).startsWith('person:') ? norm(String(previewRole).slice(7)) : '';
    return MOSTRADOR_EMAILS.has(person);
  }
  return MOSTRADOR_EMAILS.has(norm(email));
}

/**
 * Saca Mostrador del menú y, si se puede ver, lo pone en «Vender» justo después de Ventas (o de Presupuestos / Clientes
 * si esas no están). Sin grupo «Vender», lo crea antes de «Productos y canales» (o al final).
 */
export function withMostrador(groups = [], canSee = false, item = null) {
  const sin = groups.map(([name, items]) => [name, items.filter(([id]) => id !== MOSTRADOR_VIEW)]).filter(([, items]) => items.length > 0);
  if (!canSee || !item) return sin;
  const index = sin.findIndex(([name]) => name === MOSTRADOR_GROUP);
  if (index >= 0) {
    return sin.map(([name, items], i) => {
      if (i !== index) return [name, items];
      const after = ['sales', 'quoter', 'clients'].map((id) => items.findIndex(([itemId]) => itemId === id)).find((at) => at >= 0);
      const at = after === undefined ? items.length : after + 1;
      return [name, [...items.slice(0, at), item, ...items.slice(at)]];
    });
  }
  const before = sin.findIndex(([name]) => !['Inicio', 'Gerencia'].includes(name));
  const at = before >= 0 ? before : sin.length;
  return [...sin.slice(0, at), [MOSTRADOR_GROUP, [item]], ...sin.slice(at)];
}
