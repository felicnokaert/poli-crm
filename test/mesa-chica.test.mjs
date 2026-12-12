// Mesa chica (5/12): especialistas, síntesis, memoria, reunión y lo que se le pasa a Poli. Anthropic SIEMPRE simulado.
import "./setup-dom.mjs"; // arma el DOM (jsdom) también si se corre este archivo solo: node --test <archivo>
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MESA_AREAS, MESA_AREA_IDS, addSpend, canRunMesa, dailyCostEstimate, factsFromResolutions, isRepeated, mesaPoliContext, parseArea,
  parseMinutes, parseSpecialist, proposalKey, relevantMemory, similarity,
} from '../src/mesa-chica.mjs';
import { rrhhSection, salesSection, debtSection } from '../src/mesa-chica-board.mjs';
import { AGENT_BY_ID } from '../src/agent-desk.mjs';
import { runArea, runReunion, mesaChicaAdmin, MESA_CRONS } from '../lib/mesa-chica.mjs';
import { poliSystemAddon, askMesa } from '../lib/poli.mjs';
import { PG_CRON_ALLOWED } from '../lib/pg-cron-auth.mjs';

const TODAY = '2026-12-05';
const NOW = Date.parse('2026-12-05T15:00:00Z');
const ENV = { SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'k', ANTHROPIC_API_KEY: 'sk-test' };
const okHttp = async () => ({ ok: true, status: 200, json: async () => [] });

test('cada área tiene 10 especialistas distintos y es un agente de la Mesa', () => {
  assert.equal(MESA_AREA_IDS.length, 11);
  for (const area of MESA_AREA_IDS) {
    assert.ok(AGENT_BY_ID[area], area);
    assert.equal(MESA_AREAS[area].length, 10, area);
    assert.equal(new Set(MESA_AREAS[area].map((row) => row.id)).size, 10, area);
  }
  assert.ok(!MESA_AREA_IDS.includes('asistente'));
});

test('lee lo que contesta la IA aunque traiga texto alrededor, y sin fuente no guarda memoria', () => {
  const spec = parseSpecialist('Acá va: {"ideas":[{"titulo":"Llamar a los 8 dormidos","porque":"8 dormidos en el tablero","quien":"Yuliani","impacto":"altísimo"}],"aprendi":[{"hecho":"Sin fuente no vale nada"},{"hecho":"POLIPLAST concentra la deuda","fuente":"saldos del tablero"}]} listo');
  assert.equal(spec.ideas.length, 1);
  assert.equal(spec.ideas[0].impacto, 'medio');
  assert.equal(spec.aprendi.length, 1);
  assert.equal(parseArea('no es json'), null);
  const area = parseArea('{"resumen":"ok","propuestas":[{"titulo":"a"},{"titulo":"Uno largo"},{"titulo":"Dos largo"},{"titulo":"Tres largo"},{"titulo":"Cuatro largo"}],"pregunta":"¿Qué?"}');
  assert.equal(area.propuestas.length, 3);
  const minutes = parseMinutes('{"resumen":"r","top5":[{"titulo":"x","area":"inventada"}],"decisiones":[{"titulo":"d","areas":["ventas","marte"]}]}');
  assert.equal(minutes.top5[0].area, 'lider');
  assert.deepEqual(minutes.decisiones[0].areas, ['ventas']);
});

test('no repite la misma propuesta escrita distinto', () => {
  assert.ok(similarity('Llamar a los clientes dormidos de POLIPLAST', 'Llamar clientes dormidos POLIPLAST esta semana') > 0.55);
  assert.ok(isRepeated('Llamar a los clientes dormidos', ['Llamar clientes dormidos']));
  assert.ok(!isRepeated('Pedir precio a proveedores de resina', ['Llamar clientes dormidos']));
  assert.equal(proposalKey('ventas', 'Llamar a los clientes dormidos'), proposalKey('ventas', 'llamar a los CLIENTES dormidos'));
});

test('tope diario, interruptor y pausa global frenan antes de gastar', () => {
  const state = { enabled: true, dailyBudget: 5, days: { [TODAY]: 4.98 } };
  assert.equal(canRunMesa(state, { today: TODAY }), 'tope-diario');
  assert.equal(canRunMesa({ ...state, days: {} }, { today: TODAY }), '');
  assert.equal(canRunMesa({ ...state, enabled: false, days: {} }, { today: TODAY }), 'apagada');
  assert.equal(canRunMesa({ ...state, days: {} }, { today: TODAY, paused: true }), 'pausa-global');
  assert.equal(canRunMesa({ ...state, days: {} }, { today: TODAY, hasKey: false }), 'falta-clave');
  const next = addSpend({ days: {}, months: {} }, 0.1234, TODAY);
  assert.equal(next.days[TODAY], 0.1234);
  assert.equal(next.months['2026-12'], 0.1234);
  assert.ok(dailyCostEstimate() <= 5);
});

test('lo que la gente resolvió pasa a memoria con su fuente; la memoria descarta obsoletos y vencidos', () => {
  const facts = factsFromResolutions([
    { agente: 'ventas', tipo: 'propuesta', estado: 'aprobado', titulo: 'Llamar dormidos', resuelto_por: 'felipe@grupopoliplast.com.ar', resuelto_at: '2026-12-04T10:00:00Z' },
    { agente: 'ventas', tipo: 'pregunta', estado: 'respondido', titulo: '¿Descuento máximo?', respuesta: '5 %', resuelto_por: 'felipe@x', resuelto_at: '2026-12-04T10:00:00Z' },
  ]);
  assert.equal(facts.length, 2);
  assert.match(facts[0].fuente, /felipe el 2026-12-04/);
  const rows = relevantMemory([
    { agente: 'ventas', hecho: 'viejo', obsoleto: true, creado: '2026-12-01' },
    { agente: 'ventas', hecho: 'vencido', vence: '2026-11-01', creado: '2026-10-01' },
    { agente: 'ventas', hecho: 'vale', creado: '2026-12-02' },
    { agente: 'compras', hecho: 'otro', creado: '2026-12-02' },
  ], { agente: 'ventas', today: TODAY });
  assert.deepEqual(rows.map((row) => row.hecho), ['vale']);
});

test('tablero: RRHH solo cuenta por sector (sin nombres) y ventas suma en dólares', () => {
  const text = rrhhSection(
    [{ id: 1, sector: 'Depósito', estado: 'activo', nombre: 'Juan Pérez' }, { id: 2, sector: 'Ventas', estado: 'activo', nombre: 'Ana' }],
    [{ legajo_id: 1, desde: '2026-12-01', hasta: '2026-12-10', estado: 'aprobada' }],
    { today: TODAY },
  );
  assert.match(text, /De vacaciones hoy: 1 \(Depósito 1\)/);
  assert.doesNotMatch(text, /Juan|Ana/);
  const sales = salesSection([{ company: 'POLIPLAST', tipo: 'FCA', fecha: '2026-12-01', neto: 1000, moneda: '12756', tc: 1500, vendedor: '7', cliente: 'Cliente SA' }], { today: TODAY, names: { 7: 'Yuliani' } });
  assert.match(sales, /Yuliani: US\$ 1\.000/);
  assert.match(debtSection([], { today: TODAY }), /Deben: US\$ 0/);
});

// --- Corrida de un área con base y Anthropic simulados ---

function fakeStore({ state = { enabled: true, dailyBudget: 5 }, existing = [], poliQuestions = [], learn = [], profile = [] } = {}) {
  const writes = [];
  let mesa = state;
  return {
    writes,
    get mesa() { return mesa; },
    async select(path) {
      if (path.startsWith('crm_system_status') && path.includes('mesa-chica')) return [{ detail: mesa }];
      if (path.startsWith('agent_profiles')) return profile;
      if (path.startsWith('agent_memory')) return [];
      if (path.startsWith('agent_minutes')) return [];
      if (path.startsWith('contabilium_comprobantes')) return path.includes('offset=0') ? [{ company: 'POLIPLAST', tipo: 'FCA', fecha: '2026-12-01', neto: 1500, moneda: '12756', tc: 1500, vendedor: '7', cliente: 'Cliente SA' }] : [];
      if (path.startsWith('agent_items') && path.includes('pregunta-poli')) return poliQuestions;
      if (path.startsWith('agent_items') && path.includes('select=titulo,clave')) return existing;
      if (path.startsWith('agent_items') && path.includes('estado=in.(aprobado')) return learn;
      if (path.startsWith('agent_items') && path.includes('tipo=eq.propuesta&clave=like')) return [
        { id: 'u1', agente: 'ventas', titulo: 'Llamar dormidos', detalle: 'd', prioridad: 'alta' },
        { id: 'u2', agente: 'cobranzas', titulo: 'Reclamar deuda vieja', detalle: 'd', prioridad: 'media' },
      ];
      return [];
    },
    async count() { return 0; },
    async upsert(table, rows) { writes.push({ op: 'upsert', table, rows }); if (table === 'crm_system_status') mesa = rows[0].detail; },
    async update(table, filter, values) { writes.push({ op: 'update', table, filter, values }); },
    async insert(table, rows) { writes.push({ op: 'insert', table, rows }); return { conflict: false }; },
  };
}

const ALLOWED_TABLES = /^(agent_items|agent_memory|agent_minutes|crm_system_status)/;

test('corrida de Ventas: 10 especialistas baratos + síntesis, propone sin repetir, contesta a Poli y aprende', async () => {
  const calls = [];
  const call = async ({ model, system, messages }) => {
    calls.push({ model, system });
    if (system.includes('especialista de la «mesa chica»')) return { ok: true, model, text: '{"ideas":[{"titulo":"Llamar a los clientes dormidos","porque":"hay dormidos","quien":"Yuliani","impacto":"alto"}],"aprendi":[]}', usage: { input_tokens: 4000, output_tokens: 500 } };
    assert.match(messages[0].content, /PREGUNTAS DE POLI/);
    return { ok: true, model, text: JSON.stringify({ resumen: 'Ventas estable.', propuestas: [
      { titulo: 'Llamar clientes dormidos', detalle: 'ya estaba', prioridad: 'alta' },
      { titulo: 'Ofrecer resina a quien compra espuma', detalle: 'venta cruzada: 3 clientes', quien: 'Ezequiel', impacto: 'medio', prioridad: 'media' },
    ], pregunta: '¿Cuál es el objetivo de diciembre?', respuestas_poli: [{ id: 'q1', respuesta: 'Según el tablero, 3 dormidos.' }], memoria: [{ hecho: 'Diciembre arranca flojo en POLIPLAST', fuente: 'ventas del tablero', confianza: 'media' }] }), usage: { input_tokens: 8000, output_tokens: 1500 } };
  };
  const store = fakeStore({
    existing: [{ titulo: 'Llamar a los clientes dormidos' }],
    poliQuestions: [{ id: 'q1', titulo: '¿Cuántos dormidos hay?' }],
    learn: [{ id: 'a1', agente: 'ventas', tipo: 'propuesta', estado: 'aprobado', titulo: 'Subir precios', resuelto_por: 'felipe@x', resuelto_at: '2026-12-04T10:00:00Z', datos: {} }],
  });
  const result = await runArea('ventas', ENV, okHttp, { store, call, now: NOW });
  assert.equal(result.ok, true);
  assert.equal(calls.filter((row) => row.model === 'claude-haiku-5-5').length, 10);
  assert.equal(calls.filter((row) => row.model === 'claude-sonnet-5-5').length, 1);
  assert.equal(result.nuevas, 1, 'la de los dormidos ya estaba propuesta');
  const items = store.writes.filter((row) => row.table.startsWith('agent_items') && row.op === 'upsert').flatMap((row) => row.rows);
  assert.ok(items.some((row) => row.tipo === 'propuesta' && /resina/.test(row.titulo) && row.clave.startsWith('mesa:ventas:')));
  assert.ok(items.some((row) => row.tipo === 'pregunta' && /objetivo/.test(row.titulo)));
  assert.ok(store.writes.some((row) => row.op === 'update' && row.filter === 'id=eq.q1' && row.values.estado === 'respondido'));
  assert.ok(store.writes.some((row) => row.op === 'update' && row.filter === 'id=eq.a1' && row.values.datos.mesa_aprendido));
  const memory = store.writes.filter((row) => row.table.startsWith('agent_memory')).flatMap((row) => row.rows);
  assert.ok(memory.some((row) => /aprobó/.test(row.fuente)));
  assert.ok(memory.every((row) => row.fuente && row.agente === 'ventas'));
  // Solo escribe en sus propias tablas.
  for (const write of store.writes) assert.match(write.table, ALLOWED_TABLES);
  assert.ok(store.mesa.days[TODAY] > 0);
  assert.ok(store.mesa.areas.ventas.especialistas.length === 10);
});

test('sin síntesis (se cayó), igual quedan las ideas de los especialistas', async () => {
  const call = async ({ model, system }) => (system.includes('especialista de la')
    ? { ok: true, model, text: '{"ideas":[{"titulo":"Reclamar la deuda de más de 60 días","porque":"US$ 10.000","impacto":"alto"}]}', usage: {} }
    : { ok: false, error: 'No llegó a tiempo.' });
  const store = fakeStore();
  const result = await runArea('cobranzas', ENV, okHttp, { store, call, now: NOW });
  assert.equal(result.nuevas, 1);
  assert.match(result.error, /No llegó/);
});

test('apagada, en pausa, sin clave o agente apagado: no llama a la IA', async () => {
  let calls = 0;
  const call = async () => { calls += 1; return { ok: false }; };
  assert.equal((await runArea('ventas', ENV, okHttp, { store: fakeStore({ state: { enabled: false } }), call, now: NOW })).skipped, 'apagada');
  assert.equal((await runArea('ventas', { ...ENV, ANTHROPIC_API_KEY: '' }, okHttp, { store: fakeStore(), call, now: NOW })).skipped, 'falta-clave');
  assert.equal((await runArea('ventas', ENV, okHttp, { store: fakeStore({ profile: [{ agente: 'ventas', activo: false }] }), call, now: NOW })).skipped, 'area-apagada');
  const pausedHttp = async (url) => ({ ok: true, status: 200, json: async () => (String(url).includes('automations-pause') ? [{ detail: { paused: true } }] : []) });
  assert.equal((await runArea('ventas', ENV, pausedHttp, { store: fakeStore(), call, now: NOW })).skipped, 'pausa-global');
  assert.equal(calls, 0);
});

test('reunión de la noche: ronda entre áreas (sin RRHH) y acta guardada', async () => {
  const seen = [];
  const call = async ({ model, system, messages }) => {
    seen.push({ model, content: messages[0].content });
    if (system.includes('reunión del CEO')) return { ok: true, model, text: '{"apoyo":["p1"],"objeta":[],"suma":""}', usage: {} };
    return { ok: true, model, text: JSON.stringify({ resumen: 'Día movido.', top5: [{ titulo: 'Llamar dormidos', area: 'ventas', quien: 'Yuliani' }], decisiones: [], conflictos: [{ tema: 'Vender a quien debe', areas: ['ventas', 'cobranzas'], como: 'pedir pago antes' }], memoria: [{ agente: 'rrhh', hecho: 'no debería guardarse en el acta', fuente: 'x' }] }), usage: { input_tokens: 10000, output_tokens: 2000 } };
  };
  const store = fakeStore();
  const result = await runReunion(ENV, okHttp, { store, call, now: NOW });
  assert.equal(result.ok, true);
  assert.ok(!seen.some((row) => /TU ÁREA: RRHH/.test(row.content)));
  assert.equal(seen.filter((row) => row.model === 'claude-opus-5-5').length, 1);
  const minutes = store.writes.find((row) => row.table.startsWith('agent_minutes'));
  assert.equal(minutes.rows[0].dia, TODAY);
  assert.equal(minutes.rows[0].acta.conflictos.length, 1);
  assert.ok(!store.writes.filter((row) => row.table.startsWith('agent_memory')).flatMap((row) => row.rows).some((row) => row.agente === 'rrhh'));
});

test('Poli recibe el acta solo de las áreas que la persona puede usar; expedición nada', () => {
  const acta = { dia: TODAY, resumen: 'Resumen general', top5: [{ titulo: 'Cobrar a X', area: 'cobranzas' }, { titulo: 'Llamar dormidos', area: 'ventas' }], decisiones: [], conflictos: [] };
  const desk = { profiles: {}, answers: [], mesa: { acta, memory: [{ agente: 'ventas', hecho: 'Diciembre flojo', fuente: 'tablero', creado: '2026-12-05' }] } };
  const seller = { email: 'brenda@grupopoliplast.com.ar', admin: false, role: 'comercial', allows: (module) => module === 'sales', rrhhReaders: [] };
  const text = poliSystemAddon(['ventas'], desk, { who: seller });
  assert.match(text, /SIN REVISAR/);
  assert.match(text, /Llamar dormidos/);
  assert.doesNotMatch(text, /Cobrar a X/);
  assert.doesNotMatch(text, /Resumen general/);
  assert.match(text, /Diciembre flojo/);
  const floor = { email: 'expedicion@grupopoliplast.com.ar', admin: false, role: 'expedicion', allows: () => true, rrhhReaders: [] };
  assert.doesNotMatch(poliSystemAddon(['asistente'], desk, { who: floor }), /MESA CHICA/);
  assert.equal(mesaPoliContext({ acta, allowed: () => false }), '');
});

test('Poli deja a la mesa lo que no supo (pregunta-poli)', async () => {
  const sent = [];
  const http = async (url, options) => { sent.push({ url, body: JSON.parse(options.body) }); return { ok: true, status: 201, json: async () => ({}) }; };
  assert.equal(await askMesa({ question: '¿Cuánto rinde la resina náutica?', agentId: 'asistente', email: 'brenda@x' }, ENV, http), true);
  assert.match(sent[0].url, /agent_items$/);
  assert.equal(sent[0].body[0].tipo, 'pregunta-poli');
  assert.equal(sent[0].body[0].agente, 'lider');
});

test('crons registrados y en la lista cerrada de pg_cron; la acción es solo de administradores', async () => {
  for (const area of MESA_AREA_IDS) {
    assert.ok(MESA_CRONS[`mesa-chica-${area}`]);
    assert.ok(PG_CRON_ALLOWED.has(`mesa-chica-${area}`));
  }
  assert.ok(PG_CRON_ALLOWED.has('mesa-chica-reunion'));
  const authenticate = async () => ({ id: 'u', email: 'brenda@grupopoliplast.com.ar' });
  assert.equal((await mesaChicaAdmin({ body: { op: 'status' } }, ENV, okHttp, { authenticate, isAdmin: () => false })).status, 403);
  const admin = async () => ({ id: 'u', email: 'yuliani@grupopoliplast.com.ar' });
  const rrhh = await mesaChicaAdmin({ body: { op: 'run', area: 'rrhh' } }, ENV, okHttp, { authenticate: admin, isAdmin: () => true });
  assert.equal(rrhh.status, 403);
});

test('pantalla: la Mesa de agentes muestra el acta y las áreas de la mesa chica plegadas, sin conexión y sin RRHH', async () => {
  const React = (await import('react')).default;
  const { render, cleanup, fireEvent } = await import('@testing-library/react');
  const { loadJsxModule } = await import('./helpers/load-jsx.mjs');
  const { AgentDesk } = await loadJsxModule('src/AgentDesk.jsx');
  const view = render(React.createElement(AgentDesk, { supabase: null }));
  try {
    fireEvent.click(view.container.querySelector('.mesa-more-toggle'));
    fireEvent.click([...view.container.querySelectorAll('[role="tab"]')].find((button) => button.textContent === 'Acta del CEO'));
    assert.ok(view.container.textContent.includes('Acta del día'));
    assert.ok(view.container.textContent.includes('Sin conexión con la base'));
    fireEvent.click([...view.container.querySelectorAll('[role="tab"]')].find((button) => button.textContent === 'Los agentes'));
    const areaCards = [...view.container.querySelectorAll('.agent-card')].filter((card) => card.textContent.includes('Sus 10 especialistas'));
    assert.equal(areaCards.length, 10, 'RRHH no se ve sin saber quién es');
  } finally { cleanup(); }
});

// --- 5/12 (tarde): CEO · Gerente general, Administración y finanzas, Ventas con los mejores vendedores y Coach ---

test('la mesa: CEO (id lider), Administración y finanzas absorbe a Administración, ventas con métodos y coach para todos', async () => {
  const { MESA_ALIASES, mesaAreaFor, areaAgentIds, AREA_ROLE, MINUTES_PROMPT } = await import('../src/mesa-chica.mjs');
  assert.ok(MESA_AREA_IDS.includes('coach') && MESA_AREA_IDS.includes('lider') && !MESA_AREA_IDS.includes('administracion'));
  assert.equal(AGENT_BY_ID.lider.name, 'CEO · Gerente general');
  assert.equal(AGENT_BY_ID.tesorero.name, 'Administración y finanzas');
  assert.equal(MESA_ALIASES.administracion, 'tesorero');
  assert.equal(mesaAreaFor('administracion'), 'tesorero');
  assert.equal(mesaAreaFor('asistente'), null);
  assert.deepEqual(areaAgentIds('tesorero'), ['tesorero', 'administracion']);
  const ventas = MESA_AREAS.ventas.map((row) => `${row.name} ${row.method}`).join(' ');
  for (const who of ['Girard', 'Ziglar', 'Tracy', 'SPIN', 'Challenger', 'Sandler', 'E-C-E-R-A']) assert.match(ventas, new RegExp(who), who);
  assert.ok(MESA_AREAS.ventas.every((row) => !/^Soy|soy Joe/.test(row.method)), 'aplica el método, no dice ser la persona');
  const finanzas = MESA_AREAS.tesorero.map((row) => `${row.name} ${row.method}`).join(' ');
  assert.match(finanzas, /Contador/);
  assert.match(finanzas, /COT es una VENTA sin factura/);
  assert.match(AREA_ROLE.coach, /NUNCA nombres ni juzgues/);
  assert.match(MINUTES_PROMPT, /CEO · Gerente general/);
  assert.match(MINUTES_PROMPT, /"preguntas"/);
});

test('el acta del CEO: top 5 con responsable y una pregunta por área (sin RRHH ni repetidas), alias mapeados', () => {
  const acta = parseMinutes(JSON.stringify({
    resumen: 'r', top5: [{ titulo: 'Cobrar lo vencido', area: 'administracion' }],
    preguntas: [{ area: 'ventas', pregunta: '¿Por qué bajó la venta a fabricantes?' }, { area: 'ventas', pregunta: '¿Otra pregunta para ventas?' }, { area: 'rrhh', pregunta: '¿Quién se va de vacaciones?' }, { area: 'administracion', pregunta: '¿Cuánta caja hay para pagar proveedores?' }],
  }));
  assert.equal(acta.top5[0].area, 'tesorero');
  assert.equal(acta.top5[0].quien, 'a definir');
  assert.deepEqual(acta.preguntas.map((row) => row.area), ['ventas', 'tesorero']);
});

test('reunión: el CEO deja una pregunta por área que el área contesta después', async () => {
  const call = async ({ model, system }) => {
    if (system.includes('reunión del CEO')) return { ok: true, model, text: '{"apoyo":[],"objeta":[],"suma":""}', usage: {} };
    return { ok: true, model, text: JSON.stringify({ resumen: 'Día.', top5: [{ titulo: 'Llamar dormidos', area: 'ventas', quien: 'Yuliani' }], preguntas: [{ area: 'cobranzas', pregunta: '¿Qué cliente grande paga hoy?' }] }), usage: {} };
  };
  const store = fakeStore();
  const result = await runReunion(ENV, okHttp, { store, call, now: NOW });
  assert.equal(result.preguntas, 1);
  const items = store.writes.filter((row) => row.table.startsWith('agent_items')).flatMap((row) => row.rows);
  const question = items.find((row) => row.clave === `ceo:cobranzas:${TODAY}`);
  assert.equal(question.tipo, 'pregunta-poli');
  assert.match(question.titulo, /^El CEO pregunta:/);
});

test('Administración y finanzas lee lo viejo de Administración y el reloj viejo no corre dos veces', async () => {
  const paths = [];
  const store = fakeStore();
  const select = store.select.bind(store);
  store.select = async (path) => { paths.push(path); return select(path); };
  const call = async ({ model }) => ({ ok: true, model, text: '{"ideas":[]}', usage: {} });
  const result = await runArea('administracion', ENV, okHttp, { store, call, now: NOW });
  assert.equal(result.area, 'tesorero');
  assert.ok(paths.some((path) => path.startsWith('agent_memory') && path.includes('agente=in.(tesorero,administracion)')));
  assert.ok(paths.some((path) => path.startsWith('agent_items') && path.includes('tipo=eq.propuesta') && path.includes('agente=in.(tesorero,administracion)')));
  const old = await MESA_CRONS['mesa-chica-administracion']();
  assert.equal(old.body.skipped, 'fusionada');
  assert.ok(MESA_CRONS['mesa-chica-coach']);
  assert.ok(PG_CRON_ALLOWED.has('mesa-chica-coach'));
});

test('Poli: lo que no sabe de Administración va a Administración y finanzas', async () => {
  const sent = [];
  const http = async (url, options) => { sent.push(JSON.parse(options.body)); return { ok: true, status: 201, json: async () => ({}) }; };
  await askMesa({ question: '¿Quién emite los recibos de los cheques?', agentId: 'administracion' }, ENV, http);
  assert.equal(sent[0][0].agente, 'tesorero');
});

// --- 5/12 (noche): filtro diario. Lo de las áreas queda en estudio y el CEO pasa a pendientes 5 propuestas y 3 preguntas ---

const synthesisWith = (propuestas, pregunta = '') => async ({ model, system }) => (system.includes('especialista de la')
  ? { ok: true, model, text: '{"ideas":[{"titulo":"Idea de un especialista cualquiera","porque":"dato","impacto":"medio"}]}', usage: {} }
  : { ok: true, model, text: JSON.stringify({ resumen: 'ok', propuestas, pregunta }), usage: {} });
const upserted = (store) => store.writes.filter((row) => row.op === 'upsert' && row.table.startsWith('agent_items')).flatMap((row) => row.rows).filter((row) => row.tipo !== 'hecho');

test('filtro: lo que propone un área queda en estudio; lo urgente pasa directo con tope de 2 por día entre todas', async () => {
  const { EN_ESTUDIO } = await import('../src/mesa-chica.mjs');
  const store = fakeStore({ state: { enabled: true, dailyBudget: 5, urgent: { [TODAY]: 1 } } });
  const call = synthesisWith([
    { titulo: 'Depositar el cheque que vence hoy', detalle: 'vence hoy', prioridad: 'alta', urgente: true, metrica: { nombre: 'Cheques vencidos', actual: '1 hoy (Cobros)', objetivo: '0' } },
    { titulo: 'Cobrar a un cliente grande hoy mismo', detalle: 'se cae hoy', prioridad: 'alta', urgente: true, metrica: { nombre: 'Deuda vencida', actual: '40 % (Saldos)', objetivo: '30 %' } },
    { titulo: 'Ordenar la cartera de cheques del mes', detalle: 'd', prioridad: 'media' },
  ], '¿Qué saldo mínimo querés en cada cuenta?');
  const result = await runArea('cobranzas', ENV, okHttp, { store, call, now: NOW });
  const rows = upserted(store);
  assert.equal(rows.filter((row) => row.estado === 'pendiente').length, 1, 'solo queda 1 urgente en el día (ya se usó otro)');
  assert.match(rows.find((row) => row.estado === 'pendiente').titulo, /^URGENTE: Depositar/);
  assert.equal(rows.filter((row) => row.estado === EN_ESTUDIO).length, 3, '2 propuestas y la pregunta para Felipe');
  assert.equal(result.urgentes, 1);
  assert.equal(store.mesa.urgent[TODAY], 2);
});

test('filtro: si la base todavía no conoce «en_estudio» (falta la migración), se guarda como antes', async () => {
  const store = fakeStore();
  const upsert = store.upsert.bind(store);
  store.upsert = async (table, rows) => {
    if (table.startsWith('agent_items') && rows.some((row) => row.estado === 'en_estudio')) throw new Error('new row violates check constraint "agent_items_estado_check" (23514)');
    return upsert(table, rows);
  };
  const result = await runArea('ventas', ENV, okHttp, { store, call: synthesisWith([{ titulo: 'Llamar a los aplicadores de Córdoba', detalle: 'd' }]), now: NOW });
  assert.equal(result.nuevas, 1);
  assert.ok(upserted(store).every((row) => row.estado === 'pendiente'));
  assert.equal(store.mesa.sinEnEstudio, TODAY);
});

test('reunión: el CEO pasa a pendientes como mucho 5 propuestas y 3 preguntas, con responsable; el resto sigue en estudio', async () => {
  const study = [
    ...Array.from({ length: 8 }, (_, index) => ({ id: `db-p${index + 1}`, agente: index % 2 ? 'ventas' : 'cobranzas', tipo: 'propuesta', estado: 'en_estudio', titulo: `Propuesta número ${index + 1}`, detalle: 'd', prioridad: 'media', datos: { mesa: true }, creado: '2026-12-05T13:00:00Z' })),
    ...Array.from({ length: 5 }, (_, index) => ({ id: `db-q${index + 1}`, agente: 'compras', tipo: 'pregunta', estado: 'en_estudio', titulo: `¿Pregunta número ${index + 1}?`, prioridad: 'media', datos: { mesa: true }, creado: '2026-12-04T13:00:00Z' })),
  ];
  const store = fakeStore();
  const select = store.select.bind(store);
  store.select = async (path) => (path.includes('tipo=in.(propuesta,pregunta)&clave=like.mesa') ? study : select(path));
  const call = async ({ model, system, messages }) => {
    if (system.includes('reunión del CEO')) return { ok: true, model, text: '{"apoyo":[],"objeta":[],"suma":""}', usage: {} };
    assert.match(messages[0].content, /PREGUNTAS PARA FELIPE EN ESTUDIO/);
    return { ok: true, model, text: JSON.stringify({ resumen: 'r', top5: ['p1', 'p2', 'p3', 'p4', 'p5'].map((id) => ({ id, titulo: id, area: 'ventas', quien: 'Yuliani' })).concat([{ id: 'p6', titulo: 'sobra', area: 'ventas', quien: 'x' }]), para_felipe: ['q1', 'q2', 'q3', 'q4'] }), usage: {} };
  };
  const result = await runReunion(ENV, okHttp, { store, call, now: NOW });
  const promoted = store.writes.filter((row) => row.op === 'update' && row.table === 'agent_items' && row.values.estado === 'pendiente');
  assert.equal(promoted.length, 8, '5 propuestas + 3 preguntas');
  assert.equal(result.promovidas, 8);
  assert.ok(promoted.filter((row) => row.filter.startsWith('id=eq.db-p')).every((row) => row.values.para_quien === 'Yuliani' && row.values.datos.promovido_por === 'CEO · reunión'));
  assert.equal(result.enEstudio, 5, 'quedan 3 propuestas y 2 preguntas en estudio');
});

test('resumen de la mañana: 5 prioridades con responsable y lo pendiente de antes de hoy', async () => {
  const { morningBrief } = await import('../src/mesa-chica.mjs');
  const brief = morningBrief({
    today: TODAY,
    minutes: [{ dia: '2026-12-04', acta: { top5: [{ titulo: 'Cobrar X', area: 'cobranzas', quien: 'Karen' }, { titulo: 'Secreto', area: 'rrhh', quien: 'Felipe' }] } }],
    items: [
      { id: 1, agente: 'ventas', tipo: 'propuesta', estado: 'pendiente', titulo: 'Vieja', datos: { mesa: true, promovido_dia: '2026-12-03' } },
      { id: 2, agente: 'ventas', tipo: 'propuesta', estado: 'pendiente', titulo: 'De hoy', datos: { mesa: true, promovido_dia: TODAY } },
      { id: 3, agente: 'ventas', tipo: 'propuesta', estado: 'en_estudio', titulo: 'En estudio', datos: { mesa: true } },
    ],
    visible: (area) => area !== 'rrhh',
  });
  assert.deepEqual(brief.prioridades.map((row) => row.quien), ['Karen']);
  assert.deepEqual(brief.sinResolver.map((row) => row.titulo), ['Vieja']);
  assert.equal(brief.enEstudio, 1);
  const React = (await import('react')).default;
  const { render, cleanup } = await import('@testing-library/react');
  const { loadJsxModule } = await import('./helpers/load-jsx.mjs');
  const { MesaMorningBrief } = await loadJsxModule('src/MesaMorningCard.jsx');
  const view = render(React.createElement(MesaMorningBrief, { brief }));
  try {
    assert.ok(view.container.textContent.includes('Cobrar X'));
    assert.ok(view.container.textContent.includes('Sin resolver de antes (1)'));
  } finally { cleanup(); }
});

test('métricas primero: una propuesta urgente SIN métrica queda en estudio, marcada y con «SIN MÉTRICA» en el detalle', async () => {
  const { EN_ESTUDIO } = await import('../src/mesa-chica.mjs');
  const store = fakeStore({ state: { enabled: true, dailyBudget: 5 } });
  const call = synthesisWith([
    { titulo: 'Cobrar a un cliente grande hoy mismo', detalle: 'se cae hoy', prioridad: 'alta', urgente: true },
    { titulo: 'Llamar a los dormidos de Resinplast', detalle: 'd', prioridad: 'media', metrica: { nombre: 'Clientes activos', actual: '370 (Contabilium, 12 meses)', objetivo: '400', medicion: 'cada lunes', publico: 'Resinplast' } },
  ], '');
  await runArea('cobranzas', ENV, okHttp, { store, call, now: NOW });
  const rows = upserted(store).filter((row) => row.tipo === 'propuesta' && row.grupo === 'mesa-chica');
  const sinMetrica = rows.find((row) => /Cobrar/.test(row.titulo));
  assert.equal(sinMetrica.estado, EN_ESTUDIO);
  assert.equal(sinMetrica.datos.sin_metrica, true);
  assert.match(sinMetrica.detalle, /SIN MÉTRICA/);
  const conMetrica = rows.find((row) => /dormidos/.test(row.titulo));
  assert.equal(conMetrica.datos.sin_metrica, undefined);
  assert.match(conMetrica.detalle, /Métrica: Clientes activos → hoy 370/);
});
