// Poliplast App (26/11, Felipe: «acceso rápido: lo que más usamos, automático o editable»). Cuenta las veces que se
// abre cada pantalla y deja arriba del menú las fijadas (estrella) y después las más usadas, hasta 5.
const KEY = 'poliplast-app-acceso-rapido';
// 02/12 (Felipe: «decís hasta 4 y veo 5»): Acceso rápido muestra lo mismo que la barra de abajo del celular: 4.
export const QUICK_MAX = 4;
// 02/12 (Felipe: «dice hasta 3 y deja 5, y la sexta pisa y desordena»): un solo tope de fijadas, igual al de la barra de
// abajo del celular. Al llegar al tope no se pisa nada: hay que quitar una.
export const PIN_MAX = 4;
export const pinsFull = (value, id) => id !== 'dashboard' && !(value.pins || []).includes(id) && (value.pins || []).filter((item) => item !== 'dashboard').length >= PIN_MAX;

export function readQuick(storage = globalThis.localStorage) {
  try { const value = JSON.parse(storage?.getItem(KEY)); return value && typeof value === 'object' ? { uses: value.uses || {}, pins: value.pins || [] } : { uses: {}, pins: [] }; } catch { return { uses: {}, pins: [] }; }
}
export function saveQuick(value, storage = globalThis.localStorage) {
  try { storage?.setItem(KEY, JSON.stringify(value)); } catch { /* sin almacenamiento */ }
}
export function countUse(value, view) {
  return { ...value, uses: { ...(value.uses || {}), [view]: (Number(value.uses?.[view]) || 0) + 1 } };
}
// 3/12 (Felipe): Inicio no es un módulo que se fija: está siempre primero (barra de abajo y menú).
const FIXED = new Set(['dashboard']);
export function pinToggle(value, id) {
  if (FIXED.has(id)) return { ...value, pins: (value.pins || []).filter((item) => !FIXED.has(item)) };
  const pins = (value.pins || []).filter((item) => !FIXED.has(item));
  if (pins.includes(id)) return { ...value, pins: pins.filter((item) => item !== id) };
  if (pins.length >= PIN_MAX) return value;
  return { ...value, pins: [...pins, id] };
}
// Fijadas primero; después las más usadas (al menos 2 veces), sin Inicio (ya está arriba); solo las permitidas.
export function quickAccessIds(value, allowedIds = []) {
  const allowed = new Set(allowedIds);
  const pins = (value.pins || []).filter((id) => allowed.has(id) && id !== 'dashboard');
  const used = Object.entries(value.uses || {}).filter(([id, count]) => allowed.has(id) && id !== 'dashboard' && count >= 2 && !pins.includes(id)).sort((a, b) => b[1] - a[1]).map(([id]) => id);
  return [...pins, ...used].slice(0, QUICK_MAX);
}
