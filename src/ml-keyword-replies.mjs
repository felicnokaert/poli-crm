// 11/12 (comparativa con los líderes de Mercado Libre: «respuestas por palabra clave, con aprobación»). Reglas fijas que
// arma un administrador: si la pregunta tiene TODAS las palabras de una regla, la sugerencia propone esa respuesta primero.
// Nunca se manda sola: la persona toca «Usar» y después «Responder». Sin IA y sin costo. Lo usan la pantalla y el servidor.
import { plainText } from './ml-question-suggest.mjs';

export const RULES_KEY = 'ml-respuestas-clave';
export const MAX_RULES = 60;

const palabras = (texto = '') => [...new Set(String(texto || '').split(/[,;\n]+/).map((p) => plainText(p).trim()).filter(Boolean))].slice(0, 6);

export function cleanRules(list = []) {
  return (Array.isArray(list) ? list : []).map((r, i) => ({
    id: String(r?.id || `r${i}-${Date.now().toString(36)}`).slice(0, 40),
    palabras: Array.isArray(r?.palabras) ? palabras(r.palabras.join(',')) : palabras(r?.palabras),
    respuesta: String(r?.respuesta || '').trim().slice(0, 1800),
    activa: r?.activa !== false,
  })).filter((r) => r.palabras.length && r.respuesta).slice(0, MAX_RULES);
}

/** La regla que corresponde a la pregunta (la que pide más palabras, si coinciden varias) o null. */
export function matchRule(question = '', rules = []) {
  const texto = ` ${plainText(question).replace(/[^a-z0-9ñ]+/g, ' ')} `;
  // Palabras cortas (A, B, 3M) tienen que estar enteras; las largas alcanzan con el comienzo (factura → facturan).
  const tiene = (p) => { const w = p.replace(/[^a-z0-9ñ]+/g, ' ').trim(); return w.length <= 2 ? texto.includes(` ${w} `) : texto.includes(` ${w}`); };
  return cleanRules(rules).filter((r) => r.activa && r.palabras.every(tiene)).sort((a, b) => b.palabras.length - a.palabras.length)[0] || null;
}
