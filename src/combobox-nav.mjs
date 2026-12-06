// Buscador con desplegable (6/12, Felipe): al escribir 2 o 3 letras aparecen pocas coincidencias, se eligen con
// flechas + Enter o con un toque. Estas cuentas son comunes al buscador de productos y al de clientes del Mostrador.
export const MIN_LETTERS = 2;
export const MAX_OPTIONS = 10;

export const wantsOptions = (text = '') => String(text || '').trim().length >= MIN_LETTERS;

/** Recorta la lista a lo que entra en el desplegable (nada si todavía hay pocas letras). */
export function topOptions(list = [], text = '', max = MAX_OPTIONS) {
  return wantsOptions(text) ? list.slice(0, max) : [];
}

/** Tecla → nuevo índice resaltado (-1 = ninguno). Vuelve al otro extremo al pasarse. */
export function moveActive(current, key, length) {
  if (!length) return -1;
  if (key === 'ArrowDown') return current < 0 || current >= length - 1 ? 0 : current + 1;
  if (key === 'ArrowUp') return current <= 0 ? length - 1 : current - 1;
  if (key === 'Home') return 0;
  if (key === 'End') return length - 1;
  return current;
}
