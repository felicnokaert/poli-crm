// Mesa chica (07/12): área «Imaginación e ideas». Anthropic y la base SIEMPRE simulados.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MESA_AREAS, MESA_AREA_IDS, MESA_ORG, AREA_ROLE, MINUTES_PROMPT, IDEAS_MODOS, parseArea } from '../src/mesa-chica.mjs';
import { AREA_SECTIONS } from '../src/mesa-chica-board.mjs';
import { AGENT_BY_ID, DESK_AGENTS } from '../src/agent-desk.mjs';
import { routeTopics, AGENT_MODULES } from '../src/poli.mjs';
import { mergeIdeas } from '../src/automation-matrix.mjs';
import {
  automationsSection, mesaIdeasSection, tasteSection, trendsSection, questionsSection, pickAutomations, approvedIdeas, addIdeaToAutomations, automationIdFor,
} from '../src/mesa-ideas.mjs';
import { runArea, MESA_CRONS, ideaItem } from '../lib/mesa-chica.mjs';
import { PG_CRON_ALLOWED } from '../lib/pg-cron-auth.mjs';
import { CRM_GUIDE } from '../src/crm-guide.mjs';

const TODAY = '2026-12-07';
const NOW = Date.parse('2026-12-07T15:00:00Z');
const ENV = { SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'k', ANTHROPIC_API_KEY: 'sk-test' };

test('Imaginación e ideas: área de la mesa con 10 especialistas y sus métodos, en el organigrama y en la Mesa', () => {
  assert.ok(MESA_AREA_IDS.includes('ideas'));
  assert.equal(MESA_AREAS.ideas.length, 10);
  assert.equal(new Set(MESA_AREAS.ideas.map((row) => row.id)).size, 10);
  const text = MESA_AREAS.ideas.map((row) => `${row.name} ${row.focus} ${row.method}`).join(' ');
  for (const what of ['IDEO', 'Christensen', 'océano azul', 'jobs-to-be-done', 'SCAMPER', 'De Bono', 'IA', 'poliuretano', 'Mercado Libre', 'Shopify', 'Benchmark', 'lean startup', 'impacto', 'tendencia general, verificar']) assert.match(text, new RegExp(what, 'i'), what);
  assert.ok(MESA_ORG.areas.includes('ideas'));
  assert.equal(AGENT_BY_ID.ideas.name, 'Imaginación e ideas');
  assert.ok(DESK_AGENTS.some((row) => row.id === 'ideas'));
  assert.ok(AGENT_BY_ID.ideas.questions.length >= 5);
  assert.match(AREA_ROLE.ideas, /EXPERIMENTO/);
  assert.match(AREA_ROLE.ideas, /CÓMO SE MIDE/);
  assert.match(AREA_ROLE.ideas, /tendencia general, verificar/);
  assert.match(MINUTES_PROMPT, /ideas = Imaginación e ideas/);
  assert.deepEqual(AREA_SECTIONS.ideas, ['automatizaciones', 'mesa-ideas', 'gusto', 'alerts', 'tendencias', 'ml-preguntas']);
  assert.match(CRM_GUIDE.find((row) => row.id === 'mesa-agentes').what, /Imaginación e ideas/);
});

test('cron: 2 veces por día en un minuto libre, en la lista cerrada y en MESA_CRONS', () => {
  assert.ok(PG_CRON_ALLOWED.has('mesa-chica-ideas'));
  assert.ok(MESA_CRONS['mesa-chica-ideas']);
  const sql = readFileSync(new URL('../supabase/migrations/20261207_mesa_ideas.sql', import.meta.url), 'utf8');
  assert.match(sql, /'mesa-chica-ideas', '52 13,19 \* \* 1-6'/);
  assert.match(sql, /cron\.unschedule\('mesa-chica-ideas'\)/);
  assert.match(sql, /on conflict \(clave\) do nothing/);
  // Ningún otro reloj de la mesa usa el minuto 52.
  const all = ['20261205_mesa_chica.sql', '20261205_mesa_ceo_coach.sql', '20261207_mesa_produccion_sistemas.sql']
    .map((file) => { try { return readFileSync(new URL(`../supabase/migrations/${file}`, import.meta.url), 'utf8'); } catch { return ''; } }).join('\n');
  assert.ok(!/'52 /.test(all));
});

test('Poli manda las preguntas de ideas e innovación al área', () => {
  assert.equal(routeTopics('¿Qué idea nueva podemos probar? Algo innovador con las tendencias')[0].id, 'ideas');
  assert.equal(routeTopics('Pensá un experimento con design thinking')[0].id, 'ideas');
  assert.deepEqual(AGENT_MODULES.ideas, ['tasks']);
});

test('parseArea guarda experimento, medida, modo, facilidad y costo (solo si vienen)', () => {
  const parsed = parseArea(JSON.stringify({ resumen: 'ok', propuestas: [
    { titulo: 'Kits armados por pedido online', detalle: 'Por qué ahora: suben las búsquedas', experimento: 'Publicar 3 kits una semana', medida: 'ventas de los 3 kits', modo: 'copiloto', facilidad: 4, costo: 9 },
    { titulo: 'Otra idea sin extras', detalle: 'x' },
  ] }));
  assert.equal(parsed.propuestas[0].modo, 'copiloto');
  assert.equal(parsed.propuestas[0].facilidad, 4);
  assert.equal(parsed.propuestas[0].costo, 3, 'el costo se acota a 0-3');
  assert.equal(parsed.propuestas[1].modo, undefined);
  assert.equal(parsed.propuestas[1].costo, undefined);
  assert.deepEqual(Object.keys(IDEAS_MODOS), ['automatizar', 'copiloto', 'no-automatizar']);
  const item = ideaItem(parsed.propuestas[0]);
  assert.match(item.titulo, /^Idea: Kits/);
  assert.match(item.detalle, /Experimento \(1 semana\): Publicar 3 kits/);
  assert.match(item.detalle, /Cómo se mide: ventas/);
  assert.match(item.detalle, /Conviene: Copiloto IA \+ humano/);
  assert.equal(item.idea.costo, 3);
});

test('tablero: matriz, lo que propone la mesa y Sistemas, el gusto de Felipe, tendencias y preguntas', () => {
  const matrix = automationsSection({ 'wa-reparto': { status: 'pendiente' } });
  assert.match(matrix, /Matriz de Automatizaciones/);
  assert.match(matrix, /\[Pendiente\] Reparto automático/);
  assert.ok(!/\[Hecho\]/.test(matrix), 'lo hecho no se lista');
  assert.deepEqual(pickAutomations([{ automations: null }, { automations: { a: {} } }, { automations: { a: {}, b: {} } }]), { a: {}, b: {} });

  const items = [
    { agente: 'ventas', tipo: 'propuesta', estado: 'en_estudio', titulo: 'Llamar a los dormidos', creado: '2026-12-05' },
    { agente: 'sistemas', tipo: 'propuesta', estado: 'pendiente', titulo: 'Pedido de mejora: unificar cajas', creado: '2026-12-06' },
    { agente: 'rrhh', tipo: 'propuesta', estado: 'pendiente', titulo: 'Privado', creado: '2026-12-06' },
    { agente: 'marketing', tipo: 'propuesta', estado: 'aprobado', titulo: 'Clips de los 10 más vendidos', creado: '2026-11-20', resuelto_at: '2026-11-21' },
    { agente: 'compras', tipo: 'propuesta', estado: 'descartado', titulo: 'Cambiar de proveedor de baldes', creado: '2026-11-25', resuelto_at: '2026-11-26' },
    { agente: 'ventas', tipo: 'propuesta', estado: 'aprobado', titulo: 'Muy vieja', creado: '2026-08-01', resuelto_at: '2026-08-01' },
  ];
  const mesa = mesaIdeasSection(items, { today: TODAY });
  assert.match(mesa, /Ventas: Llamar a los dormidos/);
  assert.match(mesa, /Pedidos de mejora de Sistemas abiertos: 1/);
  assert.match(mesa, /- unificar cajas/);
  assert.ok(!mesa.includes('Privado'), 'RRHH no entra');
  const taste = tasteSection(items, { today: TODAY });
  assert.match(taste, /SÍ: Clips de los 10 más vendidos/);
  assert.match(taste, /NO: Cambiar de proveedor de baldes/);
  assert.ok(!taste.includes('Muy vieja'));

  const trends = trendsSection([
    { category_id: 'C1', taken_on: '2026-11-30', category_name: 'Espumas', keywords: [{ keyword: 'espuma poliuretano', rank: 9 }, { keyword: 'aislante techo', rank: 2 }] },
    { category_id: 'C1', taken_on: '2026-12-07', category_name: 'Espumas', keywords: [{ keyword: 'espuma poliuretano', rank: 3 }, { keyword: 'aislante techo', rank: 1 }, { keyword: 'kit proyectable', rank: 5 }] },
  ]);
  assert.match(trends, /«kit proyectable».*NUEVA/);
  assert.match(trends, /«espuma poliuretano».*subió 6/);

  const questions = questionsSection([
    { item_id: 'MLA1', question: '¿Cuánto rinde por m2?' }, { item_id: 'MLA1', question: '¿Cuánto tarda en secar?' }, { item_id: 'MLA2', question: '¿rinde para 10 metros?' },
  ], { titles: { MLA1: 'Espuma PU-46' } });
  assert.match(questions, /Preguntas: 3/);
  assert.match(questions, /Rendimiento 2/);
  assert.match(questions, /Espuma PU-46: 2 preguntas/);
});

test('idea aprobada → «Sumar a Automatizaciones»: una sola vez, como idea propia pendiente', () => {
  const item = { id: 'abc-123', agente: 'ideas', tipo: 'propuesta', estado: 'aprobado', titulo: 'Idea: Kits armados por pedido online', datos: { impacto: 'alto', idea: { modo: 'copiloto', facilidad: 4, costo: 0, experimento: 'Publicar 3 kits', medida: 'ventas' } } };
  const other = { id: 'x', agente: 'ventas', tipo: 'propuesta', estado: 'aprobado', titulo: 'No es idea' };
  assert.deepEqual(approvedIdeas([item, other], {}).map((row) => row.id), ['abc-123']);
  const next = addIdeaToAutomations({}, item);
  const id = automationIdFor(item);
  assert.equal(id, 'mesa-abc-123');
  assert.equal(next[id].name, 'Kits armados por pedido online');
  assert.equal(next[id].custom, true);
  assert.equal(next[id].impact, 5);
  assert.equal(next[id].ease, 4);
  assert.equal(next[id].cost, 0);
  assert.equal(next[id].human, true);
  assert.equal(approvedIdeas([item], next).length, 0, 'ya está en la matriz');
  assert.equal(addIdeaToAutomations(next, item), next, 'no la duplica');
  const merged = mergeIdeas(next).find((row) => row.id === id);
  assert.equal(merged.status, 'pendiente');
  assert.equal(merged.verdict, 'copiloto');
});

// --- Corrida con base y Anthropic simulados ---

function fakeStore() {
  const writes = [];
  const paths = [];
  let mesa = { enabled: true, dailyBudget: 5 };
  return {
    writes, paths,
    async select(path) {
      paths.push(path);
      if (path.startsWith('crm_system_status') && path.includes('mesa-chica')) return [{ detail: mesa }];
      if (path.startsWith('workspace_states')) return [{ automations: { 'wa-reparto': { status: 'pendiente' } } }];
      if (path.startsWith('ml_trends')) return [{ category_id: 'C1', taken_on: TODAY, category_name: 'Espumas', keywords: [{ keyword: 'kit proyectable', rank: 1 }] }];
      if (path.startsWith('ml_questions')) return path.includes('offset=0') ? [{ item_id: 'MLA1', question: '¿Cuánto rinde?' }] : [];
      if (path.startsWith('ml_items')) return [{ id: 'MLA1', title: 'Espuma PU-46' }];
      return [];
    },
    async count() { return 0; },
    async upsert(table, rows) { writes.push({ op: 'upsert', table, rows }); if (table === 'crm_system_status') mesa = rows[0].detail; },
    async update(table, filter, values) { writes.push({ op: 'update', table, filter, values }); },
    async insert(table, rows) { writes.push({ op: 'insert', table, rows }); return { conflict: false }; },
  };
}
const okHttp = async () => ({ ok: true, status: 200, json: async () => [] });

test('corrida: el tablero lleva la matriz, tendencias y preguntas; como mucho 3 ideas «Idea: …» en estudio con experimento y medida', async () => {
  const store = fakeStore();
  let board = '';
  const call = async ({ model, system, messages }) => {
    if (system.includes('especialista de la')) return { ok: true, model, text: '{"ideas":[]}', usage: {} };
    board = messages[0].content;
    return { ok: true, model, text: JSON.stringify({ resumen: 'ok', propuestas: [
      { titulo: 'Kits proyectables listos para obra', detalle: 'Por qué ahora: «kit proyectable» es lo más buscado', experimento: 'Publicar 1 kit una semana', medida: 'visitas y ventas', modo: 'copiloto', facilidad: 4, costo: 1, impacto: 'alto' },
      { titulo: 'Respuesta de rendimiento en la descripción', detalle: 'Preguntan cuánto rinde', modo: 'automatizar' },
      { titulo: 'Tercera idea distinta', detalle: 'x' },
      { titulo: 'Cuarta idea que sobra', detalle: 'y' },
    ] }), usage: {} };
  };
  const usersHttp = async (url) => ({ ok: true, status: 200, json: async () => (String(url).includes('/auth/v1/admin/users') ? { users: [{ id: 'u-felipe', email: 'felipe@grupopoliplast.com.ar' }, { id: 'u-otro', email: 'brenda@grupopoliplast.com.ar' }] } : []) });
  const result = await runArea('ideas', ENV, usersHttp, { store, call, now: NOW });
  assert.ok(result.ok);
  assert.match(board, /Imaginación e ideas/);
  assert.match(board, /Matriz de Automatizaciones/);
  assert.match(board, /kit proyectable/);
  assert.match(board, /Preguntas de Mercado Libre/);
  assert.match(board, /EXPERIMENTO/);
  assert.ok(store.paths.some((path) => path.startsWith('workspace_states?select=automations:data->automations')), 'de los espacios solo lee la matriz');
  // 11/12: solo la del dueño (Felipe); la matriz de otra persona es privada.
  assert.ok(store.paths.filter((path) => path.startsWith('workspace_states')).every((path) => path.includes('workspace_key=in.(u-felipe)')), 'solo el espacio de Felipe');
  const saved = store.writes.filter((row) => row.table.startsWith('agent_items')).flatMap((row) => row.rows).filter((row) => row.tipo === 'propuesta');
  assert.equal(saved.length, 3, 'como mucho 3 ideas');
  assert.ok(saved.every((row) => row.titulo.startsWith('Idea: ') && row.estado === 'en_estudio' && row.agente === 'ideas'));
  assert.equal(saved[0].datos.idea.modo, 'copiloto');
  assert.match(saved[0].detalle, /Experimento \(1 semana\): Publicar 1 kit/);
  assert.match(saved[0].detalle, /Cómo se mide: visitas/);
});
