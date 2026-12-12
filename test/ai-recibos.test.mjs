// Entrenamiento de recibos (5/12): reglas de lectura con revisor y prueba del lector contra pagos confirmados.
// Anthropic, la base y el storage SIEMPRE simulados. Lo más importante: la prueba nunca escribe en el esquema recibos.
import "./setup-dom.mjs"; // arma el DOM (jsdom) también si se corre este archivo solo: node --test <archivo>
import test from 'node:test';
import assert from 'node:assert/strict';
import { RECIBOS_TOPICS, accuracyByField, bankOf, formatRules, perfectShare, rulesForPrompt } from '../src/recibos-reglas.mjs';
import { applyRulesReview, canRunRecibos, compareReading, evalCandidates, parseRules, recibosRun, readRecibosStage } from '../lib/ai-recibos.mjs';
import { leerConIa, olvidarReglasEnMemoria } from '../lib/recibos-lector.mjs';
import { stageIdle, stageOrder, trainingCron } from '../lib/ai-training.mjs';

const ENV = { SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'k', ANTHROPIC_API_KEY: 'sk-test' };
const RULES = [
  { id: 'a', topic: 'importes-fechas', text: 'Importes con punto de miles y coma decimal.' },
  { id: 'b', topic: 'echeq', text: 'En e-cheq la fecha es la de emisión.' },
  { id: 'c', topic: 'banco-galicia', text: 'En Galicia el número de operación está arriba a la derecha.' },
  { id: 'd', topic: 'orden-pago', text: 'Bruto = neto + retenciones.' },
  { id: 'e', topic: 'no-pagos', text: 'La COT no es un pago.' },
];

test('reglas por lectura: las generales siempre y el resto solo si coincide con el archivo', () => {
  const plain = rulesForPrompt(RULES, { nombre: 'comprobante.pdf', mime: 'application/pdf' }).map((rule) => rule.id);
  assert.deepEqual(plain.sort(), ['a', 'e']);
  const galicia = rulesForPrompt(RULES, { nombre: 'Transferencia Galicia 123.pdf', mime: 'application/pdf' }).map((rule) => rule.id);
  assert.ok(galicia.includes('c') && !galicia.includes('b'));
  const echeq = rulesForPrompt(RULES, { nombre: 'x.pdf', hint: { tipo: 'echeq' } }).map((rule) => rule.id);
  assert.equal(echeq[0], 'b', 'lo que coincide con lo leído antes va primero');
  const op = rulesForPrompt(RULES, { nombre: 'Orden de Pago 55.pdf' }).map((rule) => rule.id);
  assert.ok(op.includes('d'));
  assert.equal(rulesForPrompt(RULES, { nombre: 'x', max: 1 }).length, 1);
  assert.equal(bankOf('Comprobante BBVA'), 'bbva');
  assert.match(formatRules([RULES[1]]), /\[E-cheq\] En e-cheq/);
  assert.equal(formatRules([]), '');
  assert.ok(RECIBOS_TOPICS.some((topic) => topic.id === 'mercado-pago') && RECIBOS_TOPICS.some((topic) => topic.id === 'no-pagos'));
});

test('reglas propuestas: sin links ni CBU/CUIT; el revisor deja pasar solo las aprobadas', () => {
  const rules = parseRules('{"reglas":["En Santander el importe está en negrita arriba.","Ver https://banco.com","CBU 0170099220000067890123 es de Poliplast","corta"]}');
  assert.deepEqual(rules, ['En Santander el importe está en negrita arriba.']);
  const review = applyRulesReview(['Regla uno bien escrita', 'Regla dos dudosa nada'], '{"revision":[{"i":0,"ok":true,"regla":""},{"i":1,"ok":false}]}');
  assert.deepEqual(review.kept, ['Regla uno bien escrita']);
  assert.equal(review.rejected, 1);
  assert.equal(applyRulesReview(['x'], 'sin json').ok, false);
});

test('comparación: e-cheq por emisión, orden de pago por el neto, COT nunca es un pago, CUIT del cliente', () => {
  const pago = { importe: 1000, fecha_operacion: '2026-11-10', tipo: 'echeq', moneda: 'ARS', referencia: '000123', created_at: '2026-11-12T15:00:00Z', cliente: { cuit: '30-71234567-8' } };
  const ok = compareReading({ documento: 'comprobante_pago', tipo: 'echeq', importe: 1000, fecha_operacion: '2026-11-10', moneda: 'ARS', referencia: '123', pagador_cuit: '30712345678' }, pago, { nombre: 'echeq.pdf' });
  assert.ok(ok.every((field) => field.ok), JSON.stringify(ok));
  const op = compareReading({ documento: 'orden_pago', tipo: 'transferencia', importe: 1200, importe_neto: 1000, fecha_operacion: '2026-11-10' }, { ...pago, tipo: 'transferencia', referencia: null, cliente: null }, { nombre: 'op.pdf' });
  assert.ok(op.find((field) => field.campo === 'importe').ok);
  const cot = compareReading({ documento: 'venta_sin_factura', importe: 1000, fecha_operacion: '2026-11-10' }, pago, { nombre: 'cot.pdf' });
  assert.equal(cot.find((field) => field.campo === 'importe').ok, false);
  // Cheque físico: el recibo es del día en que se recibió (la carga), no la fecha impresa.
  const cheque = compareReading({ documento: 'comprobante_pago', tipo: 'cheque', importe: 1000, fecha_operacion: '2026-12-30' }, { ...pago, tipo: 'cheque', fecha_operacion: '2026-11-12', referencia: null, cliente: null }, { nombre: 'foto.jpg' });
  assert.ok(cheque.find((field) => field.campo === 'fecha').ok);
  const summary = accuracyByField([{ fields: ok }, { fields: cot }]);
  assert.equal(summary.find((row) => row.campo === 'importe').pct, 50);
  assert.equal(perfectShare([{ fields: ok }, { fields: cot }]), 50);
  assert.equal(evalCandidates([{ estado: 'confirmado', archivo_path: 'a.pdf' }, { estado: 'extraido', archivo_path: 'b.pdf' }, { estado: 'confirmado', archivo_path: 'c.pdf', extraccion_json: { _de_archivo_multiple: true } }, { estado: 'enviado', archivo_path: 'd.docx' }]).length, 1);
});

test('frena: apagada (salvo «Probar ahora»), pausa, fecha límite, tope diario y sin base', () => {
  const state = readRecibosStage({ recibos: { enabled: false } });
  assert.equal(canRunRecibos(state, { today: '2026-12-05' }), 'apagado');
  assert.equal(canRunRecibos(state, { today: '2026-12-05', manual: true }), '');
  assert.equal(canRunRecibos({ ...state, enabled: true }, { today: '2026-12-25' }), 'terminado');
  assert.equal(canRunRecibos({ ...state, enabled: true }, { today: '2026-12-05', paused: true }), 'pausa-global');
  assert.equal(canRunRecibos({ ...state, enabled: true, days: { '2026-12-05': 4 } }, { today: '2026-12-05' }), 'tope-diario');
  assert.equal(canRunRecibos({ ...state, enabled: true }, { today: '2026-12-05', hasBase: false }), 'sin-base');
});

// --- Base, storage y Anthropic simulados ---

function fakeWorld({ recibos = { enabled: true }, rules = [], pagos = [], correcciones = [], lectura = {}, paused = false } = {}) {
  const status = new Map([['ai-training', { recibos }], ['recibos-reglas', { rules }], ['automations-pause', { paused }]]);
  const writes = [];
  const anthropic = [];
  const http = async (url, options = {}) => {
    const method = options.method || 'GET';
    const headers = options.headers || {};
    const json = (data, status = 200) => ({ ok: status < 400, status, json: async () => data, text: async () => JSON.stringify(data), arrayBuffer: async () => new TextEncoder().encode('%PDF-1.4 prueba').buffer, headers: { get: () => null } });
    if (String(url).startsWith('https://api.anthropic.com')) {
      const body = JSON.parse(options.body);
      anthropic.push(body);
      const system = String(body.system || '');
      let text;
      if (/revisor exigente/.test(system)) text = '{"revision":[{"i":0,"ok":true},{"i":1,"ok":false,"motivo":"dudosa"}]}';
      else if (/entrenás a la IA que LEE|ERRORES REALES/.test(system)) text = '{"reglas":["En e-cheq la fecha del comprobante es la de emisión.","Una regla dudosa que el revisor descarta."]}';
      else text = JSON.stringify({ documento: 'comprobante_pago', tipo: 'transferencia', importe: 1500, fecha_operacion: '2026-11-20', moneda: 'ARS', referencia: '999', ...lectura });
      return json({ content: [{ type: 'text', text }], usage: { input_tokens: 3000, output_tokens: 400 }, stop_reason: 'end_turn', model: body.model });
    }
    if (String(url).includes('/storage/v1/object/')) {
      if (method !== 'GET') writes.push({ url, method });
      return json({});
    }
    const schema = headers['Accept-Profile'] || headers['Content-Profile'];
    if (schema === 'recibos' || method !== 'GET') {
      if (method !== 'GET') writes.push({ url: String(url), method, schema, body: options.body });
      if (method !== 'GET' && String(url).includes('/rest/v1/crm_system_status')) {
        for (const row of JSON.parse(options.body)) status.set(row.key, row.detail);
        return json([], 201);
      }
      if (String(url).includes('/pagos?')) return json(pagos);
      if (String(url).includes('/correcciones_lectura?')) return json(correcciones);
      return json([]);
    }
    const key = String(url).match(/key=eq\.([\w-]+)/)?.[1];
    if (key) return json(status.has(key) ? [{ detail: status.get(key) }] : []);
    return json([]);
  };
  return { http, status, writes, anthropic };
}

const PAGOS = [
  { id: 'p1', estado: 'confirmado', tipo: 'transferencia', importe: 1500, moneda: 'ARS', fecha_operacion: '2026-11-20', referencia: '999', archivo_path: '2026-11/aaa-galicia.pdf', created_at: '2026-11-20T14:00:00Z', cliente: { cuit: '30712345678' } },
  { id: 'p2', estado: 'recibo_emitido', tipo: 'transferencia', importe: 2000, moneda: 'ARS', fecha_operacion: '2026-11-21', referencia: '1000', archivo_path: '2026-11/bbb.jpg', created_at: '2026-11-21T14:00:00Z', cliente: null },
];

test('tanda de reglas: el experto escribe, el revisor aprueba y se publican; no toca el esquema recibos', async () => {
  olvidarReglasEnMemoria();
  const world = fakeWorld({ recibos: { enabled: true, pending: [{ id: 'echeq', topic: 'echeq', rules: ['En e-cheq la fecha del comprobante es la de emisión.', 'Una regla dudosa que el revisor descarta.'] }] } });
  const result = await recibosRun(ENV, world.http, { now: () => 0 + Date.now(), budgetMs: 52000 });
  assert.equal(result.ok, true);
  assert.equal(result.reglas, 1, 'pasa solo la aprobada');
  const published = world.status.get('recibos-reglas');
  assert.equal(published.rules.length, 1);
  assert.equal(published.rules[0].topic, 'echeq');
  const stage = world.status.get('ai-training').recibos;
  assert.ok(stage.topicsDone.includes('echeq'));
  assert.ok(stage.pending.length > 0, 'quedaron temas escritos para revisar en la próxima tanda');
  assert.equal(stage.lastKind, 'reglas');
  assert.ok(!world.writes.some((write) => write.schema === 'recibos' || write.url.includes('/storage/')));
  assert.ok(world.anthropic.every((body) => body.model === 'claude-opus-5-5'));
});

test('«Probar ahora»: relee los pagos confirmados SIN escribir en recibos, mide el acierto y guarda los errores', async () => {
  olvidarReglasEnMemoria();
  const world = fakeWorld({
    recibos: { enabled: false },
    rules: RULES,
    pagos: PAGOS,
    correcciones: [{ pago_id: 'p1', campo: 'importe', valor_leido: '15', valor_final: '1500', archivo: 'aaa-galicia.pdf' }, { pago_id: 'p9', campo: 'fecha', valor_leido: '2026-01-01', valor_final: '2026-01-02', archivo: 'z.pdf' }],
  });
  const result = await recibosRun(ENV, world.http, { evalOnly: true, manual: true, budgetMs: 52000 });
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(result.probados, 2);
  assert.ok(result.errores >= 1, 'el segundo pago no coincide en importe');
  // Nunca escribe en el esquema recibos ni en el storage (solo GET).
  assert.deepEqual(world.writes.filter((write) => write.schema === 'recibos' || write.url.includes('/storage/')), []);
  // La lectura de prueba usa las reglas y los ejemplos del equipo, pero no las correcciones del MISMO pago.
  const reads = world.anthropic.filter((body) => /Leés comprobantes/.test(body.system));
  assert.equal(reads.length, 2);
  const galicia = reads.find((body) => /aaa-galicia/.test(JSON.stringify(body.messages)));
  assert.match(galicia.system, /\[Banco Galicia\]/);
  assert.doesNotMatch(galicia.system, /«15»/);
  assert.match(galicia.system, /2026-01-01/);
  const stage = world.status.get('ai-training').recibos;
  assert.equal(stage.cycle.finished.length, 10, 'la vuelta terminó');
  assert.ok(stage.candidates.some((row) => row.campo === 'importe' && row.pago_id === 'p2'));
  const published = world.status.get('recibos-reglas');
  assert.equal(published.eval.leidos, 2);
  assert.ok(published.eval.porCampo.some((row) => row.campo === 'importe' && row.pct === 50));
  assert.ok(stage.days[Object.keys(stage.days)[0]] > 0, 'anota el gasto');
});

test('tope por tanda: no empieza a leer si no queda presupuesto', async () => {
  olvidarReglasEnMemoria();
  const today = new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10);
  const world = fakeWorld({ recibos: { enabled: true, dailyBudget: 4, days: { [today]: 3.9 } }, pagos: PAGOS });
  const result = await recibosRun(ENV, world.http, { evalOnly: true, budgetMs: 52000 });
  assert.equal(result.probados, 0);
  assert.equal(world.anthropic.length, 0);
});

test('el lector real suma las reglas que corresponden al archivo', async () => {
  olvidarReglasEnMemoria();
  const world = fakeWorld({ rules: RULES });
  const base = { get: async () => [], insert: async () => [] };
  const result = await leerConIa({ base, environment: ENV, http: world.http, mime: 'application/pdf', data: 'JVBERi0=', nombre: 'Orden de pago 12.pdf', sha: 'x' });
  assert.ok(result.datos);
  assert.equal(result.reglas, 3);
  assert.match(world.anthropic[0].system, /Bruto = neto \+ retenciones/);
  assert.doesNotMatch(world.anthropic[0].system, /Galicia/);
});

test('crons de entrenamiento: se turnan las etapas y si una no tiene nada que hacer sigue la próxima', async () => {
  assert.deepEqual(stageOrder(1), ['recibos', 'experts', 'classic']);
  assert.deepEqual(stageOrder(2), ['experts', 'recibos', 'classic']);
  assert.deepEqual(stageOrder(3, { recibos: false }), ['experts', 'classic']);
  assert.ok(stageIdle('experts', { ok: true, saved: 0, pending: 0, left: 0 }), 'expertos terminados: no frena al clásico');
  assert.ok(!stageIdle('experts', { ok: true, saved: 3, pending: 1, left: 9 }));
  assert.ok(stageIdle('recibos', { skipped: 'apagado' }));
  const world = fakeWorld({ recibos: { enabled: true } });
  const ran = [];
  const run = {
    recibos: async () => { ran.push('recibos'); return { ok: true, idle: true }; },
    experts: async () => { ran.push('experts'); return { ok: true, saved: 0, pending: 0, left: 0 }; },
    classic: async () => { ran.push('classic'); return { ok: true, saved: 2, left: 5 }; },
  };
  const result = await trainingCron({ query: { cron: 'entrenamiento-7' } }, ENV, world.http, { run });
  assert.equal(result.status, 200);
  assert.deepEqual(ran, ['recibos', 'classic'], 'los expertos están apagados: no se llaman');
  assert.deepEqual(Object.keys(result.body), ['recibos', 'classic']);
});

test('pantalla: la etapa Recibos muestra reglas, acierto por campo y «Probar ahora»', async () => {
  const React = (await import('react')).default;
  const { render, cleanup } = await import('@testing-library/react');
  const { loadJsxModule } = await import('./helpers/load-jsx.mjs');
  const { RecibosStage } = await loadJsxModule('src/IntensiveTraining.jsx');
  const recibos = { enabled: false, until: '2026-12-24', dailyBudget: 4, runBudget: 2, spentToday: 0.4, spentTotal: 1.2, rules: 12, topics: 18, topicsDone: 5, pending: 1, counts: { 'reglas-aprobadas': 12 }, eval: { total: 20, leidos: 18, perfectos: 61, usd: 0.6, finished: '2026-12-05', porCampo: [{ campo: 'importe', nombre: 'Importe', total: 18, ok: 17, pct: 94 }] }, history: [], candidates: [{ campo: 'fecha', leido: '2026-11-01', confirmado: '2026-11-02', tipo: 'echeq' }], byTopic: [{ id: 'echeq', name: 'E-cheq', rules: 3, done: true }] };
  const view = render(React.createElement(RecibosStage, { recibos, busy: '', onRun: () => {} }));
  try {
    const text = view.container.textContent;
    assert.ok(text.includes('Etapa 3: Recibos'));
    assert.ok(text.includes('94 %'));
    const probar = [...view.container.querySelectorAll('button')].find((button) => button.textContent === 'Probar ahora');
    assert.ok(probar && !probar.disabled, '«Probar ahora» anda aunque la etapa esté apagada');
  } finally { cleanup(); }
});
