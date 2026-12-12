// Mesa de agentes unificada (6/12, Felipe: «¿por qué me pide respuestas u otras aprobar? Lo unificaría todo; que me
// pregunten solo lo necesario»): «Para vos hoy» (máx. 5, máx. 3 preguntas, por impacto), no repetir preguntas ya
// contestadas, tope de 3 preguntas por día entre todas las áreas y archivo solo a los 7 días. Anthropic siempre simulado.
import "./setup-dom.mjs"; // arma el DOM (jsdom) también si se corre este archivo solo: node --test <archivo>
import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { render, cleanup, fireEvent, waitFor } from '@testing-library/react';
import { loadJsxModule } from './helpers/load-jsx.mjs';
import { forYouToday, impactScore, isStale, kindOf, restList, FOR_YOU_MAX, FOR_YOU_QUESTIONS } from '../src/mesa-hoy.mjs';
import { ARCHIVED_BY, EN_ESTUDIO, FELIPE_ASKS_PER_DAY, answeredMatch, felipeAsksLeft, addFelipeAsks, staleMesaItems, AREA_PROMPT, MINUTES_PROMPT, areaMessages } from '../src/mesa-chica.mjs';
import { runArea, runReunion } from '../lib/mesa-chica.mjs';

const TODAY = '2026-12-05';
const NOW = Date.parse('2026-12-05T15:00:00Z');
const ENV = { SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'k', ANTHROPIC_API_KEY: 'sk-test' };
const okHttp = async () => ({ ok: true, status: 200, json: async () => [] });

let seq = 0;
const decision = (patch = {}) => ({ id: `d${seq += 1}`, agente: 'ventas', tipo: 'propuesta', estado: 'pendiente', clave: `mesa:ventas:d${seq}`, titulo: `Decisión ${seq}`, detalle: 'Por qué: dato del tablero\nQuién: Yuliani', prioridad: 'media', creado: `${TODAY}T10:00:00Z`, datos: { mesa: true, impacto: 'medio', promovido_dia: TODAY, promovido_por: 'CEO · reunión' }, ...patch });
const question = (titulo, patch = {}) => ({ id: `q${seq += 1}`, agente: 'cobranzas', tipo: 'pregunta', estado: 'pendiente', clave: `mesa:cobranzas:q${seq}`, titulo, para_quien: 'Felipe', prioridad: 'media', creado: `${TODAY}T10:00:00Z`, datos: { mesa: true, promovido_dia: TODAY }, ...patch });

test('qué es cada cosa: controles del Tesorero no son para Felipe; ideas, respuestas y en estudio aparte', () => {
  assert.equal(kindOf({ tipo: 'propuesta', estado: 'pendiente', agente: 'tesorero', clave: 'cierre:abc', datos: {} }), 'control');
  assert.equal(kindOf(decision()), 'decision');
  assert.equal(kindOf(decision({ agente: 'ideas', titulo: 'Idea: probar algo' })), 'idea');
  assert.equal(kindOf(decision({ datos: { mesa: true, origen: 'felipe' } })), 'respuesta');
  assert.equal(kindOf(question('¿Algo?', { estado: EN_ESTUDIO })), 'estudio');
});

test('orden por impacto: urgente primero, después la respuesta a tu pregunta, después impacto alto', () => {
  const low = decision({ titulo: 'Bajo', datos: { mesa: true, impacto: 'bajo', promovido_dia: TODAY } });
  const high = decision({ titulo: 'Alto', datos: { mesa: true, impacto: 'alto', promovido_dia: TODAY } });
  const urgent = decision({ titulo: 'URGENTE: cheque vence hoy', prioridad: 'alta', datos: { mesa: true, urgente: true, impacto: 'medio', promovido_dia: TODAY } });
  const reply = decision({ titulo: 'Respuesta a tu pregunta (Ventas): ¿cuánto vendimos?', datos: { mesa: true, origen: 'felipe', promovido_dia: TODAY } });
  const { top } = forYouToday({ items: [low, high, urgent, reply], today: TODAY });
  assert.deepEqual(top.map((entry) => entry.item.id), [urgent.id, reply.id, high.id, low.id]);
  assert.equal(top[0].title, 'cheque vence hoy', 'el título se muestra sin el prefijo URGENTE');
  assert.ok(impactScore(high, TODAY) > impactScore(low, TODAY));
});

test(`tope: como mucho ${FOR_YOU_MAX} cosas y ${FOR_YOU_QUESTIONS} preguntas; el resto sigue esperando abajo`, () => {
  const items = [
    ...Array.from({ length: 6 }, (_, i) => question(`¿Pregunta distinta número ${['uno', 'dos', 'tres', 'cuatro', 'cinco', 'seis'][i]} sobre ${['cheques', 'expresos', 'sueldos', 'stock', 'precios', 'cajas'][i]}?`, { prioridad: 'alta' })),
    ...Array.from({ length: 6 }, () => decision()),
  ];
  const result = forYouToday({ items, today: TODAY });
  assert.equal(result.top.length, FOR_YOU_MAX);
  assert.equal(result.top.filter((entry) => entry.kind === 'pregunta').length, FOR_YOU_QUESTIONS);
  assert.equal(result.waiting.length, items.length - FOR_YOU_MAX);
  assert.equal(FELIPE_ASKS_PER_DAY, 3);
});

test('no repite preguntas ya contestadas (aunque estén escritas distinto) ni dos áreas que preguntan lo mismo', () => {
  const answered = { id: 'a1', agente: 'tesorero', tipo: 'pregunta', estado: 'respondido', titulo: '¿Qué cuentas bancarias tiene cada empresa y para qué se usa cada una?', respuesta: 'Galicia para POLIPLAST, Santander para COMARG.', resuelto_at: '2026-12-01T10:00:00Z' };
  const again = question('¿Qué cuentas bancarias usa cada empresa?');
  const twinA = question('¿Quién aprueba los descuentos especiales a clientes grandes?', { prioridad: 'alta' });
  const twinB = question('¿Quién aprueba descuentos especiales para clientes grandes?', { agente: 'ventas' });
  const result = forYouToday({ items: [answered, again, twinA, twinB], today: TODAY });
  assert.deepEqual(result.top.map((entry) => entry.item.id), [twinA.id]);
  const closed = result.repeated.find((row) => row.item.id === again.id);
  assert.equal(closed.match.id, 'a1', 'se cierra con la respuesta anterior');
  assert.ok(result.repeated.some((row) => row.item.id === twinB.id));
  assert.ok(answeredMatch('¿Qué cuentas bancarias usa cada empresa?', [answered]));
  assert.equal(answeredMatch('¿Cuántos kits se arman por semana?', [answered]), null);
});

test('el banco «para conocerlos»: como mucho 1, solo si sobra lugar y nunca algo ya contestado', () => {
  const answered = { id: 'a1', agente: 'tesorero', tipo: 'pregunta', estado: 'respondido', titulo: '¿Quién es el contador de la empresa y cada cuánto se reúnen?', respuesta: 'El estudio X, una vez por mes.' };
  const bank = [
    { id: 'tesorero:q2', agent: 'tesorero', text: '¿Quién es el contador de la empresa y cada cuánto se reúnen?' },
    { id: 'ventas:q1', agent: 'ventas', text: '¿Cuántos contactos por día por comercial te parece un buen número?' },
    { id: 'ventas:q2', agent: 'ventas', text: '¿Qué familia de productos hay que empujar este mes?' },
  ];
  const result = forYouToday({ items: [answered], bank, today: TODAY });
  assert.deepEqual(result.top.map((entry) => entry.bank?.id), ['ventas:q1']);
  const full = forYouToday({ items: [answered, question('¿A?'), question('¿Qué expreso usa Rosario?'), question('¿Cuál es el saldo mínimo por cuenta?')], bank, today: TODAY });
  assert.ok(!full.top.some((entry) => entry.bank), 'con 3 preguntas reales no entra el banco');
});

test('los controles del Tesorero no suben (se cuentan aparte) y lo de más de 7 días se archiva solo', () => {
  const control = { id: 'c1', agente: 'tesorero', tipo: 'propuesta', estado: 'pendiente', clave: 'cierre:fca-1', grupo: 'cot-iva', titulo: 'COT con IVA: 0006-1', prioridad: 'alta', datos: { check: 'cot-iva' } };
  const old = decision({ creado: '2026-11-20T10:00:00Z', datos: { mesa: true, impacto: 'alto', promovido_dia: '2026-11-25' } });
  const result = forYouToday({ items: [control, old, decision()], today: TODAY });
  assert.equal(result.controls, 1);
  assert.equal(result.top.length, 1);
  assert.deepEqual(result.stale.map((row) => row.id), [old.id]);
  assert.ok(isStale(old, TODAY));
  assert.ok(!isStale(control, TODAY), 'los controles se cierran solos al corregirse en Contabilium');
  assert.deepEqual(staleMesaItems([old, control, decision()], TODAY).map((row) => row.id), [old.id]);
});

test('«Todo lo demás»: filtros por área, tipo y estado; los controles van agrupados por tema', () => {
  const controls = [1, 2, 3].map((n) => ({ id: `c${n}`, agente: 'tesorero', tipo: 'propuesta', estado: 'pendiente', clave: `cierre:${n}`, grupo: 'cot-iva', titulo: `COT con IVA: ${n}`, datos: {} }));
  const study = decision({ estado: EN_ESTUDIO, agente: 'compras', titulo: 'Negociar plazo con el proveedor' });
  const done = decision({ estado: 'resuelto', resuelto_por: ARCHIVED_BY, datos: { mesa: true, archivada: true } });
  const items = [...controls, study, done, decision()];
  const all = restList(items, { today: TODAY });
  assert.equal(all.total, 5);
  assert.equal(all.groups.filter((group) => group.kind === 'control').length, 1, 'los 3 controles en un grupo');
  assert.deepEqual(restList(items, { area: 'compras' }).groups.map((group) => group.items[0].id), [study.id]);
  assert.equal(restList(items, { kind: 'control' }).total, 3);
  assert.deepEqual(restList(items, { state: 'archivada' }).groups.map((group) => group.items[0].id), [done.id]);
  assert.equal(restList(items, { text: 'proveedor' }).total, 1);
});

test('el tope diario de preguntas se lleva en el estado de la mesa', () => {
  assert.equal(felipeAsksLeft({}, TODAY), 3);
  const state = addFelipeAsks(addFelipeAsks({}, TODAY, 2), TODAY, 1);
  assert.equal(felipeAsksLeft(state, TODAY), 0);
  assert.equal(felipeAsksLeft(state, '2026-12-06'), 3);
});

test('los prompts piden buscar antes de preguntar y reciben lo ya contestado', () => {
  assert.match(AREA_PROMPT, /ANTES DE PREGUNTARLE A FELIPE/);
  assert.match(MINUTES_PROMPT, /MEMORIA de las áreas/);
  const [message] = areaMessages({ area: 'ventas', board: 'x', answered: '- ¿Descuento máximo? → 10 %' });
  assert.match(message.content, /YA TE CONTESTARON/);
  assert.match(message.content, /Descuento máximo/);
});

// --- Servidor (store simulado) ---

function fakeStore({ state = { enabled: true, dailyBudget: 5 }, answered = [], openAsks = [], waiting = [], candidates = [] } = {}) {
  const writes = [];
  let mesa = state;
  return {
    writes,
    get mesa() { return mesa; },
    async select(path) {
      if (path.startsWith('crm_system_status') && path.includes('mesa-chica')) return [{ detail: mesa }];
      if (path.startsWith('agent_minutes') || path.startsWith('agent_memory') || path.startsWith('agent_profiles')) return [];
      if (path.startsWith('agent_items?select=agente,titulo,respuesta')) return answered;
      if (path.startsWith('agent_items?select=titulo&tipo=eq.pregunta')) return openAsks;
      if (path.startsWith('agent_items?select=id,tipo,estado,clave,datos,creado')) return waiting;
      if (path.startsWith('agent_items?select=id,agente,tipo,estado,titulo,detalle,prioridad,datos,creado')) return candidates;
      return [];
    },
    async count() { return 0; },
    async upsert(table, rows) { writes.push({ op: 'upsert', table, rows }); if (table === 'crm_system_status') mesa = rows[0].detail; },
    async update(table, filter, values) { writes.push({ op: 'update', table, filter, values }); },
    async insert(table, rows) { writes.push({ op: 'insert', table, rows }); return { conflict: false }; },
  };
}
const askCall = (pregunta) => async ({ model, system }) => (system.includes('especialista de la')
  ? { ok: true, model, text: '{"ideas":[{"titulo":"Revisar algo","porque":"dato","impacto":"medio"}]}', usage: {} }
  : { ok: true, model, text: JSON.stringify({ resumen: 'ok', propuestas: [], pregunta }), usage: {} });
const savedQuestions = (store) => store.writes.filter((row) => row.op === 'upsert' && row.table.startsWith('agent_items')).flatMap((row) => row.rows).filter((row) => row.tipo === 'pregunta');

test('servidor: un área no vuelve a preguntar lo que Felipe ya contestó', async () => {
  const store = fakeStore({ answered: [{ agente: 'ventas', titulo: '¿Qué descuento máximo puede ofrecer un comercial sin preguntar?', respuesta: '10 %', resuelto_at: '2026-12-01T10:00:00Z' }] });
  const result = await runArea('ventas', ENV, okHttp, { store, call: askCall('¿Qué descuento máximo puede dar un comercial sin preguntar?'), now: NOW });
  assert.equal(result.ok, true);
  assert.equal(result.pregunta, false);
  assert.equal(savedQuestions(store).length, 0);
});

test('servidor: con el tope del día gastado, RRHH (que va directo) queda en estudio', async () => {
  const store = fakeStore({ state: { enabled: true, dailyBudget: 5, felipeAsks: { [TODAY]: 3 } } });
  await runArea('rrhh', ENV, okHttp, { store, call: askCall('¿Quién liquida las horas extras de diciembre?'), now: NOW, force: true });
  const [saved] = savedQuestions(store);
  assert.equal(saved.estado, EN_ESTUDIO);
  const fresh = fakeStore();
  await runArea('rrhh', ENV, okHttp, { store: fresh, call: askCall('¿Quién liquida las horas extras de diciembre?'), now: NOW, force: true });
  assert.equal(savedQuestions(fresh)[0].estado, 'pendiente');
  assert.equal(fresh.mesa.felipeAsks[TODAY], 1, 'cuenta para el tope del día');
});

test('servidor: la reunión archiva lo de más de 7 días, cierra lo ya contestado y respeta el tope de preguntas', async () => {
  const old = { id: 'old1', tipo: 'propuesta', estado: 'pendiente', clave: 'mesa:ventas:vieja', datos: { mesa: true, promovido_dia: '2026-11-20' }, creado: '2026-11-19T10:00:00Z' };
  const rows = [
    { id: 'x1', agente: 'cobranzas', tipo: 'pregunta', estado: EN_ESTUDIO, titulo: '¿Qué cuentas bancarias usa cada empresa?', prioridad: 'media', datos: { mesa: true }, creado: `${TODAY}T10:00:00Z` },
    { id: 'x2', agente: 'ventas', tipo: 'pregunta', estado: EN_ESTUDIO, titulo: '¿Qué familia empujamos en enero?', prioridad: 'media', datos: { mesa: true }, creado: `${TODAY}T10:00:00Z` },
    { id: 'x3', agente: 'compras', tipo: 'pregunta', estado: EN_ESTUDIO, titulo: '¿Hasta qué monto compra Diego sin preguntar?', prioridad: 'media', datos: { mesa: true }, creado: `${TODAY}T10:00:00Z` },
  ];
  const store = fakeStore({
    state: { enabled: true, dailyBudget: 5, felipeAsks: { [TODAY]: 2 } },
    waiting: [old],
    candidates: rows,
    answered: [{ agente: 'tesorero', titulo: '¿Qué cuentas bancarias tiene cada empresa y para qué?', respuesta: 'Galicia y Santander.' }],
  });
  const call = async ({ model, system, messages }) => {
    if (system.includes('reunión del CEO')) return { ok: true, model, text: '{"apoyo":[],"objeta":[]}', usage: {} };
    assert.doesNotMatch(messages[0].content, /cuentas bancarias usa/, 'lo ya contestado no le llega al CEO');
    return { ok: true, model, text: JSON.stringify({ resumen: 'ok', top5: [], para_felipe: ['q1', 'q2'], decisiones: [], conflictos: [], preguntas: [] }), usage: {} };
  };
  const result = await runReunion(ENV, okHttp, { store, call, now: NOW });
  assert.equal(result.ok, true);
  assert.equal(result.archivadas, 1);
  assert.equal(result.yaContestadas, 1);
  const updates = store.writes.filter((row) => row.op === 'update');
  const archived = updates.find((row) => row.filter === 'id=eq.old1');
  assert.equal(archived.values.estado, 'resuelto');
  assert.equal(archived.values.resuelto_por, ARCHIVED_BY);
  assert.equal(updates.find((row) => row.filter === 'id=eq.x1').values.respuesta, 'Galicia y Santander.');
  const promoted = updates.filter((row) => row.values.estado === 'pendiente');
  assert.equal(promoted.length, 1, 'quedaba 1 pregunta en el tope del día');
  assert.equal(store.mesa.felipeAsks[TODAY], 3);
});

// --- Pantalla ---

function fakeSupabase(rows) {
  const updates = [];
  const query = (data) => {
    const chain = { select: () => chain, or: () => chain, order: () => chain, limit: () => chain, eq: () => chain, in: () => chain, then: (resolve) => resolve({ data, error: null }) };
    return chain;
  };
  return {
    updates,
    auth: { getSession: async () => ({ data: { session: { user: { email: 'felipe@grupopoliplast.com.ar' } } } }), getUser: async () => ({ data: { user: { email: 'felipe@grupopoliplast.com.ar' } } }) },
    from(table) {
      if (table === 'agent_profiles') return query([]);
      return {
        ...query(table === 'agent_items' ? rows : []),
        update(values) { updates.push(values); const chain = { eq: () => chain, in: () => chain, then: (resolve) => resolve({ error: null }) }; return chain; },
        upsert(values) { updates.push(values); return Promise.resolve({ error: null }); },
      };
    },
  };
}

test('pantalla: «Para vos hoy» con como mucho 5, el resto plegado, y «Sí» resuelve sin ejecutar nada', async () => {
  const items = [
    ...Array.from({ length: 7 }, (_, i) => decision({ titulo: `Propuesta ${i + 1}` })),
    question('¿Qué expreso conviene para Rosario?'),
    { id: 'c1', agente: 'tesorero', tipo: 'propuesta', estado: 'pendiente', clave: 'cierre:1', grupo: 'cot-iva', titulo: 'COT con IVA: 1', datos: {} },
  ];
  const supabase = fakeSupabase(items);
  const { AgentDesk } = await loadJsxModule('src/AgentDesk.jsx');
  const view = render(React.createElement(AgentDesk, { supabase }));
  try {
    await waitFor(() => assert.equal(view.container.querySelectorAll('.mesa-hoy-item').length, 5));
    assert.match(view.container.querySelector('.mesa-hoy-count').textContent, /5 para vos hoy/);
    assert.ok(!view.container.textContent.includes('79 propuestas'));
    assert.ok(view.container.textContent.includes('para corregir en Contabilium'), 'los controles se cuentan aparte');
    assert.ok(!view.container.querySelector('.mesa-rest'), '«Todo lo demás» arranca plegado');
    const yes = [...view.container.querySelectorAll('.mesa-hoy-item button')].find((button) => button.textContent.trim() === 'Sí');
    fireEvent.click(yes);
    await waitFor(() => assert.ok(supabase.updates.some((row) => row.estado === 'aprobado')));
    fireEvent.click(view.container.querySelector('.mesa-more-toggle'));
    assert.ok(view.container.querySelector('.mesa-rest'));
    assert.ok(view.container.querySelector('select[aria-label="Filtrar por área"]'));
    assert.ok(view.container.querySelector('select[aria-label="Filtrar por tipo"]'));
    assert.ok(view.container.querySelector('select[aria-label="Filtrar por estado"]'));
  } finally { cleanup(); }
});
