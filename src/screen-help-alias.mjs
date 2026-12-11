// 11/12 (velocidad): lo mínimo que necesita la barra de arriba para el «?» de cada pantalla. Los textos de ayuda
// (src/screen-help.mjs, ~85 kB) se bajan recién al tocar el «?».

// Pantallas que se abren con otro nombre o redirigen: a qué módulo pertenecen.
export const VIEW_ALIAS = { mejoras: 'productos', techdocs: 'academy', techdocs2: 'academy' };
export const helpModuleFor = (view = '') => VIEW_ALIAS[view] || view;

/** Textos de las pestañas seleccionadas dentro de la pantalla (se leen al tocar el «?», antes de abrir la ayuda). */
export function selectedTabTexts(root = typeof document !== 'undefined' ? document.getElementById('contenido') : null) {
  if (!root) return [];
  return [...root.querySelectorAll('[role="tab"][aria-selected="true"]')].map((element) => element.textContent || '');
}
