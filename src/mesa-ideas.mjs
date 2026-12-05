// Mesa chica → Imaginación e ideas (07/12, Felipe: «necesito en mi mesa un ingeniero de imaginación e ideas, que siempre
// esté al día con las tendencias y tenga una imaginación tal de saber qué podemos implementar, automatizar, mejorar»).
// Lógica pura (sin red): el tablero del área (matriz de Automatizaciones, lo que propone la mesa, pedidos de mejora de
// Sistemas, búsquedas en alza y preguntas de Mercado Libre, y lo que Felipe aprobó o descartó para aprender su gusto)
// y cómo una idea aprobada pasa a la matriz de Automatizaciones (data.automations del espacio de Felipe).
import { mergeIdeas, statusCounts, VERDICTS, STATUSES } from './automation-matrix.mjs';
import { trendMoves } from './ml-radar.mjs';
import { detectIntent } from './assistant-answer.mjs';
import { AGENT_BY_ID } from './agent-desk.mjs';
import { IDEAS_MODOS } from './mesa-chica.mjs';

const DAY = 86400000;
const day = (value) => String(value || '').slice(0, 10);
const clip = (text, max) => { const value = String(text || '').replace(/\s+/g, ' ').trim(); return value.length > max ? `${value.slice(0, max)}…` : value; };
const section = (title, lines) => (lines.filter(Boolean).length ? `## ${title}\n${lines.filter(Boolean).join('\n')}` : `## ${title}\n(sin datos)`);
const ago = (today, n) => new Date(Date.parse(`${today}T12:00:00Z`) - n * DAY).toISOString().slice(0, 10);
const agentName = (id) => AGENT_BY_ID[id]?.name || id;

/** Une lo que Felipe editó de la matriz (puede venir de varias filas de workspace_states; gana la que tiene más). */
export function pickAutomations(rows = []) {
  let best = {};
  for (const row of rows || []) {
    const value = row?.automations;
    if (value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length > Object.keys(best).length) best = value;
  }
  return best;
}

/** La matriz de Automatizaciones: cuántas hay por estado y las pendientes / en curso con su veredicto. */
export function automationsSection(saved = {}) {
  const ideas = mergeIdeas(saved || {});
  const counts = statusCounts(ideas);
  const open = ideas.filter((idea) => idea.status !== 'hecho')
    .sort((a, b) => (a.status === 'en-curso' ? 0 : 1) - (b.status === 'en-curso' ? 0 : 1) || b.impact - a.impact || b.ease - a.ease);
  return section('Matriz de Automatizaciones (Tareas → Automatizaciones)', [
    `Ideas: ${ideas.length} · hechas ${counts.hecho || 0} · en curso ${counts['en-curso'] || 0} · pendientes ${counts.pendiente || 0}.`,
    ...open.slice(0, 14).map((idea) => `- [${STATUSES[idea.status]}] ${clip(idea.name, 110)} (${idea.area}; impacto ${idea.impact}, facilidad ${idea.ease}, costo ${idea.cost} → ${VERDICTS[idea.verdict]?.label || idea.verdict})${idea.missing ? ` · falta: ${clip(idea.missing, 90)}` : ''}`),
  ]);
}

/** Lo que propuso la mesa en 14 días (por área) y los pedidos de mejora de Sistemas que siguen abiertos. */
export function mesaIdeasSection(items = [], { today } = {}) {
  const since = ago(today, 14);
  const recent = items.filter((row) => row.tipo === 'propuesta' && row.agente !== 'rrhh' && row.agente !== 'ideas' && day(row.creado) >= since);
  const byArea = new Map();
  for (const row of recent) byArea.set(row.agente, [...(byArea.get(row.agente) || []), row]);
  const pedidos = items.filter((row) => row.agente === 'sistemas' && row.tipo === 'propuesta' && ['pendiente', 'en_estudio'].includes(row.estado));
  return section('Lo que propone la mesa (14 días) y pedidos de mejora de Sistemas', [
    `Propuestas de las áreas: ${recent.length} (${[...byArea.entries()].sort((a, b) => b[1].length - a[1].length).map(([area, rows]) => `${agentName(area)} ${rows.length}`).join(', ') || 'ninguna'}).`,
    ...[...byArea.entries()].flatMap(([area, rows]) => rows.slice(0, 2).map((row) => `- ${agentName(area)}: ${clip(row.titulo, 120)}`)).slice(0, 12),
    `Pedidos de mejora de Sistemas abiertos: ${pedidos.length}.`,
    ...pedidos.slice(0, 5).map((row) => `- ${clip(String(row.titulo).replace(/^pedido de mejora:\s*/i, ''), 120)}`),
  ]);
}

/** El gusto de Felipe: qué se aprobó y qué se descartó en 60 días (de toda la mesa; lo de RRHH no). */
export function tasteSection(items = [], { today } = {}) {
  const since = ago(today, 60);
  const done = items.filter((row) => row.tipo === 'propuesta' && row.agente !== 'rrhh' && ['aprobado', 'descartado'].includes(row.estado) && day(row.resuelto_at || row.creado) >= since)
    .sort((a, b) => String(b.resuelto_at || b.creado).localeCompare(String(a.resuelto_at || a.creado)));
  const yes = done.filter((row) => row.estado === 'aprobado');
  const no = done.filter((row) => row.estado === 'descartado');
  return section('Lo que Felipe aprobó y descartó (60 días): su gusto', [
    `Aprobadas ${yes.length} · descartadas ${no.length}.`,
    ...yes.slice(0, 8).map((row) => `- SÍ: ${clip(row.titulo, 110)} (${agentName(row.agente)})`),
    ...no.slice(0, 8).map((row) => `- NO: ${clip(row.titulo, 110)} (${agentName(row.agente)})`),
  ]);
}

/** Búsquedas de Mercado Libre que suben o aparecen (ml_trends, foto de hoy contra ~7 días). */
export function trendsSection(trends = []) {
  const moves = trendMoves(trends);
  const rising = moves.filter((row) => row.isNew || (row.up || 0) >= 3)
    .sort((a, b) => Number(b.isNew) - Number(a.isNew) || (b.up || 0) - (a.up || 0) || a.rank - b.rank);
  const top = moves.filter((row) => row.rank <= 3);
  return section('Tendencias de búsqueda en Mercado Libre (nuestras categorías)', [
    moves.length ? `Búsquedas leídas: ${moves.length}. Suben o aparecen: ${rising.length}.` : '',
    ...rising.slice(0, 10).map((row) => `- «${row.keyword}» (${clip(row.categoryName, 40)}): puesto ${row.rank}${row.isNew ? ', NUEVA' : `, subió ${row.up}`}`),
    top.length ? `Lo más buscado hoy: ${top.slice(0, 8).map((row) => `«${row.keyword}»`).join(', ')}.` : '',
  ]);
}

/** Preguntas de Mercado Libre de 30 días: de qué tema preguntan más y en qué publicaciones (lo que la venta no explica). */
export function questionsSection(questions = [], { titles = {} } = {}) {
  const byTopic = new Map();
  const byItem = new Map();
  for (const row of questions) {
    const topic = detectIntent(row.question)?.label || 'Otros';
    byTopic.set(topic, (byTopic.get(topic) || 0) + 1);
    if (row.item_id) byItem.set(row.item_id, (byItem.get(row.item_id) || 0) + 1);
  }
  return section('Preguntas de Mercado Libre (30 días)', [
    questions.length ? `Preguntas: ${questions.length}. Por tema: ${[...byTopic.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([topic, n]) => `${topic} ${n}`).join(', ')}.` : '',
    ...[...byItem.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([id, n]) => `- ${clip(titles[id] || id, 70)}: ${n} preguntas`),
  ]);
}

// --- De la Mesa a la matriz de Automatizaciones ---

/** Las ideas del área aprobadas por Felipe que todavía no están en la matriz (la clave es mesa-<id>). */
export function approvedIdeas(items = [], automations = {}) {
  return items.filter((row) => row.agente === 'ideas' && row.tipo === 'propuesta' && row.estado === 'aprobado' && !automations?.[automationIdFor(row)]);
}

export const automationIdFor = (item) => `mesa-${String(item?.id || '').replace(/[^a-z0-9-]/gi, '')}`;

const IMPACT_SCORE = { alto: 5, medio: 3, bajo: 2 };

/** Arma la fila de la matriz para una idea aprobada (idea propia: custom). Devuelve el mapa nuevo de data.automations. */
export function addIdeaToAutomations(automations = {}, item = {}) {
  const id = automationIdFor(item);
  if (!item?.id || automations?.[id]) return automations || {};
  const idea = item.datos?.idea || {};
  const modo = IDEAS_MODOS[idea.modo] ? idea.modo : '';
  const name = clip(String(item.titulo || '').replace(/^(urgente:\s*)?idea:\s*/i, ''), 140) || 'Idea de la mesa';
  const num = (value, min, max, fallback) => { const n = Math.round(Number(value)); return Number.isFinite(n) && value !== null && value !== '' ? Math.min(max, Math.max(min, n)) : fallback; };
  return {
    ...(automations || {}),
    [id]: {
      custom: true, name, area: 'Ideas de la mesa', status: 'pendiente', origen: 'mesa-ideas',
      impact: IMPACT_SCORE[item.datos?.impacto] || 3, ease: num(idea.facilidad, 1, 5, 3), cost: num(idea.costo, 0, 3, 1),
      human: modo === 'copiloto', risk: false,
      ...(idea.experimento ? { experimento: clip(idea.experimento, 400) } : {}),
      ...(idea.medida ? { medida: clip(idea.medida, 300) } : {}),
    },
  };
}
