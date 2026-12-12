// Mesa chica (07/12): Producción, Sistemas y procesos, calidad de datos, preguntas de Felipe y cómo se comunican.
// Anthropic y la base SIEMPRE simulados.
import "./setup-dom.mjs"; // arma el DOM (jsdom) también si se corre este archivo solo: node --test <archivo>
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MESA_AREAS, MESA_AREA_IDS, MESA_ORG, PROCESS_RULE, SPECIALIST_PROMPT, AREA_PROMPT, AREA_ROLE, MINUTES_PROMPT, areaComms, areaMessages,
  felipeAnswerItem, isFelipeQuestion, sortPoliQuestions,
} from '../src/mesa-chica.mjs';
import { AREA_SECTIONS, dosificadoSection, kitsSection, integrationsSection, CARROZADOS_PENDIENTE } from '../src/mesa-chica-board.mjs';
import { AGENT_BY_ID, DESK_AGENTS } from '../src/agent-desk.mjs';
import { routeTopics, AGENT_MODULES } from '../src/poli.mjs';
import {
  rubroCheck, sellerCheck, usdCheck, mlSkuCheck, legajoCheck, negativeStockCheck, qualityFindings, qualitySection, qualityProposals, weekOf,
} from '../src/mesa-data-quality.mjs';
import { runArea, MESA_CRONS } from '../lib/mesa-chica.mjs';
import { PG_CRON_ALLOWED } from '../lib/pg-cron-auth.mjs';
import { readFileSync } from 'node:fs';

const TODAY = '2026-12-07';
const NOW = Date.parse('2026-12-07T15:00:00Z');
const ENV = { SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'k', ANTHROPIC_API_KEY: 'sk-test' };

test('empresa completa: CEO + 9 áreas (con Producción y Sistemas), 10 especialistas cada una, en la Mesa y en el organigrama', () => {
  for (const id of ['lider', 'ventas', 'cobranzas', 'compras', 'tesorero', 'marketing', 'rrhh', 'produccion', 'sistemas', 'coach']) {
    assert.ok(MESA_AREA_IDS.includes(id), id);
    assert.ok(AGENT_BY_ID[id], id);
    assert.equal(MESA_AREAS[id].length, 10, id);
    assert.ok(MESA_AREAS[id].every((row) => row.method), `${id}: cada especialista con su método`);
  }
  assert.equal(MESA_ORG.ceo, 'lider');
  assert.deepEqual([...MESA_ORG.areas].sort(), MESA_AREA_IDS.filter((id) => id !== 'lider').sort());
  assert.ok(DESK_AGENTS.some((row) => row.id === 'produccion') && DESK_AGENTS.some((row) => row.id === 'sistemas'));
  const produccion = MESA_AREAS.produccion.map((row) => `${row.name} ${row.method}`).join(' ');
  for (const who of ['Ford', 'Ohno', 'Womack', 'Goldratt', 'Deming', '5S', 'SMED', 'Six Sigma', 'Seguridad e higiene', 'kits']) assert.match(produccion, new RegExp(who, 'i'), who);
  assert.match(AGENT_BY_ID.produccion.questions[0], /CARROZADOS/);
  const sistemas = MESA_AREAS.sistemas.map((row) => `${row.name} ${row.method}`).join(' ');
  for (const what of ['BPMN', 'Kaizen', 'UX', 'NUNCA código', 'QA', 'datos', 'secretos', 'automatizaciones', 'Integraciones', 'Documentación']) assert.match(sistemas, new RegExp(what, 'i'), what);
  assert.match(AREA_ROLE.sistemas, /PEDIDO DE MEJORA/);
  assert.match(MINUTES_PROMPT, /produccion = Producción/);
  assert.match(MINUTES_PROMPT, /sistemas = Sistemas y procesos/);
});

test('cada área piensa como ingeniero de procesos (regla corta en los dos prompts)', () => {
  for (const word of ['PROCESO', 'PASO', 'CAMBIO', 'QUIÉN', 'CÓMO SE MIDE']) assert.ok(PROCESS_RULE.includes(word), word);
  assert.ok(SPECIALIST_PROMPT.includes(PROCESS_RULE) && AREA_PROMPT.includes(PROCESS_RULE));
  assert.ok(PROCESS_RULE.length < 220, 'corta: no suma muchos tokens');
});

test('calidad de datos: un especialista en el CEO y en Administración y finanzas, y la sección en su tablero', () => {
  for (const area of ['lider', 'tesorero']) {
    assert.ok(MESA_AREAS[area].some((row) => row.id === 'calidad-datos'), area);
    assert.ok(AREA_SECTIONS[area].includes('calidad'), area);
  }
  assert.ok(AREA_SECTIONS.sistemas.includes('calidad') && AREA_SECTIONS.sistemas.includes('integraciones'));
  assert.ok(AREA_SECTIONS.produccion.includes('dosificado') && AREA_SECTIONS.produccion.includes('carrozados'));
});

test('crons: Producción y Sistemas en la lista cerrada, en MESA_CRONS y en la migración (minutos libres)', () => {
  for (const name of ['mesa-chica-produccion', 'mesa-chica-sistemas']) {
    assert.ok(PG_CRON_ALLOWED.has(name), name);
    assert.ok(MESA_CRONS[name], name);
  }
  const sql = readFileSync(new URL('../supabase/migrations/20261207_mesa_produccion_sistemas.sql', import.meta.url), 'utf8');
  assert.match(sql, /'mesa-chica-produccion', '42 11-23\/2 \* \* 1-6'/);
  assert.match(sql, /'mesa-chica-sistemas', +'47 11-23\/2 \* \* 1-6'/);
  assert.match(sql, /cron\.unschedule/);
  assert.match(sql, /on conflict \(clave\) do nothing/);
});

test('Poli manda las preguntas de producción y de sistemas a su área', () => {
  assert.equal(routeTopics('¿Cómo organizamos la producción de kits dosificados?')[0].id, 'produccion');
  assert.equal(routeTopics('La pantalla de entregas no anda, ¿qué automatización hacemos?')[0].id, 'sistemas');
  assert.deepEqual(AGENT_MODULES.produccion, ['stock', 'entregas', 'compras']);
});

// --- Calidad de datos (sin IA) ---

test('sin rubro: encuentra los que SÍ tienen rubro (código casi igual, rubro como número, familia en Stock)', () => {
  const result = rubroCheck({
    sold: [
      { codigo: '770IR', nombre: 'Poliol 770', unidades_3m: 8 },
      { codigo: 'ISOPMTAM', nombre: 'Iso tambor', unidades_3m: 3 },
      { codigo: 'PG-1', nombre: 'Pigmento', unidades_3m: 2 },
      { codigo: 'RARO-1', nombre: 'Sin pista', unidades_3m: 20 },
      { codigo: 'OK-1', nombre: 'Con familia', unidades_3m: 50 },
      { codigo: 'FLETE', nombre: 'Flete', unidades_3m: 9 },
      { codigo: 'VIEJO', nombre: 'Sin venta', unidades_3m: 0 },
    ],
    catalog: [{ sku: '770-IR', family: 'Poliuretano' }, { sku: 'OK-1', family: 'Resinas' }],
    costs: [{ sku: 'ISOPMTAM', rubro: '4512' }],
    config: [{ sku: 'PG-1', familia: 'Pigmentos' }],
  });
  assert.equal(result.total, 4, 'el flete y lo que no se vendió no cuentan');
  assert.equal(result.conPista, 3);
  assert.match(result.ejemplos[0].pista, /770-IR.*Poliuretano/);
  assert.ok(result.ejemplos.some((row) => /número \(4512\)/.test(row.pista)));
  assert.equal(result.ejemplos.at(-1).sku, 'RARO-1', 'los que tienen pista van primero');
});

test('clientes sin comercial, comprobantes sin dólar, ML sin catálogo, legajos y stock negativo', () => {
  const comps = [
    { company: 'POLIPLAST', cliente_id: '1', cliente: 'Sin vendedor SA', tipo: 'FCA', neto: 1000, moneda: '12756', tc: 1, vendedor: '' },
    { company: 'POLIPLAST', cliente_id: '2', cliente: 'Poliocho', tipo: 'COT', neto: 500, moneda: '12756', tc: 1, vendedor: '18003' },
    { company: 'POLIPLAST', cliente_id: '3', cliente: 'Con vendedor', tipo: 'FCA', neto: 800, moneda: '12756', tc: 1, vendedor: '7' },
    { company: 'POLIPLAST', cliente_id: '4', cliente: 'Asignado', tipo: 'FCA', neto: 800, moneda: '12756', tc: 1, vendedor: '' },
    { company: 'COMARG', cliente_id: '9', cliente: 'Pesos', tipo: 'FCB', numero: '0001-1', fecha: '2026-12-01', neto: 100000, moneda: '1', tc: null, vendedor: '7' },
  ];
  const sellers = sellerCheck({ comps, assigned: new Set(['ficha:POLIPLAST:4']) });
  assert.equal(sellers.total, 2);
  assert.equal(sellers.ejemplos[0].cliente, 'Sin vendedor SA');
  const usd = usdCheck({ comps, itemsWithoutUsd: 3 });
  assert.equal(usd.total, 1);
  assert.equal(usd.renglones, 3);
  const ml = mlSkuCheck({ items: [
    { sku: 'PS-PU46', title: 'Espuma', sold_quantity: 9 },
    { sku: '', variation_skus: [{ sku: 'BL-10' }], title: 'Balde', sold_quantity: 3 },
    { sku: 'XX-1', title: 'Otro', sold_quantity: 40 },
    { sku: 'PSPU-46', title: 'Casi', sold_quantity: 1 },
    { sku: '', title: 'Sin SKU', sold_quantity: 1 },
  ], catalogSkus: ['PS-PU46', 'BL-10'] });
  assert.equal(ml.total, 2);
  assert.equal(ml.sinSku, 1);
  assert.equal(ml.casiIguales, 1);
  assert.equal(ml.ejemplos[0].sku, 'XX-1');
  const legajos = legajoCheck([{ estado: 'activo', cuil: '20-1', ingreso_real: '2020-01-01', sector: 'Depósito', razon_social: 'X', fecha_nacimiento: '' }, { estado: 'baja', cuil: '' }]);
  assert.equal(legajos.conFaltantes, 1);
  assert.deepEqual(legajos.faltan, [{ dato: 'fecha de nacimiento', cuantos: 1 }]);
  assert.ok(!JSON.stringify(legajos).includes('Depósito'), 'de RRHH solo conteos');
  const stock = negativeStockCheck({ companies: { POLIPLAST: { items: { 'A-1': { t: -4, d: { vd: -4 } }, 'B-1': { t: 3 } } } } });
  assert.deepEqual(stock.ejemplos, [{ sku: 'A-1', total: -4 }]);
});

test('lo encontrado pasa al tablero y a propuestas concretas con cuántos y ejemplos (y si falla un control, no rompe)', () => {
  const findings = qualityFindings({
    sold: [{ codigo: '770IR', nombre: 'Poliol', unidades_3m: 2 }], catalog: [{ sku: '770-IR', family: 'Poliuretano' }],
    comps: [{ company: 'POLIPLAST', cliente_id: '1', cliente: 'Cliente', tipo: 'FCA', neto: 9000, moneda: '12756', tc: 1, vendedor: '' }],
    mlItems: [{ sku: 'ZZ', title: 'Algo', sold_quantity: 5 }], legajos: null, stockDetail: { companies: { POLIPLAST: { items: { X: { t: -1 } } } } },
  });
  assert.equal(findings.legajos, null);
  const text = qualitySection(findings);
  assert.match(text, /Calidad de datos/);
  assert.match(text, /«Sin rubro»: 1 \(1 con pista/);
  const proposals = qualityProposals(findings);
  assert.deepEqual(proposals.map((row) => row.check), ['rubro', 'vendedor', 'ml-sku', 'stock']);
  assert.match(proposals[0].titulo, /Corregir 1 productos que salen «Sin rubro».*sí tienen rubro/);
  assert.match(proposals[1].titulo, /Asignar comercial a 1 clientes.*US\$ 9\.000/);
  assert.equal(proposals[1].prioridad, 'alta');
  assert.equal(weekOf('2026-12-07'), '2026-12-07');
  assert.equal(weekOf('2026-12-10'), '2026-12-07');
});

test('tableros de Producción y Sistemas: dosificado, kits, carrozados pendiente y conexiones con problema', () => {
  const dosif = dosificadoSection([{ id: 1, fecha: '05/12/2026', deposito: 'Villa Domínico' }, { id: 2, fecha: '01/10/2026', deposito: 'Mar del Plata' }], [{ planilla_id: 1, sku: 'kt-618-20', cantidad: 3 }, { planilla_id: 2, sku: 'VIEJO', cantidad: 9 }], { today: TODAY });
  assert.match(dosif, /kits armados: 3/);
  assert.match(dosif, /KT-618-20: 3 kits/);
  assert.ok(!dosif.includes('VIEJO'));
  const kits = kitsSection([{ codigo: 'KT-618-20', nombre: 'Kit', unidades_1m: 9, unidades_3m: 9 }, { codigo: 'BALDE', nombre: 'Balde', unidades_1m: 50, unidades_3m: 90 }], []);
  assert.match(kits, /Suben fuerte.*: 1/);
  assert.ok(!kits.includes('BALDE'));
  assert.match(CARROZADOS_PENDIENTE, /NO está descripto/);
  const integ = integrationsSection([
    { key: 'integration:shopify', ok: true, last_run_at: '2026-12-07T10:00:00Z', detail: {} },
    { key: 'integration:mercadolibre-1', ok: false, last_run_at: '2026-12-07T10:00:00Z', detail: { problems: ['token vencido'] } },
    { key: 'integration:contabilium', ok: true, last_run_at: '2026-12-01T10:00:00Z', detail: {} },
    // 11/12: dadas de baja o manuales no cuentan.
    { key: 'integration:entrenamiento-7', ok: true, last_run_at: '2026-11-01T10:00:00Z', detail: {} },
    { key: 'integration:mercadolibre-clips-9', ok: true, last_run_at: '2026-11-01T10:00:00Z', detail: {} },
    { key: 'integration:mesa-chica-administracion', ok: true, last_run_at: '2026-11-01T10:00:00Z', detail: {} },
    { key: 'integration:mercadolibre', ok: false, last_run_at: '2026-10-29T10:00:00Z', detail: {} },
  ], { now: NOW });
  assert.match(integ, /Revisadas: 3\. Con problema: 2/);
  assert.match(integ, /mercadolibre-1: falló \(token vencido\)/);
  assert.ok(!integ.includes('entrenamiento-7'));
});

// --- Preguntas de Felipe y cómo se comunican ---

test('preguntas de Felipe: van primero, se marcan [FELIPE] y su respuesta queda pendiente para él', () => {
  const rows = [
    { id: 'p', clave: 'poli:ventas:x', titulo: 'De Poli', creado: '2026-12-01' },
    { id: 'c', clave: 'ceo:ventas:2026-12-06', titulo: 'Del CEO', creado: '2026-12-06', datos: { ceo: true } },
    { id: 'f', clave: 'felipe-tesoreria:ventas:2026-12-05', titulo: 'Felipe pregunta: ¿cómo acomodarías Tesorería?', creado: '2026-12-05', datos: { origen: 'felipe' } },
  ];
  assert.deepEqual(sortPoliQuestions(rows).map((row) => row.id), ['f', 'c', 'p']);
  assert.ok(isFelipeQuestion(rows[2]) && !isFelipeQuestion(rows[1]));
  const message = areaMessages({ area: 'ventas', board: 'b', poliQuestions: sortPoliQuestions(rows) })[0].content;
  assert.match(message, /\[f\] \[FELIPE\] Felipe pregunta/);
  assert.match(AREA_PROMPT, /\[FELIPE\].*PRIMERO/);
  const item = felipeAnswerItem({ area: 'ventas', question: rows[2], answer: 'Así.', today: TODAY, nowIso: 'x' });
  assert.equal(item.estado, 'pendiente');
  assert.equal(item.prioridad, 'alta');
  assert.match(item.clave, /^mesa:ventas:respuesta-felipe:f$/);
  assert.match(item.titulo, /^Respuesta a tu pregunta \(Ventas\): ¿cómo acomodarías Tesorería\?/);
});

test('cómo se comunican: preguntas de Poli, del CEO y de Felipe, lo que contestó y el debate', () => {
  const comms = areaComms({
    asks: [
      { agente: 'administracion', clave: 'poli:administracion:x', estado: 'respondido' },
      { agente: 'tesorero', clave: 'ceo:tesorero:d', estado: 'pendiente', datos: { ceo: true } },
      { agente: 'tesorero', clave: 'felipe-tesoreria:tesorero:d', estado: 'respondido', datos: { origen: 'felipe' } },
    ],
    items: [{ agente: 'tesorero', tipo: 'pregunta' }, { agente: 'tesorero', tipo: 'propuesta' }],
    acta: { acta: { propuestas: [{ id: 'p1', agente: 'tesorero' }], debate: [{ area: 'ventas', apoyo: ['p1'], objeta: [{ id: 'p1', motivo: 'no' }] }] } },
  });
  assert.deepEqual(comms.tesorero, { poli: 1, ceo: 1, felipe: 1, contesto: 2, aFelipe: 1, debateRespondio: 0, debateRecibio: 1 });
  assert.equal(comms.ventas.debateRespondio, 2);
});

// --- Corrida con base y Anthropic simulados ---

function fakeStore({ poliQuestions = [], quality = true } = {}) {
  const writes = [];
  let mesa = { enabled: true, dailyBudget: 5 };
  return {
    writes,
    async select(path) {
      if (path.startsWith('crm_system_status') && path.includes('mesa-chica')) return [{ detail: mesa }];
      if (path.startsWith('agent_items') && path.includes('pregunta-poli')) return poliQuestions;
      if (!quality) return [];
      if (path.startsWith('contabilium_ventas_por_codigo')) return path.includes('offset=0') ? [{ codigo: '770IR', nombre: 'Poliol', unidades_3m: 4 }] : [];
      if (path.startsWith('catalog_variants')) return path.includes('offset=0') ? [{ sku: '770-IR', catalog_products: { family: 'Poliuretano' } }] : [];
      if (path.startsWith('crm_system_status') && path.includes('contabilium-stock')) return [{ detail: { companies: { POLIPLAST: { items: { 'A-1': { t: -2 } } } } } }];
      return [];
    },
    async count() { return 0; },
    async upsert(table, rows) { writes.push({ op: 'upsert', table, rows }); if (table === 'crm_system_status') mesa = rows[0].detail; },
    async update(table, filter, values) { writes.push({ op: 'update', table, filter, values }); },
    async insert(table, rows) { writes.push({ op: 'insert', table, rows }); return { conflict: false }; },
  };
}
const okHttp = async () => ({ ok: true, status: 200, json: async () => [] });

test('corrida del CEO: los controles de calidad pasan a propuestas en estudio ANTES del modelo, una por control y semana', async () => {
  const boards = [];
  const store = fakeStore();
  const call = async ({ model, system, messages }) => {
    boards.push(messages[0].content);
    return system.includes('especialista de la')
      ? { ok: true, model, text: '{"ideas":[]}', usage: {} }
      : { ok: true, model, text: '{"resumen":"ok","propuestas":[]}', usage: {} };
  };
  const result = await runArea('lider', ENV, okHttp, { store, call, now: NOW });
  assert.ok(boards.some((text) => /«Sin rubro»: 1 \(1 con pista/.test(text)), 'el modelo recibe lo encontrado');
  const inserted = store.writes.filter((row) => row.op === 'insert').flatMap((row) => row.rows);
  assert.deepEqual(inserted.map((row) => row.clave).sort(), ['mesa:calidad:rubro:2026-12-07', 'mesa:calidad:stock:2026-12-07']);
  assert.ok(inserted.every((row) => row.estado === 'en_estudio' && row.datos.sin_ia));
  assert.equal(result.calidad, 2);
});

test('corrida: contesta primero a Felipe y la respuesta le llega como pendiente; Sistemas escribe pedidos de mejora; Producción pregunta carrozados', async () => {
  const felipe = { id: 'f1', clave: 'felipe-tesoreria:sistemas:2026-12-05', titulo: 'Felipe pregunta: ¿cómo acomodarías y perfeccionarías el módulo Tesorería?', datos: { origen: 'felipe' }, creado: '2026-12-05' };
  const store = fakeStore({ poliQuestions: [{ id: 'p1', clave: 'poli:sistemas:x', titulo: 'De Poli', creado: '2026-12-01' }, felipe], quality: false });
  let synthMessage = '';
  const call = async ({ model, system, messages }) => {
    if (system.includes('especialista de la')) return { ok: true, model, text: '{"ideas":[{"titulo":"Mapear el circuito de cobros","porque":"dato","impacto":"alto"}]}', usage: {} };
    synthMessage = messages[0].content;
    return { ok: true, model, text: JSON.stringify({ resumen: 'ok', propuestas: [{ titulo: 'Unificar la carga de recibos', detalle: 'Proceso: cobros', quien: 'Claude' }], respuestas_poli: [{ id: 'f1', respuesta: 'Separaría cajas y bancos y sumaría el arqueo diario.' }] }), usage: {} };
  };
  const result = await runArea('sistemas', ENV, okHttp, { store, call, now: NOW });
  assert.ok(synthMessage.indexOf('[f1] [FELIPE]') < synthMessage.indexOf('[p1]'), 'Felipe primero');
  assert.match(synthMessage, /PEDIDO DE MEJORA/);
  const upserts = store.writes.filter((row) => row.op === 'upsert' && row.table.startsWith('agent_items')).flatMap((row) => row.rows);
  const answer = upserts.find((row) => row.grupo === 'respuesta-felipe');
  assert.equal(answer.estado, 'pendiente');
  assert.equal(answer.detalle, 'Separaría cajas y bancos y sumaría el arqueo diario.');
  assert.ok(upserts.some((row) => row.tipo === 'propuesta' && row.titulo === 'Pedido de mejora: Unificar la carga de recibos'));
  assert.equal(result.aFelipe, 1);
  assert.ok(store.writes.some((row) => row.op === 'update' && row.filter === 'id=eq.f1' && row.values.estado === 'respondido'));

  const prodStore = fakeStore({ quality: false });
  await runArea('produccion', ENV, okHttp, { store: prodStore, call: async ({ model }) => ({ ok: true, model, text: '{"ideas":[]}', usage: {} }), now: NOW });
  const question = prodStore.writes.filter((row) => row.op === 'insert').flatMap((row) => row.rows).find((row) => row.clave === 'mesa:produccion:pregunta-carrozados');
  assert.equal(question.tipo, 'pregunta');
  assert.equal(question.estado, 'pendiente');
  assert.match(question.titulo, /CARROZADOS/);
});

test('pantalla: organigrama (CEO arriba, áreas abajo con sus especialistas) y «Cómo se comunican»', async () => {
  const React = (await import('react')).default;
  const { render, cleanup, fireEvent } = await import('@testing-library/react');
  const { loadJsxModule } = await import('./helpers/load-jsx.mjs');
  const { AgentDesk } = await loadJsxModule('src/AgentDesk.jsx');
  const view = render(React.createElement(AgentDesk, { supabase: null }));
  try {
    fireEvent.click(view.container.querySelector('.mesa-more-toggle'));
    fireEvent.click([...view.container.querySelectorAll('[role="tab"]')].find((button) => button.textContent === 'Los agentes'));
    const org = view.container.querySelector('.mesa-org');
    assert.ok(org);
    assert.match(org.querySelector('.mesa-org-ceo').textContent, /CEO · Gerente general/);
    const names = [...org.querySelectorAll('.mesa-org-area strong')].map((node) => node.textContent);
    for (const name of ['Producción', 'Sistemas y procesos', 'Coach del equipo', 'Administración y finanzas']) assert.ok(names.includes(name), name);
    assert.ok(!names.includes('RRHH'), 'RRHH no se ve sin saber quién es');
    assert.ok(view.container.textContent.includes('Cómo se comunican'));
    assert.ok(view.container.textContent.includes('Con Felipe:'));
  } finally { cleanup(); }
});
