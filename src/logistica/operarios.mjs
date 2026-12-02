// 02/12 (testeo por perfil): el mismo preparador aparecía con tres nombres («Juan M.», «JUAN MANUEL», «Juan») según la
// pantalla, y los reportes y Reclamos salían partidos. Un solo nombre por persona: el de la lista de operarios de Entregas
// (entregas_config.operadores), con alias. Se normaliza AL LEER (escaneos, ubicaciones, reclamos); los datos viejos no se
// reescriben. Lógica pura.
export const OPERARIOS = ['Marcos', 'Neyen', 'Jeremías', 'Facundo', 'Juan', 'Braian', 'Diego', 'Felipe'];
// Apodos y nombres largos de la planilla de Diego → el de la lista
const ALIAS = { 'JUAN MANUEL': 'Juan', 'JUAN M': 'Juan', JUANMA: 'Juan', JERE: 'Jeremías', FACU: 'Facundo', BRAIAN: 'Braian', BRIAN: 'Braian' };
const clave = (v) => String(v || '').normalize('NFD').replace(/\p{M}/gu, '').toUpperCase().replace(/\./g, ' ').replace(/\s+/g, ' ').trim();

/** El nombre de la lista de operarios para lo que se escribió; si no se reconoce, queda como estaba (sin espacios de más). */
export function nombreOperario(v, lista = OPERARIOS) {
  const original = String(v || '').replace(/\s+/g, ' ').trim();
  if (!original) return '';
  const k = clave(original);
  if (ALIAS[k]) return ALIAS[k];
  const exacto = lista.find((n) => clave(n) === k);
  if (exacto) return exacto;
  // «Juan M.», «JUAN PÉREZ»: el primer nombre, si una sola persona de la lista se llama así
  const primero = k.split(' ')[0];
  const mismos = lista.filter((n) => clave(n) === primero);
  if (mismos.length === 1) return mismos[0];
  if (ALIAS[primero]) return ALIAS[primero];
  return original;
}
