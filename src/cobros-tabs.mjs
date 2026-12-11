// Qué pestañas de Cobros ve cada persona (11/12). Las pestañas que se juntaron en una (Recibos = Recibos emitidos +
// Historial de cobranzas + Cruce con el diario) respetan lo que ya estaba tildado: quien veía cualquiera de las viejas ve
// la nueva, salvo que un administrador le saque la nueva a mano. Entrenamiento y Diagnóstico solo los ve Felipe.
import { accessAllows, childKey } from './team-access.mjs';
import { getRoleChanges } from './poliplast-app-plan.mjs';
import { COBROS_LEGADO, COBROS_TAB_NUEVA } from './cobros-tab-list.mjs';

export function cobrosTabPermitida(access, id, label) {
  if (!access) return true;
  if (!accessAllows(access, 'recibos', label)) return false;
  const viejas = COBROS_LEGADO[id];
  if (!viejas) return true;
  const key = childKey('recibos', label);
  const cambios = access.roleChanges || getRoleChanges();
  const tocada = key in (access.overrides || {}) || Boolean(access.role && cambios?.[access.role] && key in cambios[access.role]);
  return tocada || viejas.some((vieja) => accessAllows(access, 'recibos', vieja));
}

/** La pestaña guardada en el navegador, pasada a la nueva si era una de las que se juntaron o salieron. */
export const cobrosTabGuardada = (id) => COBROS_TAB_NUEVA[id] || id;
