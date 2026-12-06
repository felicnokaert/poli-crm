// «Para vos hoy» de la Mesa de agentes (6/12, Felipe: «¿por qué me pide respuestas u otras aprobar? Lo unificaría todo,
// es larguísimo. Para algo estamos con los agentes: tendrían que conocer casi de memoria a la empresa y preguntarme a mí
// solo lo necesario»). Lógica pura (sin base ni red): de todo lo que dejan los agentes, arriba van como mucho 5 cosas
// (preguntas que solo Felipe puede contestar + decisiones que piden su OK), con como mucho 3 preguntas, ordenadas por
// impacto. El resto queda plegado en «Todo lo demás», con filtros por área, tipo y estado.
import { AGENT_BY_ID, ownerAgent } from './agent-desk.mjs';
import { ARCHIVE_DAYS, EN_ESTUDIO, FELIPE_ASKS_PER_DAY, answeredMatch, isRepeated, waitingSince } from './mesa-chica.mjs';

export const FOR_YOU_MAX = 5;
export const FOR_YOU_QUESTIONS = FELIPE_ASKS_PER_DAY; // 3, el mismo tope que respetan los agentes
export const BANK_PER_DAY = 1; // preguntas del banco «para conocerlos»: como mucho 1 y solo si sobra lugar

const daysBetween = (from, today) => {
  const a = Date.parse(`${String(from).slice(0, 10)}T12:00:00Z`);
  const b = Date.parse(`${today}T12:00:00Z`);
  return Number.isFinite(a) && Number.isFinite(b) ? Math.round((b - a) / 86400000) : 0;
};

/** Qué es cada cosa de la mesa, en palabras de Felipe. */
export const KINDS = {
  pregunta: 'Pregunta',
  decision: 'Para aprobar',
  respuesta: 'Te contestaron',
  idea: 'Idea',
  control: 'Control del Tesorero',
  estudio: 'En estudio',
};
export const STATES = {
  pendiente: 'Esperando',
  en_estudio: 'En estudio',
  aprobado: 'Aprobada',
  descartado: 'Descartada',
  respondido: 'Contestada',
  resuelto: 'Resuelta',
  archivada: 'Archivada sola',
};

/** ¿Qué es esta fila para Felipe? 'pregunta' | 'respuesta' | 'decision' | 'idea' | 'control' | 'estudio' | null. */
export function kindOf(item = {}) {
  if (item.tipo === 'pregunta') return item.estado === EN_ESTUDIO ? 'estudio' : 'pregunta';
  if (item.tipo !== 'propuesta') return null;
  if (item.estado === EN_ESTUDIO) return 'estudio';
  if (item.datos?.origen === 'felipe') return 'respuesta';
  // Los controles del Tesorero (comprobantes para corregir) los resuelve Administración, no Felipe.
  if (!item.datos?.mesa && !String(item.clave || '').startsWith('mesa:')) return 'control';
  if (ownerAgent(item.agente) === 'ideas' || /^idea:/i.test(item.titulo || '')) return 'idea';
  return 'decision';
}

/** Estado para el filtro (lo archivado solo se distingue de lo resuelto a mano). */
export function stateOf(item = {}) {
  if (item.estado === 'resuelto' && item.datos?.archivada) return 'archivada';
  return item.estado || 'pendiente';
}

const PRIORITY_POINTS = { alta: 20, media: 8, baja: 0 };
const IMPACT_POINTS = { alto: 40, medio: 20, bajo: 5 };

/**
 * Cuánto importa (más = más arriba). Urgente primero, después la respuesta a algo que preguntó Felipe, después por
 * impacto y prioridad; a igual impacto, lo que espera hace más días.
 */
export function impactScore(item = {}, today = '') {
  const kind = kindOf(item);
  const urgent = item.datos?.urgente || /^URGENTE:/i.test(item.titulo || '');
  let score = urgent ? 100 : 0;
  if (kind === 'respuesta') score += 70;
  if (kind === 'pregunta') score += 25 + (PRIORITY_POINTS[item.prioridad] ?? 8);
  if (kind === 'decision' || kind === 'idea') score += (IMPACT_POINTS[item.datos?.impacto] ?? 15) + (PRIORITY_POINTS[item.prioridad] ?? 8) + (item.datos?.promovido_por === 'CEO · reunión' ? 5 : 0);
  if (kind === 'idea') score -= 10;
  if (item.datos?.bank) score = 1;
  const waited = today ? Math.max(0, Math.min(ARCHIVE_DAYS, daysBetween(waitingSince(item), today))) : 0;
  return score + waited;
}

/** ¿Espera hace más de 7 días? Se archiva sola a la noche (no se ejecuta): mientras tanto no sube arriba. */
export function isStale(item = {}, today = '') {
  if (!today || !['pendiente', EN_ESTUDIO].includes(item.estado)) return false;
  if (!(item.datos?.mesa || String(item.clave || '').startsWith('mesa:'))) return false;
  const since = waitingSince(item);
  return Boolean(since) && daysBetween(since, today) > ARCHIVE_DAYS;
}

/** Las preguntas ya contestadas (con su respuesta), las más nuevas primero. */
export function answeredRows(items = []) {
  return items.filter((item) => item.tipo === 'pregunta' && item.estado === 'respondido' && item.respuesta)
    .sort((a, b) => String(b.resuelto_at || '').localeCompare(String(a.resuelto_at || '')));
}

/**
 * Lo de arriba: como mucho `max` cosas (5) y `maxQuestions` preguntas (3), ordenadas por impacto.
 * items: agent_items. bank: preguntas del banco [{id, agent, text}] (para conocer a la empresa).
 * Devuelve { top, waiting, repeated, stale, controls }:
 *  - top: [{key, kind, item, score, agent, title, detail}] lo que va en «Para vos hoy»;
 *  - waiting: lo que pide a Felipe pero no entró (sigue en «Todo lo demás»);
 *  - repeated: preguntas abiertas parecidas a una ya contestada (no se muestran arriba; van con la respuesta anterior);
 *  - stale: lo que espera hace más de 7 días (se archiva solo);
 *  - controls: cuántos controles del Tesorero esperan (no necesitan a Felipe).
 */
export function forYouToday({ items = [], bank = [], today = '', visible = () => true, max = FOR_YOU_MAX, maxQuestions = FOR_YOU_QUESTIONS } = {}) {
  const mine = items.filter((item) => visible(item.agente));
  const answered = answeredRows(mine);
  const answeredTitles = answered.map((item) => item.titulo);
  const repeated = [];
  const stale = [];
  const candidates = [];
  let controls = 0;
  for (const item of mine) {
    if (item.estado !== 'pendiente') continue;
    const kind = kindOf(item);
    if (kind === 'control') { controls += 1; continue; }
    if (!['pregunta', 'decision', 'respuesta', 'idea'].includes(kind)) continue;
    if (isStale(item, today)) { stale.push(item); continue; }
    if (kind === 'pregunta') {
      const match = answeredMatch(item.titulo, answered);
      if (match) { repeated.push({ item, match }); continue; }
    }
    candidates.push(entryOf(item, kind, today));
  }
  // Preguntas repetidas entre sí (dos áreas que preguntan lo mismo): queda la de más impacto.
  candidates.sort(byScore);
  const seenQuestions = [];
  const unique = candidates.filter((entry) => {
    if (entry.kind !== 'pregunta') return true;
    if (isRepeated(entry.title, seenQuestions)) { repeated.push({ item: entry.item, match: null }); return false; }
    seenQuestions.push(entry.title);
    return true;
  });
  const top = [];
  const waiting = [];
  let questions = 0;
  for (const entry of unique) {
    const isQuestion = entry.kind === 'pregunta';
    if (top.length < max && (!isQuestion || questions < maxQuestions)) {
      top.push(entry);
      if (isQuestion) questions += 1;
    } else waiting.push(entry);
  }
  // Banco «para conocerlos»: solo si sobra lugar, como mucho 1 por día y nunca algo parecido a lo ya contestado.
  let bankLeft = BANK_PER_DAY;
  for (const question of bank) {
    if (!bankLeft || top.length >= max || questions >= maxQuestions) break;
    if (!visible(question.agent) || isRepeated(question.text, answeredTitles, 0.45) || isRepeated(question.text, seenQuestions)) continue;
    top.push({ key: `banco:${question.id}`, kind: 'pregunta', bank: question, score: 1, agent: question.agent, title: question.text, detail: 'Para que los agentes conozcan mejor la empresa. Si no la sabés, «Ahora no».' });
    questions += 1;
    bankLeft -= 1;
  }
  return { top, waiting, repeated, stale, controls };
}

function entryOf(item, kind, today) {
  return {
    key: item.id, kind, item, score: impactScore(item, today), agent: ownerAgent(item.agente),
    title: String(item.titulo || '').replace(/^URGENTE:\s*/i, ''), detail: firstLine(item.detalle),
    urgent: Boolean(item.datos?.urgente || /^URGENTE:/i.test(item.titulo || '')),
    since: waitingSince(item),
  };
}
const byScore = (a, b) => b.score - a.score || String(a.since || '').localeCompare(String(b.since || ''));
/** Primera línea útil del detalle (para el renglón de abajo del título). */
export function firstLine(text = '') {
  return String(text || '').split('\n').map((line) => line.trim()).find((line) => line && !/^(Quién|Métrica):/i.test(line)) || '';
}

/**
 * «Todo lo demás»: todo lo que no está arriba, con filtros. area = id del agente (los fusionados cuentan en su área);
 * kind = una clave de KINDS; state = una clave de STATES ('' = lo que espera: pendiente y en estudio).
 * Los controles del Tesorero se agrupan por tema (grupo) para no mostrar 50 renglones sueltos.
 */
export function restList(items = [], { exclude = [], area = '', kind = '', state = '', text = '', visible = () => true, today = '' } = {}) {
  const skip = new Set(exclude);
  const needle = normalize(text);
  const rows = items.filter((item) => visible(item.agente) && !skip.has(item.id) && ['propuesta', 'pregunta'].includes(item.tipo))
    .filter((item) => !area || ownerAgent(item.agente) === area)
    .filter((item) => !kind || kindOf(item) === kind)
    .filter((item) => (state ? stateOf(item) === state : ['pendiente', EN_ESTUDIO].includes(item.estado)))
    .filter((item) => !needle || normalize(`${item.titulo} ${item.detalle || ''}`).includes(needle))
    .sort((a, b) => impactScore(b, today) - impactScore(a, today) || String(b.creado || '').localeCompare(String(a.creado || '')));
  const groups = [];
  const byGroup = new Map();
  for (const item of rows) {
    const k = kindOf(item);
    const key = k === 'control' ? `control|${item.agente}|${item.grupo || item.id}|${stateOf(item)}` : item.id;
    if (!byGroup.has(key)) { const group = { key, kind: k, agent: ownerAgent(item.agente), grupo: item.grupo || '', items: [] }; byGroup.set(key, group); groups.push(group); }
    byGroup.get(key).items.push(item);
  }
  return { total: rows.length, groups };
}

const normalize = (value) => String(value || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

/** Áreas que aparecen en la lista (para el filtro), con su nombre. */
export function areaOptions(items = [], visible = () => true) {
  const ids = [...new Set(items.filter((item) => visible(item.agente) && ['propuesta', 'pregunta'].includes(item.tipo)).map((item) => ownerAgent(item.agente)))];
  return ids.map((id) => ({ id, name: AGENT_BY_ID[id]?.name || id })).sort((a, b) => a.name.localeCompare(b.name, 'es'));
}
