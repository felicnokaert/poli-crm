// RRHH en el menú (3/12). No es un módulo de permisos común: lo decide la base (puede_ver_rrhh) y no el perfil, así
// Karen y Diego lo ven aunque su perfil no sea de oficina, y nadie más lo ve aunque tenga «todo».
export const RRHH_VIEW = 'rrhh';
export const RRHH_GROUP = 'Administración';

// Saca RRHH del menú y, si la persona puede verlo, lo vuelve a poner al final de Administración (creando el grupo si
// su perfil no tenía ninguna pantalla de administración).
export function withRrhh(groups = [], canSee = false, item = null) {
  const sin = groups.map(([name, items]) => [name, items.filter(([id]) => id !== RRHH_VIEW)]).filter(([, items]) => items.length > 0);
  if (!canSee || !item) return sin;
  const index = sin.findIndex(([name]) => name === RRHH_GROUP);
  if (index >= 0) return sin.map(([name, items], i) => (i === index ? [name, [...items, item]] : [name, items]));
  const before = sin.findIndex(([name]) => name === 'Aprender' || name === 'Configuración');
  const at = before >= 0 ? before : sin.length;
  return [...sin.slice(0, at), [RRHH_GROUP, [item]], ...sin.slice(at)];
}
