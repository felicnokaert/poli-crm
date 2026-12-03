import { test } from 'node:test';
import assert from 'node:assert/strict';
import { agentAllowed, arenaAgents, estimateUsd, fichaText, isHardQuestion, pickAgents, routeTopics } from '../src/poli.mjs';
import { agentBrief, fallbackSynthesis, poliRoute, runArena, withDeadline } from '../lib/poli.mjs';
import { assistantAi } from '../lib/assistant-ai.mjs';
import { arenaHistory, agentSummary } from '../src/agent-desk.mjs';

const allows = (modules) => (module) => modules.includes(module);
const ventas = { email: 'brenda@grupopoliplast.com.ar', role: 'comercial', allows: allows(['sales', 'clients', 'quoter', 'tasks', 'mercadolibre', 'shopify']) };
const felipe = { email: 'felipe@grupopoliplast.com.ar', admin: true, allows: () => true };
const yuliani = { email: 'yuliani@grupopoliplast.com.ar', admin: true, allows: () => true };
const expedicion = { email: 'expedicion@grupopoliplast.com.ar', role: 'expedicion', allows: allows(['entregas', 'etiquetas']) };

test('enruta la pregunta al agente del tema', () => {
  assert.equal(routeTopics('¿Qué clientes nos deben más de 30 días?')[0].id, 'cobranzas');
  assert.equal(routeTopics('cuánto IVA lleva la COT de ayer')[0].id, 'tesorero');
  assert.equal(routeTopics('qué proveedor tiene mejor plazo para la resina importada')[0].id, 'compras');
  assert.equal(routeTopics('cuántos días de vacaciones le tocan a Diego')[0].id, 'rrhh');
  assert.equal(routeTopics('cómo le cotizo una espuma a un cliente nuevo')[0].id, 'ventas');
  assert.equal(routeTopics('qué publicamos esta semana en Instagram de Resinplast')[0].id, 'marketing');
  assert.equal(routeTopics('hola').length, 0);
  // «debería» no es «debe» (cobranzas); «cotizo» no es «COT» (tesorero).
  assert.ok(!routeTopics('debería llamarlo').some((entry) => entry.id === 'cobranzas'));
  assert.ok(!routeTopics('cotizo una espuma').some((entry) => entry.id === 'tesorero'));
  // Lo último de la charla también cuenta («¿y a cuántos días?»).
  assert.equal(routeTopics('¿y a cuántos días?', [{ role: 'user', text: 'clientes con saldo vencido' }])[0].id, 'cobranzas');
});

test('permisos: RRHH solo Felipe y sus lectores; expedición sin agentes de oficina', () => {
  assert.equal(agentAllowed('rrhh', felipe), true);
  assert.equal(agentAllowed('rrhh', yuliani), false, 'ser administradora no alcanza');
  assert.equal(agentAllowed('rrhh', { ...yuliani, rrhhReaders: ['yuliani@grupopoliplast.com.ar'] }), true);
  assert.equal(agentAllowed('cobranzas', ventas), false, 'sin recibos ni facturación');
  assert.equal(agentAllowed('ventas', ventas), true);
  for (const id of ['ventas', 'cobranzas', 'tesorero', 'lider', 'rrhh']) assert.equal(agentAllowed(id, expedicion), false, id);
  assert.equal(agentAllowed('asistente', expedicion), true);
  assert.equal(agentAllowed('ventas', ventas, { ventas: { activo: false } }), false, 'apagado en la Mesa');
  assert.deepEqual(pickAgents('cuántos días de vacaciones tengo', ventas), ['asistente']);
  assert.deepEqual(pickAgents('qué clientes nos deben plata', expedicion), ['asistente']);
  assert.deepEqual(arenaAgents('qué nos conviene hacer con los clientes que deben', expedicion), []);
});

test('la arena junta de 3 a 5 agentes que la persona puede usar', () => {
  const mesa = arenaAgents('¿Conviene contratar otro vendedor o subir la publicidad en Instagram?', felipe);
  assert.ok(mesa.length >= 3 && mesa.length <= 5, mesa.join(','));
  assert.ok(mesa.includes('ventas') && mesa.includes('marketing'));
  const brenda = arenaAgents('¿qué estrategia sigo con los clientes dormidos?', ventas);
  assert.ok(brenda.length >= 2 && !brenda.some((id) => ['cobranzas', 'tesorero', 'rrhh', 'compras', 'administracion'].includes(id)), brenda.join(','));
  assert.equal(isHardQuestion('¿Qué nos conviene: bajar el precio o dar plazo?'), true);
  assert.equal(isHardQuestion('cuánto rinde la epoxi'), false);
});

test('la ficha va al prompt; la de RRHH no llega a quien no la ve', () => {
  const desk = {
    profiles: { ventas: { ficha: { procesos_3_12: 'Felipe busca en frío.', notas: 'Descuento máximo 5 %.' } }, rrhh: { ficha: { procesos_3_12: 'SUELDO de Diego 999' }, lectores: [] } },
    answers: [{ agente: 'ventas', tipo: 'pregunta', estado: 'respondido', titulo: '¿Cuántos contactos por día?', respuesta: '20' }],
  };
  assert.match(fichaText(desk.profiles.ventas.ficha), /Notas de Felipe: Descuento máximo 5 %/);
  const brief = agentBrief('ventas', desk);
  assert.match(brief, /Felipe busca en frío/);
  assert.match(brief, /contactos por día\? → 20/);
  const route = poliRoute('cuántos días de vacaciones le quedan y el sueldo de Diego', { caller: { email: 'yuliani@grupopoliplast.com.ar' }, scope: { admin: true }, desk });
  assert.ok(!route.agents.includes('rrhh'));
  assert.doesNotMatch(route.addon, /SUELDO/);
  const felipeRoute = poliRoute('cuántos días de vacaciones le quedan a Diego', { caller: { email: 'felipe@grupopoliplast.com.ar' }, scope: { admin: true }, desk });
  assert.deepEqual(felipeRoute.agents, ['rrhh']);
  assert.match(felipeRoute.addon, /SUELDO de Diego/);
});

test('arena: agentes en paralelo, el que no llega queda afuera y el juez arma la respuesta', async () => {
  const calls = [];
  const call = async (args) => {
    calls.push(args);
    if (args.model === 'claude-opus-5-5') return { ok: true, model: args.model, text: '**Llamalos esta semana.**\n**En qué coinciden:** todos.', usage: { input_tokens: 4000, output_tokens: 600 } };
    if (/Compras/.test(args.system)) return new Promise(() => {}); // nunca contesta
    return { ok: true, model: args.model, text: `Mirada de ${args.system.match(/SOMBRERO: ([^(]+)/)[1]}`, usage: { input_tokens: 3000, output_tokens: 400 } };
  };
  const result = await runArena({ question: '¿Qué hacemos?', agentIds: ['ventas', 'cobranzas', 'compras'], call, environment: {}, agentTimeoutMs: 60, budgetMs: 20000 });
  assert.equal(result.ok, true);
  assert.match(result.text, /Llamalos esta semana/);
  assert.equal(result.judge, 'claude-opus-5-5');
  assert.deepEqual(result.agents.map((agent) => agent.ok), [true, true, false]);
  assert.match(result.agents[2].error, /No llegó/);
  const judgeCall = calls.find((entry) => entry.model === 'claude-opus-5-5');
  assert.match(judgeCall.messages[0].content, /### Ventas[\s\S]*### Cobranzas/);
  assert.doesNotMatch(judgeCall.messages[0].content, /### Compras/);
  assert.equal(calls[0].model, 'claude-sonnet-5-5');
  // 2 agentes sonnet (3000/400 = 0,010 c/u) + juez opus (4000/600 = 0,028)
  assert.ok(Math.abs(result.usd - 0.048) < 1e-9, String(result.usd));
});

test('arena: sin tiempo para el juez o con el juez caído, igual devuelve lo de cada agente', async () => {
  const slowJudge = async (args) => (args.model === 'claude-opus-5-5' ? { ok: false, error: 'El juez no llegó a tiempo.' } : { ok: true, text: 'ok', usage: {} });
  const noJudge = await runArena({ question: 'x', agentIds: ['ventas', 'lider'], call: slowJudge, environment: {} });
  assert.equal(noJudge.ok, true);
  assert.equal(noJudge.judge, null);
  assert.match(noJudge.text, /juez no llegó a tiempo/);
  assert.match(fallbackSynthesis([{ name: 'Ventas', text: 'A' }]), /\*\*Ventas:\*\* A/);
  let clock = 0;
  const late = await runArena({ question: 'x', agentIds: ['ventas', 'lider'], call: async () => { clock = 50000; return { ok: true, text: 'ok', usage: {} }; }, environment: {}, now: () => clock });
  assert.equal(late.judge, null, 'sin tiempo no llama al juez');
  const none = await runArena({ question: 'x', agentIds: ['ventas'], call: async () => ({ ok: false, error: 'caído' }), environment: {} });
  assert.equal(none.ok, false);
  assert.equal(await withDeadline(new Promise(() => {}), 5, 'tarde'), 'tarde');
});

test('costo aproximado por modelo', () => {
  assert.ok(Math.abs(estimateUsd('claude-sonnet-5-5', { input: 10000, output: 1000 }) - 0.03) < 1e-9);
  assert.ok(Math.abs(estimateUsd('claude-opus-5-5', { input_tokens: 10000, output_tokens: 1000 }) - 0.06) < 1e-9);
  assert.ok(Math.abs(estimateUsd('claude-haiku-5-5', { input: 1e6 }) - 0.1) < 1e-9);
});

test('la Mesa separa el historial de la arena de «Hoy hizo»', () => {
  const items = [
    { id: 1, agente: 'asistente', tipo: 'hecho', grupo: 'arena', titulo: '¿Conviene subir precios?', detalle: 'Sí', creado: '2026-12-03T10:00:00Z', datos: { agents: [{ id: 'ventas' }] } },
    { id: 2, agente: 'asistente', tipo: 'hecho', grupo: 'arena', titulo: 'Plazo a proveedores', detalle: 'No', creado: '2026-12-03T11:00:00Z', datos: { agents: [{ id: 'compras' }] } },
  ];
  assert.deepEqual(arenaHistory(items).map((item) => item.id), [2, 1]);
  assert.deepEqual(arenaHistory(items, { agent: 'ventas' }).map((item) => item.id), [1]);
  assert.deepEqual(arenaHistory(items, { text: 'proveedores' }).map((item) => item.id), [2]);
  assert.equal(agentSummary('asistente', items, { today: '2026-12-03' }).lastDone, null);
});

// --- De punta a punta con la acción 'assistant' (sin Anthropic real) ---
const env = { SUPABASE_URL: 'https://db', SUPABASE_SERVICE_ROLE_KEY: 'svc', ANTHROPIC_API_KEY: 'k' };
const json = (body, status = 200) => ({ ok: status < 300, status, json: async () => body, text: async () => JSON.stringify(body) });
function world({ email = 'brenda@grupopoliplast.com.ar', role = 'comercial', answer } = {}) {
  const calls = [];
  const http = async (url, options = {}) => {
    calls.push({ url, options });
    if (url.endsWith('/auth/v1/user')) return json({ id: 'u1', email, email_confirmed_at: '2026-01-01T00:00:00Z' });
    if (url === 'https://api.anthropic.com/v1/messages') {
      const sent = JSON.parse(options.body);
      return json(answer ? answer(sent) : { model: sent.model, content: [{ type: 'text', text: 'Respuesta' }], usage: { input_tokens: 5000, output_tokens: 300 } });
    }
    if (url.includes('/rest/v1/agent_profiles')) return json([{ agente: 'ventas', ficha: { notas: 'Nunca más de 5 % de descuento.' }, activo: true, lectores: [] }, { agente: 'rrhh', ficha: { notas: 'SUELDOS' }, activo: true, lectores: [] }]);
    if (url.includes('/rest/v1/app_user_roles')) return json(role ? [{ role }] : []);
    if (url.includes('/rest/v1/')) return options.method === 'POST' ? json(null, 201) : json([]);
    return json({}, 404);
  };
  return { http, calls };
}
const req = (body) => ({ headers: { authorization: 'Bearer t' }, body: { action: 'assistant', ...body } });
const anthropicCalls = (calls) => calls.filter((call) => call.url.includes('anthropic')).map((call) => JSON.parse(call.options.body));

test('Poli en el chat: Sonnet, sombrero de Ventas con su ficha, sin RRHH, y dice con quién contestó', async () => {
  const { http, calls } = world();
  const result = await assistantAi(req({ question: '¿Qué descuento le puedo hacer a un cliente que compra seguido?', poli: true }), env, http);
  assert.equal(result.body.ok, true);
  assert.deepEqual(result.body.agents.map((agent) => agent.id), ['ventas']);
  assert.ok(result.body.usd > 0);
  const [sent] = anthropicCalls(calls);
  assert.equal(sent.model, 'claude-sonnet-5-5');
  assert.match(sent.system, /Nunca más de 5 % de descuento/);
  assert.doesNotMatch(sent.system, /SUELDOS/);
  assert.equal(sent.fallbacks, 'default');
  assert.ok(calls.some((call) => call.url.includes('crm_system_status') && call.options.method === 'POST' && /poli-usage/.test(call.options.body)), 'registra el costo');
  // POLI_MODEL lo cambia.
  const other = world();
  await assistantAi(req({ question: 'hola', poli: true }), { ...env, POLI_MODEL: 'claude-haiku-5-5' }, other.http);
  assert.equal(anthropicCalls(other.calls)[0].model, 'claude-haiku-5-5');
});

test('arena de punta a punta: agentes en Sonnet, juez en Opus, queda en el historial', async () => {
  const { http, calls } = world({
    email: 'yuliani@grupopoliplast.com.ar', role: 'admin',
    answer: (sent) => ({ model: sent.model, content: [{ type: 'text', text: sent.model === 'claude-opus-5-5' ? '**Final**' : 'Mirada' }], usage: { input_tokens: 3000, output_tokens: 300 } }),
  });
  const result = await assistantAi(req({ mode: 'arena', question: '¿Qué nos conviene: más vendedores o más publicidad?' }), env, http);
  assert.equal(result.body.ok, true);
  assert.equal(result.body.text, '**Final**');
  const sent = anthropicCalls(calls);
  assert.equal(sent.at(-1).model, 'claude-opus-5-5');
  assert.ok(sent.slice(0, -1).every((entry) => entry.model === 'claude-sonnet-5-5' && !entry.tools));
  assert.ok(sent.length >= 4 && sent.length <= 6);
  assert.ok(!sent.some((entry) => /SUELDOS/.test(entry.system)), 'RRHH nunca a quien no lo ve');
  assert.ok(calls.some((call) => call.url.includes('/rest/v1/agent_items') && /"grupo":"arena"/.test(call.options.body)), 'guarda el historial');
});

test('expedición no usa la mesa y en el chat no recibe agentes de oficina', async () => {
  const { http, calls } = world({ email: 'expedicion@grupopoliplast.com.ar', role: null });
  const arena = await assistantAi(req({ mode: 'arena', question: '¿Qué nos conviene hacer con los clientes que deben?' }), env, http);
  assert.equal(arena.body.reason, 'sin-mesa');
  assert.equal(anthropicCalls(calls).length, 0);
  const chat = await assistantAi(req({ question: '¿Qué clientes nos deben plata?', poli: true }), env, http);
  assert.deepEqual(chat.body.agents.map((agent) => agent.id), ['asistente']);
});
