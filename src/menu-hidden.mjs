// 06/12 (Felipe: «quiero usarlo tranquilo y sacarme módulos que no quiero ver»): «Mi menú».
// Cada persona oculta para SÍ misma pantallas del menú (id del módulo: 'stock', 'conteo'…) o pestañas (clave
// 'módulo.pestaña', la misma de los permisos: 'mercadolibre.dinero'). NO cambia permisos ni afecta a nadie más: solo
// lo que esa persona ve en su menú y en las pestañas. Se guarda en su espacio de trabajo (data.menuHidden =
// { ids: [...], updatedAt }) y la sigue en la compu y en el celular (mergeWorkspaceState: gana el cambio más reciente).
import { PERMISSION_ONLY } from './poliplast-app-plan.mjs';
import { childKey, tabSubs } from './team-access.mjs';

// Inicio y Perfil no se pueden ocultar (siempre hay que poder volver y deshacer).
export const NEVER_HIDDEN = new Set(['dashboard', 'profile']);

export function normalizeMenuHidden(raw) {
  const value = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const ids = (Array.isArray(value.ids) ? value.ids : [])
    .map((id) => String(id || '').trim())
    .filter((id) => /^[a-z0-9]+(\.[a-z0-9-]+)?$/i.test(id) && !NEVER_HIDDEN.has(id) && !PERMISSION_ONLY.has(id));
  return { ids: [...new Set(ids)].slice(0, 300), ...(value.updatedAt ? { updatedAt: String(value.updatedAt) } : {}) };
}

export const hiddenSet = (raw) => new Set(normalizeMenuHidden(raw).ids);
export const hiddenCount = (raw) => normalizeMenuHidden(raw).ids.length;

const stamp = (ids, now) => ({ ids, updatedAt: now || new Date().toISOString() });

// Muestra u oculta una pantalla o pestaña (key = 'stock' o 'stock.full').
export function toggleHidden(raw, key, now) {
  const { ids } = normalizeMenuHidden(raw);
  if (NEVER_HIDDEN.has(key) || PERMISSION_ONLY.has(key)) return normalizeMenuHidden(raw);
  return stamp(ids.includes(key) ? ids.filter((id) => id !== key) : [...ids, key], now);
}

// «Mostrar todo»: vuelve a ver todo lo que tiene permitido.
export const showAll = (now) => stamp([], now);

// Saca del menú las pantallas ocultas ([nombre, items] → mismo formato). Los grupos vacíos desaparecen.
export function applyMenuHidden(groups = [], raw) {
  const hidden = hiddenSet(raw);
  if (!hidden.size) return groups;
  return groups
    .map(([name, items]) => [name, items.filter(([id]) => NEVER_HIDDEN.has(id) || !hidden.has(id))])
    .filter(([, items]) => items.length > 0);
}

// Gana el cambio más reciente (compu y celular): mergeMenuHidden vive en workspace.mjs.
export { mergeMenuHidden } from './workspace.mjs';

// Lo que la persona puede personalizar: grupos del menú con sus pantallas permitidas y, de cada una, sus pestañas
// permitidas (si tiene 2 o más). `allowsView(id)` = puede ver la pantalla; `allowsTab(module, label)` = la pestaña
// (sin tener en cuenta lo que ya ocultó). extra = pantallas que van como pestaña de otra ([padre, id, rótulo]).
export function menuChoices(groups = [], { allowsView = () => true, allowsTab = () => true, extra = [] } = {}) {
  const parentOf = new Map(extra.map(([parent, childId]) => [childId, parent]));
  return groups
    .map(([group, items]) => [group, items.flatMap(([id, label]) => {
      if (NEVER_HIDDEN.has(id) || !allowsView(id)) return [];
      // Conteo, Dosificado… van como pestaña de Stock si la persona ve Stock (igual que en el menú).
      if (parentOf.has(id) && allowsView(parentOf.get(id))) return [];
      const tabs = tabSubs(id).filter((tab) => allowsTab(id, tab)).map((tab) => ({ key: childKey(id, tab), label: tab }))
        .filter((tab) => !PERMISSION_ONLY.has(tab.key));
      const inner = extra.filter(([parent, childId]) => parent === id && allowsView(childId)).map(([, childId, childLabel]) => ({ key: childId, label: childLabel, screen: true }));
      return [{ id, label, tabs: [...inner, ...(tabs.length > 1 ? tabs : [])] }];
    })])
    .filter(([, items]) => items.length > 0);
}
