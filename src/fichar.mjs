// 7/12: textos y lógica pura de Depósito → Fichar (pantalla src/FicharApp.jsx, servidor lib/fichar.mjs).
// El texto de consentimiento es el mismo del fichero anterior (la cara es un dato biométrico sensible, ley 25.326).
export const CONSENTIMIENTO = 'Acepto que se capture mi rostro (solo se guardan datos matemáticos, nunca fotos) para verificar mi identidad al fichar.';

export const TEXTO_BOTON = {
  Entrada: 'Marcar entrada',
  'Salida almuerzo': 'Salida a almorzar',
  'Vuelta almuerzo': 'Vuelta de almorzar',
  Salida: 'Marcar salida',
};

const sinAcento = (s = '') => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Lista para elegir el nombre: los del depósito primero, filtrada por lo que se escribe (cualquier palabra). */
export function filtrarPersonas(personas = [], texto = '', deposito = '') {
  const buscadas = sinAcento(texto).split(/\s+/).filter(Boolean);
  return personas
    .filter((p) => buscadas.every((w) => sinAcento(p.nombre).includes(w)))
    .sort((a, b) => (deposito ? Number(b.deposito === deposito) - Number(a.deposito === deposito) : 0) || a.nombre.localeCompare(b.nombre, 'es'));
}
