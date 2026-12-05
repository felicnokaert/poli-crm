// 07/12 «Métricas primero»: árbol de métricas, valores de hoy, público objetivo y la doctrina en los prompts.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AREA_KPI_GROUPS, KPI_GROUPS, METRICS_RULE, CEO_METRICS_RULE, POLI_METRICS_RULE, asksMetrics, hasMetric, kpiValues, lineOf,
  metricLine, metricsContext, metricsSection, parseMetric, publicosObjetivo, publicoText,
} from '../src/metricas.mjs';
import { AREA_PROMPT, MESA_AREA_IDS, MINUTES_PROMPT, SPECIALIST_PROMPT, minutesMessages, parseArea } from '../src/mesa-chica.mjs';
import { SYSTEM_PROMPT } from '../lib/assistant-ai.mjs';
import { ARENA_AGENT_PROMPT } from '../lib/poli.mjs';

const today = '2026-12-07';

test('la doctrina de métricas está en los prompts de la mesa, del CEO y de Poli', () => {
  assert.ok(SPECIALIST_PROMPT.includes(METRICS_RULE));
  assert.ok(AREA_PROMPT.includes(METRICS_RULE));
  assert.ok(AREA_PROMPT.includes('"metrica"'));
  assert.ok(MINUTES_PROMPT.includes(CEO_METRICS_RULE));
  assert.ok(SYSTEM_PROMPT.includes(POLI_METRICS_RULE));
  assert.match(ARENA_AGENT_PROMPT, /métrica/);
});

test('cada área de la mesa tiene su árbol de métricas con definiciones completas', () => {
  for (const area of MESA_AREA_IDS) assert.ok(AREA_KPI_GROUPS[area]?.length, `${area} sin métricas`);
  for (const [group, def] of Object.entries(KPI_GROUPS)) {
    assert.ok(def.kpis.length >= 2, group);
    for (const kpi of def.kpis) for (const field of ['nombre', 'que', 'calculo', 'donde', 'siBaja']) assert.ok(String(kpi[field] || '').length >= 1, `${group}.${kpi.id}.${field}`);
  }
});

test('sin métrica completa la propuesta lo dice; con métrica, la línea la muestra', () => {
  assert.equal(parseMetric(null), null);
  const ok = parseMetric({ nombre: 'Clientes activos', actual: '1036 (Contabilium, 6 meses)', objetivo: '1100', medicion: 'cada lunes', publico: 'Resinplast' });
  assert.ok(hasMetric(ok));
  assert.match(metricLine(ok), /Métrica: Clientes activos → hoy 1036/);
  assert.ok(!hasMetric(parseMetric({ nombre: 'Alcance', actual: 'sin dato', objetivo: 'x' })));
  assert.match(metricLine(null), /SIN MÉTRICA/);
  const area = parseArea(JSON.stringify({ resumen: 'r', propuestas: [{ titulo: 'Llamar dormidos de Resinplast', detalle: 'd', metrica: { nombre: 'Clientes activos', actual: '1036', objetivo: '1100' } }] }));
  assert.equal(area.propuestas[0].metrica.nombre, 'Clientes activos');
  const text = minutesMessages({ day: today, proposals: [{ id: 'p1', agente: 'ventas', prioridad: 'alta', titulo: 'X', detalle: 'y', estado: 'en_estudio', creado: today, datos: { sin_metrica: true } }] })[0].content;
  assert.match(text, /SIN MÉTRICA/);
});

test('ventas: facturación, ticket, clientes activos, frecuencia y perdidos', () => {
  const comps = [
    { company: 'POLIPLAST', id: 1, tipo: 'FCA', fecha: '2026-12-01', cliente_id: 'a', neto: 1000, moneda: 'USD' },
    { company: 'POLIPLAST', id: 2, tipo: 'COT', fecha: '2026-11-20', cliente_id: 'b', neto: 500, moneda: 'USD' },
    { company: 'POLIPLAST', id: 3, tipo: 'FCA', fecha: '2026-10-20', cliente_id: 'a', neto: 750, moneda: 'USD' },
  ];
  const clientes = [
    { compras_6m: 2, compras_12m: 4, compras_total: 9, ultima_compra: '2026-12-01' },
    { compras_6m: 0, compras_12m: 2, compras_total: 3, ultima_compra: '2026-03-01' },
    { compras_6m: 0, compras_12m: 0, compras_total: 5, ultima_compra: '2024-01-01' },
  ];
  const { ventas } = kpiValues(['ventas'], { comps, clientes, quotes: [] }, today);
  assert.equal(ventas.facturacion.valor, 1500);
  assert.match(ventas.facturacion.texto, /\+100 %/);
  assert.equal(ventas.ticket_medio.valor, 750);
  assert.equal(ventas.clientes_activos.valor, 1);
  assert.equal(ventas.frecuencia.valor, 3);
  assert.equal(ventas.perdidos.valor, 1);
  assert.equal(ventas.presupuesto_venta.valor, null);
  assert.match(ventas.presupuesto_venta.texto, /sin dato/);
});

test('canales y marketing: conversión, TACoS, CTR, preguntas a tiempo; redes sin conectar dicen qué falta', () => {
  const data = {
    mlMetrics: [{ seller_id: '1', nickname: 'POLIPLAST SRL', data: { visits: 1000, sales: { orders: 20, units: 30, cancelled: 1, amount: 1000000 }, reputation: { level: '5_green' }, questionsPending: 2 } }],
    mlAds: [{ spend: 100000, clicks: 50, prints: 10000 }],
    mlHealth: [{ quality_level: 'Profesional', px_color: 'green' }, { quality_level: 'Estándar', px_color: 'red' }, { quality_level: null }],
    mlQuestions: [{ asked_at: '2026-12-01T10:00:00Z', answered_at: '2026-12-01T12:00:00Z' }, { asked_at: '2026-12-01T10:00:00Z', answered_at: '2026-12-02T10:00:00Z' }],
    shopify: [{ cancelado: false }, { cancelado: true }],
    waInbound: 7,
  };
  const { canales, marketing } = kpiValues(['canales', 'marketing'], data, today);
  assert.equal(canales.conversion_ml.valor, 2);
  assert.equal(canales.tacos.valor, 10);
  assert.equal(canales.cancelaciones_ml.valor, 5);
  assert.equal(canales.calidad_ml.valor, 50);
  assert.equal(canales.experiencia_ml.valor, 1);
  assert.equal(canales.respuesta_preguntas.valor, 50);
  assert.equal(canales.pedidos_shopify.valor, 1);
  assert.match(canales.reputacion.texto, /POLIPLAST SRL: green/);
  assert.equal(marketing.ctr_ads_ml.valor, 0.5);
  assert.equal(marketing.costo_consulta.valor, 50000);
  assert.equal(marketing.alcance.valor, null);
  assert.match(marketing.alcance.texto, /falta conectar las redes/);
  assert.match(marketing.consultas_canal.texto, /WhatsApp 7/);
});

test('compras, producción, coach y sistemas con datos chicos; sin datos, «sin dato» y nunca 0 inventado', () => {
  const data = {
    stock: { companies: { POLIPLAST: { items: { A1: { t: 0, d: {} }, B2: { t: 30, d: {} } } } } },
    ventasCodigo: [{ codigo: 'A1', unidades_3m: 9 }, { codigo: 'B2', unidades_3m: 90 }],
    orders: [{ status: 'enviada', eta: '2026-12-01' }, { status: 'enviada', eta: '2026-12-20' }, { status: 'recibida' }],
    entregas: [{ estado: 'despachado', created_at: '2026-12-01', fecha_despacho: '2026-12-03' }, { estado: 'bloqueado', created_at: '2026-12-05' }, { estado: 'cargado', created_at: '2026-12-06', estado_desde: '2026-12-06' }],
    notes: [{ outcome: 'Con interés', noted_at: '2026-12-05' }, { outcome: '', noted_at: '2026-12-04' }],
    desk: [{ estado: 'pendiente', creado: '2026-11-20' }],
    integraciones: [{ ok: true, last_run_at: '2026-12-07T12:00:00Z' }, { ok: false, last_run_at: '2026-12-01T12:00:00Z' }],
  };
  const out = kpiValues(['compras', 'produccion', 'coach', 'sistemas'], data, today);
  assert.equal(out.compras.quiebres.valor, 1);
  assert.equal(out.compras.dias_stock.valor, 30);
  assert.equal(out.compras.rotacion.valor, 12);
  assert.equal(out.compras.ordenes_atrasadas.valor, 50);
  assert.equal(out.produccion.despacho.valor, 2);
  assert.equal(out.produccion.trabados.valor, 50);
  assert.equal(out.produccion.on_time.valor, null);
  assert.equal(out.coach.anotaciones.valor, 1);
  assert.equal(out.coach.pendientes_viejos.valor, 1);
  assert.equal(out.sistemas.crons_ok.valor, 50);
  assert.equal(out.sistemas.crons_viejos.valor, 1);
  const empty = kpiValues(['finanzas', 'rrhh'], {}, today);
  assert.equal(empty.finanzas.dias_cobro.valor, null);
  assert.match(empty.rrhh.dotacion.texto, /sin dato/);
});

test('el tablero del área muestra su árbol', () => {
  const text = metricsSection('ventas', kpiValues(['ventas'], {}, today));
  assert.match(text, /Árbol de métricas/);
  assert.match(text, /Ticket medio: sin dato/);
  assert.equal(metricsSection('no-existe', {}), '');
});

test('público objetivo: líneas por renglón, zonas, ticket, frecuencia y temas de ML', () => {
  assert.equal(lineOf('RE-608-1 RESINA EPOXI'), 'resinplast');
  assert.equal(lineOf('PS-EMPU46M-1 ESPUMA EASYSPRAY'), 'penosil');
  assert.equal(lineOf('ISOPMTAM ISO PM TAMBOR'), 'poliuretano');
  assert.equal(lineOf('PISTOLA FUSION AP GRACO'), 'purmac');
  assert.equal(lineOf('CA-TER-3 CARROZADO TERMICO NIVEL 3'), 'imperpur');
  assert.equal(lineOf('ROBOT LIMPIAVIDRIOS', 'COMARG'), 'hogar');
  const result = publicosObjetivo({
    today,
    items: [
      { company: 'POLIOCHO', comprobante_id: 1, codigo: 'SP-618-1', nombre: '618 SP', neto_usd: 2000, signo: 1, canal: 'directo' },
      { company: 'POLIOCHO', comprobante_id: 2, codigo: 'ISOPMTAM', nombre: 'ISO PM TAMBOR', neto_usd: 12000, signo: 1, canal: 'directo' },
      { company: 'POLIPLAST', comprobante_id: 3, codigo: 'RE-608-1', nombre: 'RESINA EPOXI', neto_usd: 100, signo: 1, canal: 'directo' },
      { company: 'POLIPLAST', comprobante_id: 3, codigo: 'IMPINTERNO', nombre: 'IMPUESTO INTERNO', neto_usd: 50, signo: 1, canal: 'directo' },
    ],
    comps: [{ company: 'POLIOCHO', id: 1, cliente_id: 'x' }, { company: 'POLIOCHO', id: 2, cliente_id: 'x' }, { company: 'POLIPLAST', id: 3, cliente_id: 'y' }],
    clientes: [{ company: 'POLIOCHO', cliente_id: 'x', provincia: 'Córdoba' }, { company: 'POLIPLAST', cliente_id: 'y', provincia: 'Buenos Aires' }],
    mlItems: [{ id: 'MLA1', title: 'Resina Epoxi Cristal 1 kg', sold_quantity: 40 }],
    questions: [{ item_id: 'MLA1', question: '¿cuánto rinde por metro?' }],
  });
  const poli = result.lines.find((line) => line.id === 'poliuretano');
  assert.equal(poli.clientes, 1);
  assert.equal(poli.usd12m, 14000);
  assert.equal(poli.frecuencia, 2);
  assert.equal(poli.zonas[0].name, 'Córdoba');
  assert.match(poli.tamanos[0].name, /grande/);
  const rapyp = result.lines.find((line) => line.id === 'rapyp');
  assert.equal(rapyp.clientes, 1);
  const resin = result.lines.find((line) => line.id === 'resinplast');
  assert.equal(resin.usd12m, 100, 'el impuesto interno no suma');
  assert.equal(resin.ml.publicaciones, 1);
  assert.equal(resin.ml.preguntas90, 1);
  assert.ok(resin.rubros.includes('astillero'));
  assert.match(publicoText(resin), /Rubros a buscar/);
});

test('Poli: detecta preguntas de métricas y arma el contexto sin RRHH', () => {
  assert.ok(asksMetrics('¿Cómo venimos este mes?'));
  assert.ok(asksMetrics('cuál es el ticket medio'));
  assert.ok(asksMetrics('¿quién nos compra resinas? público objetivo'));
  assert.ok(!asksMetrics('cuánto rinde el 770 IR'));
  const values = kpiValues(['ventas', 'rrhh'], { comps: [] }, today);
  const text = metricsContext({ metricas: { at: '2026-12-07T10:00:00Z', values }, publicos: { lines: [{ id: 'resinplast', name: 'Resinplast', clientes: 0 }] }, question: 'público objetivo de resinplast' });
  assert.match(text, /MÉTRICAS DEL NEGOCIO/);
  assert.doesNotMatch(text, /RRHH:/);
  assert.match(text, /PÚBLICO OBJETIVO/);
  assert.equal(metricsContext({}), '');
});
