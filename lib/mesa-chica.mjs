// Mesa chica en el servidor (5/12). Cada área (CEO · Gerente general, Ventas, Cobranzas, Compras, Administración y
// finanzas, Marketing, RRHH y Coach) corre sola varias veces por día hábil (pg_cron → ?cron=mesa-chica-<área>) y la
// reunión de la noche la dirige el CEO (?cron=mesa-chica-reunion): elige el top 5 de mañana con un responsable y le deja
// a cada área una pregunta difícil que el área contesta en su próxima corrida. Cada corrida, en menos de 60 s (Vercel Hobby):
//  1) arma el TABLERO del área con datos reales, sin IA (src/mesa-chica-board.mjs);
//  2) aprende de lo que la gente aprobó, descartó o respondió (memoria con fuente, agent_memory);
//  3) consulta a sus 10 especialistas en paralelo con un modelo barato;
//  4) el agente del área sintetiza con un modelo más fuerte: hasta 3 propuestas + 1 pregunta para Felipe;
//  5) contesta lo que Poli no supo (agent_items tipo 'pregunta-poli').
// REGLAS DURAS: solo escribe en agent_items, agent_memory, agent_minutes y su estado (crm_system_status 'mesa-chica').
// Nunca manda mails ni WhatsApp, nunca escribe en Contabilium, Mercado Libre, Shopify ni en datos de negocio. Frena con
// la pausa global, el interruptor de la mesa, el tope diario en dólares y si el agente está apagado en la Mesa.
import { sameKeys } from './rest-rows.mjs';
import { controlesFromStore } from './contabilium-controles.mjs';
import { controlesSection } from '../src/control-comprobantes.mjs';
import { db } from './mercadolibre.mjs';
import { serviceHeaders } from './corporate-auth.mjs';
import { readPause } from './automation-pause.mjs';
import { callModel, withDeadline } from './poli.mjs';
import { arToday } from '../src/ar-date.mjs';
import { canSeeAgent, RRHH_OWNER } from '../src/agent-desk.mjs';
import { estimateUsd } from '../src/poli.mjs';
import {
  AREA_PROMPT, ARCHIVED_ESTUDIO, sobranEnEstudio, CEO_PICKS, DEBATE_PROMPT, EN_ESTUDIO, STUDY_DAYS, URGENT_PER_DAY, fallbackPicks, EST_REUNION_USD, EST_RUN_USD, MESA_ALIASES, MESA_AREAS, MESA_AREA_IDS, MESA_KEY, areaAgentIds, mesaAreaFor, MESA_MODELS, MINUTES_PROMPT, SAME_BOARD_HOURS,
  SKIP_TEXT, SPECIALIST_PROMPT, addSpend, areaMessages, areaName, boardHash, canRunMesa, debateMessages, factsFromResolutions,
  isRepeated, memoryKey, memoryText, minutesMessages, parseArea, parseDebate, parseMinutes, parseSpecialist, proposalKey, readMesaDetail,
  relevantMemory, specialistMessages, felipeAnswerItem, LONG_SPECIALISTS, isFelipeQuestion, sortPoliQuestions, IDEAS_MODOS,
  ARCHIVED_BY, addFelipeAsks, answeredMatch, answeredText, felipeAsksLeft, staleMesaItems,
} from '../src/mesa-chica.mjs';
import {
  AREA_SECTIONS, addDays, alertsSection, closeSection, countSection, debtSection, deskSection, dormantSection, entregasSection, mostradorSection,
  notesSection, ordersSection, recibosSection, rrhhSection, salesSection, shopifySection,
  carrozadosSection, dosificadoSection, integrationsSection, kitsSection,
} from '../src/mesa-chica-board.mjs';
import { qualityFindings, qualityProposals, qualitySection, negativeStockCheck, weekOf } from '../src/mesa-data-quality.mjs';
import { CONTEO_ANON, CONTEO_URL } from '../src/conteo-public.mjs';
import { fichaText } from '../src/poli.mjs';
import { systemGuideForArea } from '../src/screen-help.mjs';
import { BENCHMARK_TEMA, benchmarkKey, benchmarkPrompt, benchmarkTitle, benchmarkToday } from '../src/mesa-benchmark.mjs';
import { guidesForMesa } from '../src/expert-curriculum.mjs';
import { expertiseForArea, expertiseForSpecialist } from '../src/area-expertise.mjs';
import { loadInversiones } from './tesoreria-inversiones.mjs';
import { COMPROMISOS_PREGUNTA, INVERSIONES_TEMA, hablaDeInversiones, hayQuePreguntar, inversionesSection } from '../src/tesoreria-inversiones.mjs';
import { METRICS_QUESTION, METRICS_QUESTION_KEY, NOTION_FACT, contentSection, piecesText } from '../src/mesa-contenido.mjs';
import { notionSummary, readNotionContent } from './notion-content.mjs';
import { PUBLIC_AREAS, hasMetric, metricLine, metricsSection, publicosSection } from '../src/metricas.mjs';
import { areaKpis, readMetricas, refreshMetricas, refreshMetricasIfStale } from './metricas.mjs';
import { SALUD_KEY, riskSectionText } from '../src/client-health.mjs';
import { buildRawMessage, refreshAccessToken, sendMessage, gmailEnabled } from './gmail.mjs';
import { senderFor } from './company-mailbox.mjs';
import { recipientsFor } from './mail-alerts.mjs';
import { workingDays } from './working-day.mjs';
import { MESA_MAIL_KEY, mesaMail } from '../src/mesa-mail.mjs';
import { listUsers, OWNER_EMAILS } from './workspace-cleanup-admin.mjs';
import { automationsSection, mesaIdeasSection, pickAutomations, questionsSection, tasteSection, trendsSection } from '../src/mesa-ideas.mjs';

export const MISSING = 'Falta aplicar la migración de la mesa chica (supabase/migrations/20261205_mesa_chica.sql).';
const BUDGET_MS = 52000;
const SPECIALIST_MS = 18000;
const MIN_SYNTH_MS = 9000;
// 11/12: la reunión escribía el acta hasta el segundo 51 y lo que seguía (mail, filtro, limpieza) pasaba el minuto de
// Vercel: quedaba «cortada» y el mail del acta no salía. Se guardan 14 s para lo de después del acta.
const REUNION_TAIL_MS = 14000;

export const mesaModel = (environment = {}, kind) => environment[`MESA_MODEL_${kind.toUpperCase()}`] || MESA_MODELS[kind];

// --- Estado (crm_system_status key 'mesa-chica') ---

export async function readMesa(store) {
  const rows = await store.select(`crm_system_status?select=detail&key=eq.${MESA_KEY}`).catch(() => []);
  return readMesaDetail(rows?.[0]?.detail);
}
async function saveMesa(store, state) {
  await store.upsert('crm_system_status', [{ key: MESA_KEY, ok: true, last_run_at: new Date().toISOString(), detail: { ...state, log: (state.log || []).slice(-60) } }]);
}

// --- Lecturas (cada una tolerante: si falla, el tablero dice que no se pudo leer) ---

async function pages(store, path, max = 10) {
  const out = [];
  for (let page = 0; page < max; page += 1) {
    const rows = await store.select(`${path}&limit=1000&offset=${page * 1000}`);
    out.push(...rows);
    if (rows.length < 1000) break;
  }
  return out;
}
async function selectSchema(environment, http, schema, path) {
  const response = await http(`${environment.SUPABASE_URL}/rest/v1/${path}`, { headers: serviceHeaders(environment, { 'Accept-Profile': schema }) });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

// App de conteo (otra base, clave pública anon): dosificado. Si no responde, la sección dice que no se pudo leer.
async function selectConteo(environment, http, path) {
  const base = environment.CONTEO_SUPABASE_URL || CONTEO_URL;
  const key = environment.CONTEO_SUPABASE_ANON || CONTEO_ANON;
  const response = await http(`${base}/rest/v1/${path}`, { headers: { apikey: key, Authorization: `Bearer ${key}` } });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

/**
 * Calidad de datos (07/12): lecturas baratas en paralelo, cada una tolerante (si falla, ese control queda null).
 * Solo consultas que ya usa la app: ventas por código (vista), catálogo, rubros de Contabilium (product_costs), comprobantes
 * de 90 días, ML activas, legajos y la foto de stock de Contabilium.
 */
export async function loadQuality(store, { today, stockDetail } = {}) {
  const soft = (promise) => promise.catch(() => null);
  const since = addDays(today, -90);
  const [sold, variants, costs, config, comps, assignments, mlItems, legajos, itemsWithoutUsd, stock] = await Promise.all([
    soft(pages(store, 'contabilium_ventas_por_codigo?select=codigo,nombre,unidades_3m&unidades_3m=gt.0&order=codigo', 3)),
    soft(pages(store, 'catalog_variants?select=sku,catalog_products(family)&active=eq.true&order=id', 4)),
    soft(pages(store, 'product_costs?select=sku,rubro:detail->>rubro&order=sku', 5)),
    soft(store.select('stock_sku_config?select=sku,familia,tipo&limit=5000')),
    soft(pages(store, `contabilium_comprobantes?select=company,id,numero,cliente_id,cliente,tipo,fecha,neto,total,moneda,tc,vendedor&fecha=gte.${since}&order=fecha.desc,id.asc`, 8)),
    soft(store.select('cliente_vendedores?select=cliente_key&limit=5000')),
    soft(pages(store, 'ml_items?select=sku,title,sold_quantity,variation_skus&status=eq.active&order=id', 3)),
    soft(store.select('rrhh_legajos?select=estado,baja_fecha,cuil,ingreso_real,sector,razon_social,fecha_nacimiento&limit=1000')),
    soft(store.count(`contabilium_items?neto_usd=is.null&fecha=gte.${since}`)),
    stockDetail ? Promise.resolve(stockDetail) : soft(store.select('crm_system_status?select=detail&key=eq.contabilium-stock').then((rows) => rows?.[0]?.detail || null)),
  ]);
  const catalog = (variants || []).map((row) => ({ sku: row.sku, family: row.catalog_products?.family || '' }));
  const keys = new Set((assignments || []).map((row) => row.cliente_key));
  // El CUIT solo hace falta si hay repartos por CUIT (cliente_vendedores con clave 'cuit:…').
  let cuits = new Map();
  if ([...keys].some((key) => String(key).startsWith('cuit:'))) {
    const rows = await soft(pages(store, 'clientes_compras?select=company,cliente_id,cuit&cuit=not.is.null&order=company,cliente_id', 6));
    cuits = new Map((rows || []).map((row) => [`${row.company}|${row.cliente_id}`, row.cuit]));
  }
  return qualityFindings({
    sold, catalog, costs: costs || [], config: config || [],
    comps, assigned: keys, cuitOf: (company, id) => cuits.get(`${company}|${id}`) || '', itemsWithoutUsd: itemsWithoutUsd || 0,
    mlItems, legajos, stockDetail: stock,
  });
}

/** Arma el tablero del área (texto) con las secciones que le tocan. collect.quality recibe lo encontrado en calidad. */
export async function buildBoard(area, { store, environment = process.env, http = fetch, today, collect = {} }) {
  const cache = new Map();
  const once = (key, load) => { if (!cache.has(key)) cache.set(key, load().catch(() => null)); return cache.get(key); };
  const comps = () => once('comps', () => pages(store, `contabilium_comprobantes?select=company,id,tipo,numero,fecha,cliente,total,neto,moneda,tc,vendedor&fecha=gte.${addDays(today, -60)}&order=fecha.desc,id.asc`, 8));
  const names = () => once('names', async () => (await store.select('crm_system_status?select=detail&key=eq.contabilium-vendedores'))?.[0]?.detail?.names || {});
  const debts = () => once('debts', () => pages(store, 'contabilium_comprobantes?select=company,id,numero,cliente_id,cliente,tipo,fecha,total,saldo,moneda,tc,synced_at,asociado,vendedor,origen&saldo=neq.0&order=fecha.asc,id.asc', 6));
  const alerts = () => once('alerts', () => store.select('crm_alerts?select=type,severity,title,first_seen,resolved_at&resolved_at=is.null&limit=400'));
  const entregas = () => once('entregas', () => store.select('entregas_pedidos?select=estado,estado_desde,created_at,bloqueo_motivo,incidencia_motivo&estado=in.(cargado,impreso,bloqueado,incidencia)&limit=1000'));
  const desk = () => once('desk', () => store.select('agent_items?select=agente,tipo,estado,grupo,titulo,creado&or=(estado.eq.pendiente,tipo.eq.hecho)&order=creado.desc&limit=2000'));
  const unreadable = (title) => `## ${title}\n(no se pudo leer)`;
  const stockDetail = () => once('stock', async () => (await store.select('crm_system_status?select=detail&key=eq.contabilium-stock'))?.[0]?.detail || null);
  const parts = [];
  for (const name of AREA_SECTIONS[area] || []) {
    if (name === 'sales') { const rows = await comps(); parts.push(rows ? salesSection(rows, { today, names: (await names()) || {} }) : unreadable('Ventas')); }
    if (name === 'dormant') { const rows = await once('dormant', () => pages(store, 'clientes_compras?select=company,razon_social,ultima_compra,compras_total,compras_6m&order=company,cliente_id', 12)); parts.push(rows ? dormantSection(rows, { today }) : unreadable('Clientes')); }
    if (name === 'riesgo-ventas' || name === 'riesgo-cobranzas') {
      const snapshot = await once('salud', async () => (await store.select(`crm_system_status?select=detail&key=eq.${SALUD_KEY}`))?.[0]?.detail || null);
      parts.push(riskSectionText(snapshot, name === 'riesgo-cobranzas' ? 'cobranzas' : 'ventas'));
    }
    if (name === 'debt') { const rows = await debts(); parts.push(rows ? debtSection(rows, { today }) : unreadable('Saldos de clientes')); }
    if (name === 'entregas') { const rows = await entregas(); parts.push(rows ? entregasSection(rows, { today }) : unreadable('Entregas')); }
    if (name === 'alerts') { const rows = await alerts(); parts.push(rows ? alertsSection(rows, { today }) : unreadable('Alertas abiertas')); }
    if (name === 'alerts-ml') { const rows = await alerts(); parts.push(rows ? alertsSection(rows, { today, match: /^ml/, title: 'Alertas de Mercado Libre' }) : unreadable('Alertas de Mercado Libre')); }
    if (name === 'alerts-stock') { const rows = await alerts(); parts.push(rows ? alertsSection(rows, { today, match: /stock|reposicion|sobreventa|compra|termina/, title: 'Alertas de stock y reposición' }) : unreadable('Alertas de stock')); }
    if (name === 'alerts-canales') { const rows = await alerts(); parts.push(rows ? alertsSection(rows, { today, match: /^(ml|shopify)/, title: 'Alertas de Mercado Libre y Shopify' }) : unreadable('Alertas de canales')); }
    if (name === 'orders') { const rows = await once('orders', () => store.select('purchase_orders?select=status,eta,paid,supplier,is_test&limit=1000')); parts.push(rows ? ordersSection(rows, { today }) : unreadable('Órdenes de compra')); }
    if (name === 'mostrador') { const rows = await once('mostrador', () => store.select(`mostrador_pedidos?select=estado,created_at&created_at=gte.${addDays(today, -30)}&limit=2000`)); parts.push(rows ? mostradorSection(rows, { today }) : unreadable('Mostrador')); }
    if (name === 'shopify') { const rows = await once('shopify', () => store.select(`shopify_pedidos?select=created_at,cancelado,factura_at,remito_at&created_at=gte.${addDays(today, -30)}&limit=1000`)); parts.push(rows ? shopifySection(rows, { today }) : unreadable('Pedidos de la tienda web')); }
    if (name === 'notes' || name === 'team-notes') { const rows = await once('notes', () => store.select(`team_shared_notes?select=author_name,author_email,outcome,noted_at&noted_at=gte.${addDays(today, -14)}&limit=2000`)); parts.push(rows ? notesSection(rows, { today, byPerson: name === 'notes' }) : unreadable('Lo que anotó el equipo')); }
    if (name === 'recibos') {
      const [pagos, cheques] = await Promise.all([
        once('pagos', () => selectSchema(environment, http, 'recibos', `pagos?select=estado,created_at&created_at=gte.${addDays(today, -90)}&limit=3000`)),
        once('cheques', () => selectSchema(environment, http, 'recibos', 'cheques?select=estado,fecha_pago&estado=eq.en_cartera&limit=2000')),
      ]);
      parts.push(pagos || cheques ? recibosSection(pagos || [], cheques || [], { today }) : unreadable('Cobros'));
    }
    // 05/12: controles del agente contador (src/control-comprobantes.mjs), mismos que Facturación → Controles.
    if (name === 'controles') { const result = await once('controles', () => controlesFromStore(store, { environment, http, now: Date.parse(`${today}T15:00:00Z`) })); parts.push(controlesSection(result)); }
    if (name === 'close') { const rows = await desk(); parts.push(rows ? closeSection(rows) : unreadable('Control de cierre')); }
    if (name === 'desk') { const rows = await desk(); parts.push(rows ? deskSection(rows, { today }) : unreadable('Mesa de agentes')); }
    if (name === 'ml-counts') {
      const [active, noClip] = await Promise.all([
        once('ml-active', () => store.count('ml_items?status=eq.active')),
        once('ml-noclip', () => store.count('ml_items?status=eq.active&clips_count=eq.0')),
      ]);
      parts.push(countSection('Publicaciones de Mercado Libre', [['Activas', active], ['Activas sin clip', noClip]]));
    }
    if (name === 'calidad') {
      const findings = await once('calidad', async () => loadQuality(store, { today, stockDetail: await stockDetail() }));
      collect.quality = findings;
      parts.push(findings ? qualitySection(findings) : unreadable('Calidad de datos'));
    }
    if (name === 'stock-neg') {
      const detail = await stockDetail();
      const found = detail ? negativeStockCheck(detail) : null;
      parts.push(found ? `## Stock negativo en Contabilium\n${found.total ? `${found.total} productos: ${found.ejemplos.map((row) => `${row.sku} ${row.total}`).join('; ')}` : 'Ninguno.'}` : unreadable('Stock negativo en Contabilium'));
    }
    // 07/12: Administración y finanzas: plata sin usar (disponible − compromisos) y la foto del mercado (fondos, tasas, dólar).
    if (name === 'inversiones') {
      const data = await once('inversiones', () => loadInversiones(store, environment, http, { today }));
      collect.inversiones = data;
      parts.push(data ? inversionesSection({ ...data, today }) : unreadable('Plata sin usar y mercado'));
    }
    if (name === 'carrozados') parts.push(carrozadosSection());
    if (name === 'dosificado') {
      const [planillas, lineas] = await Promise.all([
        once('dosif-planillas', () => selectConteo(environment, http, 'dosif_planillas?select=id,fecha,deposito&order=fecha.desc&limit=500')),
        once('dosif-lineas', () => selectConteo(environment, http, 'dosif_lineas?select=planilla_id,sku,cantidad&limit=5000')),
      ]);
      parts.push(planillas && lineas ? dosificadoSection(planillas, lineas, { today }) : unreadable('Dosificado (app de conteo)'));
    }
    if (name === 'kits') {
      const [ventas, config] = await Promise.all([
        once('ventas-codigo', () => pages(store, 'contabilium_ventas_por_codigo?select=codigo,nombre,unidades_1m,unidades_3m&unidades_3m=gt.0&order=codigo', 3)),
        once('sku-config', () => store.select('stock_sku_config?select=sku,dosificado,es_tambor&limit=5000')),
      ]);
      parts.push(ventas ? kitsSection(ventas, config || []) : unreadable('Kits vendidos'));
    }
    if (name === 'integraciones') {
      const rows = await once('integraciones', () => store.select('crm_system_status?select=key,ok,last_run_at,detail&key=like.integration:*&limit=300'));
      parts.push(rows ? integrationsSection(rows, { now: Date.parse(`${today}T15:00:00Z`) }) : unreadable('Actualizaciones automáticas'));
    }
    // 07/12: Imaginación e ideas. La matriz vive en el espacio de Felipe (data.automations): se lee solo esa clave.
    if (name === 'automatizaciones') { const rows = await once('automations', () => ownerAutomations(store, environment, http)); parts.push(automationsSection(pickAutomations(rows || []))); }
    if (name === 'mesa-ideas' || name === 'gusto') {
      const rows = await once('mesa-items', () => store.select(`agent_items?select=agente,tipo,estado,titulo,creado,resuelto_at&tipo=eq.propuesta&creado=gte.${addDays(today, -60)}&order=creado.desc&limit=1500`));
      parts.push(rows ? (name === 'gusto' ? tasteSection(rows, { today }) : mesaIdeasSection(rows, { today })) : unreadable(name === 'gusto' ? 'Lo que Felipe aprobó y descartó' : 'Lo que propone la mesa'));
    }
    // 07/12: Genio CM. Lo que más se vende, lo nuevo del catálogo y, si está conectado, lo ya creado en Notion (solo lee).
    if (name === 'contenido') {
      const [ventas, nuevos, notion] = await Promise.all([
        once('ventas-codigo', () => pages(store, 'contabilium_ventas_por_codigo?select=codigo,nombre,unidades_1m,unidades_3m&unidades_3m=gt.0&order=codigo', 3)),
        once('catalogo-nuevo', () => store.select(`catalog_products?select=name,family,created_at&status=eq.vigente&created_at=gte.${addDays(today, -45)}&order=created_at.desc&limit=20`)),
        once('notion', () => readNotionContent(environment, http)),
      ]);
      collect.notion = notion;
      parts.push(contentSection({ today, ventas, nuevos, notion: notion ? notionSummary(notion) : '' }));
    }
    if (name === 'tendencias') { const rows = await once('trends', () => store.select(`ml_trends?select=category_id,taken_on,category_name,keywords&taken_on=gte.${addDays(today, -12)}&order=taken_on.desc&limit=200`)); parts.push(rows ? trendsSection(rows) : unreadable('Tendencias de Mercado Libre')); }
    if (name === 'ml-preguntas') {
      const rows = await once('ml-questions', () => pages(store, `ml_questions?select=item_id,question&asked_at=gte.${addDays(today, -30)}&order=id`, 3));
      const ids = [...new Set((rows || []).map((row) => row.item_id).filter(Boolean))].slice(0, 300);
      const items = ids.length ? await once('ml-titles', () => store.select(`ml_items?select=id,title&id=in.(${ids.map(encodeURIComponent).join(',')})`)) : [];
      parts.push(rows ? questionsSection(rows, { titles: Object.fromEntries((items || []).map((row) => [row.id, row.title])) }) : unreadable('Preguntas de Mercado Libre'));
    }
    if (name === 'rrhh') {
      const [legajos, vacaciones] = await Promise.all([
        once('legajos', () => store.select('rrhh_legajos?select=id,sector,estado,baja_fecha&limit=1000')),
        once('vacaciones', () => store.select(`rrhh_vacaciones?select=legajo_id,desde,hasta,estado&hasta=gte.${addDays(today, -1)}&limit=2000`)),
      ]);
      parts.push(legajos ? rrhhSection(legajos, vacaciones || [], { today }) : unreadable('RRHH'));
    }
  }
  // 07/12 (Felipe: «métricas primero»): el árbol de métricas del área con el valor de hoy (reusa lo ya leído) y, para
  // Ventas, Marketing, Ideas y el CEO, el público objetivo por línea (foto diaria, una sola lectura).
  const kpis = await areaKpis(area, { store, today, environment, http, once }).catch(() => null);
  const kpiText = kpis ? metricsSection(area, kpis) : '';
  if (kpiText) parts.push(kpiText);
  if (PUBLIC_AREAS.has(area)) {
    const { publicos } = await once('publicos', () => readMetricas(store)) || {};
    parts.push(publicosSection(publicos));
  }
  return `HOY: ${today}\n\n${parts.join('\n\n')}`;
}

// --- Memoria ---

// 5/12: las guías que escribieron los «profesores» del entrenamiento de expertos para esta área (assistant_knowledge,
// sin revisar por una persona). Sin guías, nada cambia.
// 05/12: la guía del sistema (qué hace cada pantalla) va SOLO cuando le preguntaron algo al área o es Sistemas y procesos
// (propone mejoras de la app), y solo con los módulos de su área: así no gasta tokens en cada vuelta.
export const systemGuideFor = (area, questions = []) => (area === 'sistemas' || questions.length ? systemGuideForArea(area) : '');

export async function readGuides(store, area, limit = 4) {
  const products = guidesForMesa(area);
  if (!products.length) return '';
  const list = encodeURIComponent(`(${products.map((name) => `"${name}"`).join(',')})`);
  const rows = await store.select(`assistant_knowledge?select=question,answer,product&product=in.${list}&order=updated_at.desc&limit=${limit}`).catch(() => []);
  return (rows || []).map((row) => `- ${String(row.question).slice(0, 160)}: ${String(row.answer).replace(/\s+/g, ' ').slice(0, 260)}`).join('\n');
}

const agentFilter = (area) => { const ids = areaAgentIds(area); return ids.length > 1 ? `in.(${ids.join(',')})` : `eq.${area}`; };

// La memoria del área incluye la de los agentes que quedaron adentro (administracion → tesorero), con el id del área.
async function readMemory(store, area) {
  const rows = await store.select(`agent_memory?select=id,agente,hecho,fuente,confianza,creado,vence,obsoleto&agente=${agentFilter(area)}&obsoleto=eq.false&order=creado.desc&limit=80`);
  return (rows || []).map((row) => ({ ...row, agente: area }));
}
async function saveFacts(store, facts, { origen, now }) {
  const rows = facts.map((fact) => ({ ...fact, agente: mesaAreaFor(fact.agente) })).filter((fact) => fact.agente && fact.hecho && fact.fuente).map((fact) => ({
    agente: fact.agente, clave: memoryKey(fact.agente, fact.hecho), hecho: fact.hecho, fuente: fact.fuente, confianza: fact.confianza || 'media',
    origen, creado: new Date(now).toISOString(), vence: addDays(arToday(now), fact.confianza === 'alta' ? 365 : 120),
  }));
  if (rows.length) await store.upsert('agent_memory?on_conflict=clave', rows);
  return rows.length;
}

/** Lo que la gente resolvió en la mesa (aprobado, descartado, respondido) pasa a la memoria del agente, una sola vez. */
async function learnFromPeople(store, area, now) {
  const since = new Date(now - 4 * 86400000).toISOString();
  const items = await store.select(`agent_items?select=id,agente,tipo,estado,titulo,respuesta,resuelto_por,resuelto_at,datos&agente=${agentFilter(area)}&estado=in.(aprobado,descartado,respondido)&resuelto_at=gte.${since}&tipo=in.(propuesta,pregunta)&limit=40`).catch(() => []);
  const fresh = items.filter((item) => !item.datos?.mesa_aprendido);
  const saved = await saveFacts(store, factsFromResolutions(fresh), { origen: 'personas', now });
  await enParalelo(fresh, 8, (item) => store.update('agent_items', `id=eq.${item.id}`, { datos: { ...(item.datos || {}), mesa_aprendido: true } }).catch(() => null));
  return saved;
}

// 5/12 (filtro diario): si la base todavía no conoce el estado 'en_estudio' (falta aplicar 20261205_mesa_ceo_coach.sql),
// el CHECK de agent_items lo rechaza: se guarda como antes ('pendiente') para no perder nada.
const isCheckError = (error) => /23514|check constraint|violates check/i.test(String(error?.message || error));
// 6/12 (QA): PostgREST rechaza con 400 un lote cuyas filas no tienen las mismas columnas («All object keys must
// match»): propuestas con `detalle` y una pregunta sin él hacían perder toda la vuelta. Se completan con null.
export { sameKeys };
export async function saveItems(store, rawRows) {
  if (!rawRows.length) return { fallback: false };
  const rows = sameKeys(rawRows);
  try {
    await store.upsert('agent_items?on_conflict=clave', rows);
    return { fallback: false };
  } catch (error) {
    if (!isCheckError(error) || !rows.some((row) => row.estado === EN_ESTUDIO)) throw error;
    await store.upsert('agent_items?on_conflict=clave', rows.map((row) => (row.estado === EN_ESTUDIO ? { ...row, estado: 'pendiente' } : row)));
    return { fallback: true };
  }
}

// Inserta sin pisar (clave única): lo que ya existe (aprobado, descartado o en estudio) queda como está.
// 6/12: `decide(row)` puede cambiar la fila justo antes de insertar (el tope de preguntas para Felipe; null = no se
// guarda) y `onSaved(row)` avisa lo que de verdad se guardó.
async function insertOnce(store, rows, { decide = (row) => row, onSaved = () => {} } = {}) {
  let saved = 0;
  for (const original of rows) {
    const row = decide(original);
    if (!row) continue;
    try {
      const result = await store.insert('agent_items', [row]);
      if (!result?.conflict) { saved += 1; onSaved(row); }
    } catch (error) {
      if (!isCheckError(error) || row.estado !== EN_ESTUDIO) continue;
      const retry = await store.insert('agent_items', [{ ...row, estado: 'pendiente' }]).catch(() => ({ conflict: true }));
      if (!retry?.conflict) { saved += 1; onSaved({ ...row, estado: 'pendiente' }); }
    }
  }
  return saved;
}

// 6/12: lo que Felipe ya contestó (todas las áreas) y las preguntas que ya están abiertas, para no volver a preguntar.
async function readAnswered(store) {
  return store.select('agent_items?select=agente,titulo,respuesta,resuelto_at&tipo=eq.pregunta&estado=eq.respondido&respuesta=not.is.null&order=resuelto_at.desc&limit=300').catch(() => []);
}
async function readOpenAsks(store) {
  return store.select(`agent_items?select=titulo&tipo=eq.pregunta&estado=in.(pendiente,${EN_ESTUDIO})&limit=200`).catch(() => []);
}

// --- Una corrida de área ---

export async function runArea(input, environment = process.env, http = fetch, { store = db(environment, http), call = (args) => callModel({ ...args, http }), now = Date.now(), clock = Date.now, force = false } = {}) {
  const area = mesaAreaFor(input);
  if (!area) return { ok: false, error: 'Área desconocida.' };
  const started = clock();
  const today = arToday(now);
  const state = await readMesa(store);
  const paused = (await readPause(environment, http)).paused;
  const blocked = canRunMesa(state, { today, paused, hasKey: Boolean(environment.ANTHROPIC_API_KEY) });
  if (blocked) return { ok: true, skipped: blocked, text: SKIP_TEXT[blocked] };
  // La ficha del área suma la de los agentes que quedaron adentro (lo que Felipe escribió de Administración sigue valiendo).
  let profile;
  let fichas = [];
  try {
    const rows = await store.select(`agent_profiles?select=agente,activo,ficha&agente=${agentFilter(area)}`);
    profile = (rows || []).find((row) => row.agente === area) || null; // prendido/apagado: solo el del área
    fichas = (rows || []).map((row) => fichaText(row.ficha || {}, 1200)).filter(Boolean);
  } catch { profile = null; }
  if (profile && profile.activo === false) return { ok: true, skipped: 'area-apagada', text: SKIP_TEXT['area-apagada'] };
  let memoryRows;
  try { memoryRows = await readMemory(store, area); } catch { return { ok: false, error: MISSING }; }

  // 07/12: la foto diaria de métricas y público objetivo (Academia, Poli y los tableros) la refresca la primera vuelta
  // del día de Sistemas y procesos (solo lee la base; si tarda, sigue la corrida sin ella).
  if (area === 'sistemas') await withDeadline(refreshMetricasIfStale(store, { today, environment, http, now }).catch(() => null), 15000, null);
  const collect = {};
  const [board, learned, existing, poliAsked, answeredRows, openAskRows] = await Promise.all([
    buildBoard(area, { store, environment, http, today, collect }),
    learnFromPeople(store, area, now),
    store.select(`agent_items?select=titulo,clave,estado&agente=${agentFilter(area)}&tipo=eq.propuesta&creado=gte.${new Date(now - 30 * 86400000).toISOString()}&order=creado.desc&limit=300`).catch(() => []),
    store.select(`agent_items?select=id,titulo,clave,datos,creado&agente=${agentFilter(area)}&tipo=eq.pregunta-poli&estado=eq.pendiente&order=creado.asc&limit=20`).catch(() => []),
    readAnswered(store),
    readOpenAsks(store),
  ]);
  const answered = answeredRows || [];
  const openAsks = (openAskRows || []).map((row) => row.titulo);
  // 6/12: tope de preguntas para Felipe por día entre todas las áreas. Lo que pasa el tope queda en estudio; lo que ya
  // contestó no se vuelve a preguntar.
  let asksLeft = felipeAsksLeft(state, today);
  let asksUsed = 0;
  const gateQuestion = (row) => {
    if (row.tipo !== 'pregunta') return row;
    if (answeredMatch(row.titulo, answered)) return null;
    if (row.estado !== 'pendiente') return row;
    return asksLeft - asksUsed > 0 ? row : { ...row, estado: EN_ESTUDIO };
  };
  const countQuestion = (row) => { if (row.tipo === 'pregunta' && row.estado === 'pendiente') asksUsed += 1; };
  // 07/12: las preguntas de Felipe van primero (después las del CEO y las de Poli).
  const poliQuestions = sortPoliQuestions(poliAsked || [], 4);
  const nowIsoEarly = new Date(now).toISOString();
  // Sin IA, antes del modelo: lo que encontraron los controles de calidad de datos pasa a propuestas (una por control y
  // semana, en estudio para el filtro del CEO). insert = si ya existe esa semana no se pisa.
  const qualityItems = collect.quality ? qualityProposals(collect.quality).map((row) => ({
    agente: area, tipo: 'propuesta', clave: `mesa:calidad:${row.check}:${weekOf(today)}`, titulo: row.titulo.slice(0, 300), detalle: `${row.detalle}\nQuién: ${row.quien}`,
    prioridad: row.prioridad, grupo: 'calidad-datos', para_quien: row.quien, estado: EN_ESTUDIO, datos: { mesa: true, dia: today, calidad: row.check, sin_ia: true }, creado: nowIsoEarly,
  })) : [];
  // Producción: la primera pregunta es el proceso de carrozados (Felipe lo explica después). Una sola vez.
  if (area === 'produccion') qualityItems.push({ agente: 'produccion', tipo: 'pregunta', clave: 'mesa:produccion:pregunta-carrozados', titulo: '¿Cómo es hoy el proceso de CARROZADOS (Imperpur, planchas de poliuretano para cajas): quién lo hace, qué pasos tiene, cuánto tarda y dónde se traba?', para_quien: 'Felipe', prioridad: 'alta', grupo: 'mesa-chica', estado: 'pendiente', datos: { mesa: true, dia: today, primera: true }, creado: nowIsoEarly });
  // 07/12: antes de recomendar qué hacer con la plata, SIEMPRE se pregunta qué está comprometido (una vez por semana,
  // mientras sobre plata y nadie haya cargado los compromisos en Tesorería). Va directo a Felipe (no espera al CEO).
  if (area === 'tesorero' && collect.inversiones && hayQuePreguntar({ ...collect.inversiones, today })) {
    qualityItems.push({ agente: 'tesorero', tipo: 'pregunta', clave: `mesa:tesorero:compromisos:${weekOf(today)}`, titulo: COMPROMISOS_PREGUNTA.slice(0, 300), para_quien: 'Felipe', prioridad: 'alta', grupo: 'mesa-chica', estado: 'pendiente', datos: { mesa: true, dia: today, tema: INVERSIONES_TEMA, sin_ia: true }, creado: nowIsoEarly });
  }
  // 07/12: Genio CM. No hay métricas de redes conectadas: se le pregunta a Felipe UNA vez qué acceso o exportación pasar.
  // Sin Notion, queda en la memoria del área (una sola vez) y se trabaja sin lo ya creado.
  if (area === 'marketing') {
    qualityItems.push({ agente: 'marketing', tipo: 'pregunta', clave: METRICS_QUESTION_KEY, titulo: METRICS_QUESTION.slice(0, 300), detalle: METRICS_QUESTION, para_quien: 'Felipe', prioridad: 'media', grupo: 'mesa-chica', estado: 'pendiente', datos: { mesa: true, dia: today, tema: 'contenido', sin_ia: true }, creado: nowIsoEarly });
    if (collect.notion && !collect.notion.configured && !memoryRows.some((row) => row.hecho === NOTION_FACT.hecho)) {
      await saveFacts(store, [{ ...NOTION_FACT, agente: 'marketing' }], { origen: 'mesa', now }).catch(() => 0);
    }
  }
  // Si la pregunta ya existía (conflicto), el lugar del tope no se gasta.
  const qualitySaved = await insertOnce(store, qualityItems, { decide: gateQuestion, onSaved: countQuestion });
  asksLeft -= asksUsed;
  const hash = boardHash(board);
  const last = state.areas?.[area] || {};
  if (!force && area !== 'ideas' && !learned && !poliQuestions.length && last.hash === hash && last.at && now - Date.parse(last.at) < SAME_BOARD_HOURS * 3600000) {
    return { ok: true, skipped: 'sin-cambios', text: SKIP_TEXT['sin-cambios'] };
  }
  const memory = memoryText(relevantMemory(learned ? await readMemory(store, area).catch(() => memoryRows) : memoryRows, { agente: area, today, limit: 15 }));
  const already = existing.map((row) => row.titulo);
  const guides = await readGuides(store, area);
  // 11/12 (Felipe: «el conocimiento de un doctorado en cada área»): el manual del experto (src/area-expertise.mjs).
  const expertise = expertiseForArea(area);
  const specialistExpertise = expertiseForSpecialist(area);

  // 10 especialistas en paralelo (modelo barato). El que no llega a tiempo queda afuera.
  const specialistModel = mesaModel(environment, 'especialista');
  const specialists = await Promise.all(MESA_AREAS[area].map((specialist) => withDeadline(
    call({ environment, model: specialistModel, system: SPECIALIST_PROMPT, messages: specialistMessages({ area, specialist, board, memory, already, guides, expertise: specialistExpertise }), maxTokens: 1200, effort: 'low', timeoutMs: SPECIALIST_MS }),
    SPECIALIST_MS + 500, { ok: false, error: 'No llegó a tiempo.' },
  ).then((result) => ({ id: specialist.id, name: specialist.name, focus: specialist.focus, ok: Boolean(result.ok), error: result.ok ? '' : result.error, usd: estimateUsd(result.model || specialistModel, result.usage || {}), ...(result.ok ? parseSpecialist(result.text, { long: LONG_SPECIALISTS.has(specialist.id) }) : { ideas: [], aprendi: [] }) }))));
  let usd = specialists.reduce((sum, row) => sum + row.usd, 0);

  // 11/12: una vez por semana, en su día, el área se compara con los líderes de su sector (una sola propuesta).
  const benchKey = benchmarkToday(area, today) ? benchmarkKey(area, today) : '';
  const benchDone = benchKey ? await store.select(`agent_items?select=id&clave=eq.${encodeURIComponent(benchKey)}&limit=1`).then((rows) => rows?.length > 0).catch(() => true) : true;
  const benchmark = benchDone ? '' : benchmarkPrompt(area);

  // El agente del área sintetiza (modelo más fuerte) con el tiempo que queda.
  const left = BUDGET_MS - (clock() - started);
  let synthesis = null; let synthError = '';
  if (left >= MIN_SYNTH_MS && specialists.some((row) => row.ok)) {
    const areaModel = mesaModel(environment, 'area');
    const result = await withDeadline(
      call({ environment, model: areaModel, system: AREA_PROMPT, messages: areaMessages({ area, board, memory, already, ideas: specialists, poliQuestions, ficha: fichas.join('\n').slice(0, 2000), guides, system: systemGuideFor(area, poliQuestions), answered: answeredText(answered, { area }), benchmark, expertise }), maxTokens: 3000, effort: 'low', timeoutMs: left - 1500 }),
      left - 1000, { ok: false, error: 'No llegó a tiempo.' },
    );
    usd += estimateUsd(result.model || areaModel, result.usage || {});
    synthesis = result.ok ? parseArea(result.text) : null;
    if (!synthesis) synthError = result.ok ? 'La síntesis no vino en el formato esperado.' : result.error;
  } else if (!specialists.some((row) => row.ok)) synthError = 'Ningún especialista contestó.';
  else synthError = 'No quedó tiempo para la síntesis.';
  // Sin síntesis: las ideas de impacto alto de los especialistas, sin repetir (el trabajo no se pierde).
  if (!synthesis) {
    const ideas = specialists.flatMap((row) => row.ideas.map((idea) => ({ ...idea, from: row.name }))).sort((a, b) => ['alto', 'medio', 'bajo'].indexOf(a.impacto) - ['alto', 'medio', 'bajo'].indexOf(b.impacto));
    const picked = [];
    for (const idea of ideas) if (picked.length < 3 && !isRepeated(idea.titulo, picked.map((row) => row.titulo))) picked.push({ titulo: idea.titulo, detalle: `${idea.porque} (lo propuso ${idea.from}; sin síntesis del área)`, quien: idea.quien, impacto: idea.impacto, prioridad: idea.impacto === 'alto' ? 'alta' : 'media' });
    synthesis = { resumen: '', propuestas: picked, pregunta: '', respuestasPoli: [], memoria: [] };
  }

  // Guardar: propuestas nuevas (sin repetir), la pregunta, las respuestas a Poli, la memoria y lo que hizo.
  const nowIso = new Date(now).toISOString();
  const known = [...already];
  const fresh = [];
  // Filtro diario: todo queda en estudio salvo lo urgente (tope de 2 por día entre todas las áreas). RRHH no pasa por
  // el CEO (es privado): va directo a pendientes como siempre.
  const direct = area === 'rrhh';
  let urgentLeft = URGENT_PER_DAY - (Number(state.urgent?.[today]) || 0);
  let urgentUsed = 0;
  let benchUsed = false;
  for (const raw0 of synthesis.propuestas) {
    // 11/12: la comparación con un líder solo vale el día que le toca y una vez; si no, queda como propuesta común.
    const bench = Boolean(benchmark) && !benchUsed && raw0.tema === BENCHMARK_TEMA && raw0.lider;
    if (bench) benchUsed = true;
    const raw = bench ? { ...raw0, titulo: benchmarkTitle(raw0.titulo, raw0.lider) } : raw0;
    // Sistemas y procesos: todo sale como «Pedido de mejora» para reenviarle a Claude.
    // 07/12: Imaginación e ideas: cada propuesta es «Idea: …» con experimento, medida y si conviene automatizar.
    const item = area === 'sistemas' && !/^pedido de mejora/i.test(raw.titulo) ? { ...raw, titulo: `Pedido de mejora: ${raw.titulo}` }
      : area === 'ideas' ? ideaItem(raw) : raw;
    if (isRepeated(item.titulo, known)) continue;
    known.push(item.titulo);
    // 07/12: sin métrica (nombre, valor de hoy y objetivo) no hay propuesta: queda en estudio pidiendo el dato y no
    // puede pasar como urgente ni subir al top 5 del CEO.
    const metricOk = hasMetric(item.metrica);
    const urgent = !direct && metricOk && item.urgente && urgentLeft > 0;
    if (urgent) { urgentLeft -= 1; urgentUsed += 1; }
    const estado = direct || urgent ? 'pendiente' : EN_ESTUDIO;
    // 07/12: lo que Administración y finanzas propone sobre la plata queda marcado para el bloque de Tesorería.
    const tema = area === 'tesorero' && (item.tema === INVERSIONES_TEMA || hablaDeInversiones(`${item.titulo} ${item.detalle}`)) ? INVERSIONES_TEMA : '';
    // 07/12: el plan de contenido del Genio CM lleva sus piezas en el detalle (lo que ve la gente) y en datos.contenido.
    const pieces = item.piezas?.length ? `\n${piecesText(item.piezas)}` : '';
    fresh.push({ agente: area, tipo: 'propuesta', clave: bench ? benchKey : proposalKey(area, item.titulo), titulo: urgent ? `URGENTE: ${item.titulo}`.slice(0, 300) : item.titulo, detalle: `${item.detalle}${pieces}\n${metricLine(item.metrica)}${item.quien ? `\nQuién: ${item.quien}` : ''}`, prioridad: urgent ? 'alta' : item.prioridad, grupo: 'mesa-chica', para_quien: item.quien || null, estado, datos: { impacto: item.impacto, mesa: true, dia: today, ...(item.metrica ? { metrica: item.metrica } : {}), ...(metricOk ? {} : { sin_metrica: true }), ...(item.idea ? { idea: item.idea } : {}), ...(tema ? { tema } : {}), ...(bench ? { tema: BENCHMARK_TEMA, lider: raw0.lider } : {}), ...(area === 'marketing' && item.piezas?.length ? { tema: item.tema, contenido: { piezas: item.piezas } } : {}), ...(urgent ? { urgente: true, promovido_dia: today, promovido_por: `urgente · ${areaName(area)}` } : {}) }, creado: nowIso });
  }
  const preguntaTema = area === 'tesorero' && synthesis.pregunta && (synthesis.preguntaTema === INVERSIONES_TEMA || hablaDeInversiones(synthesis.pregunta)) ? INVERSIONES_TEMA : '';
  // 6/12: no se vuelve a preguntar lo ya contestado ni lo que ya está abierto (aunque esté escrito distinto). RRHH va
  // directo a Felipe pero respeta el tope del día (si no entra, queda en estudio).
  if (synthesis.pregunta && (answeredMatch(synthesis.pregunta, answered) || isRepeated(synthesis.pregunta, openAsks))) synthesis.pregunta = '';
  const askDirect = Boolean(synthesis.pregunta) && direct && asksLeft > 0;
  if (askDirect) asksUsed += 1;
  if (synthesis.pregunta) fresh.push({ agente: area, tipo: 'pregunta', clave: proposalKey(area, `pregunta ${synthesis.pregunta}`), titulo: synthesis.pregunta, para_quien: 'Felipe', prioridad: 'media', grupo: 'mesa-chica', estado: askDirect ? 'pendiente' : EN_ESTUDIO, datos: { mesa: true, dia: today, ...(preguntaTema ? { tema: preguntaTema } : {}) }, creado: nowIso });
  const saved = await saveItems(store, fresh).catch(() => ({ fallback: false, error: true }));
  const asked = new Set(poliQuestions.map((row) => String(row.id)));
  const byId = new Map(poliQuestions.map((row) => [String(row.id), row]));
  let toFelipe = 0;
  for (const answer of synthesis.respuestasPoli.filter((row) => asked.has(row.id))) {
    await store.update('agent_items', `id=eq.${answer.id}`, { estado: 'respondido', respuesta: answer.respuesta, resuelto_por: `mesa chica · ${areaName(area)} (sin revisar)`, resuelto_at: nowIso }).catch(() => null);
    // 07/12: si la preguntó Felipe, la respuesta le llega a él como PENDIENTE (no queda escondida ni en estudio).
    const question = byId.get(String(answer.id));
    if (question && isFelipeQuestion(question)) {
      await store.upsert('agent_items?on_conflict=clave', [felipeAnswerItem({ area, question, answer: answer.respuesta, today, nowIso })]).then(() => { toFelipe += 1; }).catch(() => null);
    }
  }
  const facts = [...synthesis.memoria, ...specialists.flatMap((row) => row.aprendi).slice(0, 3)].map((fact) => ({ ...fact, agente: area }));
  await saveFacts(store, facts, { origen: 'mesa', now }).catch(() => 0);
  const resumen = synthesis.resumen || `Pensaron ${specialists.filter((row) => row.ok).length} de 10 especialistas.`;
  await store.upsert('agent_items?on_conflict=clave', [{ agente: area, tipo: 'hecho', clave: `mesa:${area}:hecho:${today}`, titulo: `Mesa chica: ${resumen}`.slice(0, 300), detalle: `${fresh.filter((row) => row.tipo === 'propuesta').length} propuestas nuevas${synthesis.pregunta ? ' y 1 pregunta' : ''} (en estudio: las elige el CEO a la noche)${urgentUsed ? `; ${urgentUsed} urgente` : ''}.${synthError ? ` (${synthError})` : ''}`, prioridad: 'baja', grupo: 'mesa-chica', estado: 'resuelto', datos: { mesa: true, usd: Number(usd.toFixed(4)) }, creado: nowIso }]).catch(() => null);

  const next = addFelipeAsks(addSpend(await readMesa(store), usd, today), today, asksUsed);
  if (urgentUsed) next.urgent = Object.fromEntries(Object.entries({ ...(next.urgent || {}), [today]: (Number(next.urgent?.[today]) || 0) + urgentUsed }).sort().slice(-10));
  if (saved.fallback) next.sinEnEstudio = today;
  if (!saved.fallback) await recortarEstudio(store, today, nowIso);
  next.areas = { ...(next.areas || {}), [area]: { at: nowIso, hash, resumen, usd: Number(usd.toFixed(4)), nuevas: fresh.filter((row) => row.tipo === 'propuesta').length, error: synthError, especialistas: specialists.map((row) => ({ id: row.id, name: row.name, ok: row.ok, error: row.error, ideas: row.ideas })) } };
  next.log = [...(next.log || []), { at: nowIso, area, usd: Number(usd.toFixed(4)), nuevas: fresh.filter((row) => row.tipo === 'propuesta').length, error: synthError }];
  await saveMesa(store, next);
  return { ok: true, area, resumen, nuevas: fresh.filter((row) => row.tipo === 'propuesta').length, urgentes: urgentUsed, enEstudio: fresh.filter((row) => row.estado === EN_ESTUDIO && !saved.fallback).length, pregunta: Boolean(synthesis.pregunta), respuestasPoli: synthesis.respuestasPoli.length, aFelipe: toFelipe, calidad: qualitySaved, usd: Number(usd.toFixed(4)), error: synthError, ms: clock() - started };
}

/** 10/12: deja lo en estudio dentro del tope (ver sobranEnEstudio). Devuelve cuántas archivó. */
// 11/12 (consumo de Vercel): las actualizaciones fila por fila iban una detrás de otra (hasta cientos) y la reunión
// pasaba el minuto de Vercel (quedaba «corriendo»). Ahora van de a 8 a la vez.
export async function enParalelo(rows = [], size, job) {
  const queue = [...rows];
  await Promise.all(Array.from({ length: Math.min(size, queue.length) }, async () => {
    while (queue.length) await job(queue.shift());
  }));
}

export async function recortarEstudio(store, today, nowIso) {
  const rows = await store.select(`agent_items?select=id,tipo,estado,clave,prioridad,datos,creado&estado=eq.${EN_ESTUDIO}&tipo=in.(propuesta,pregunta)&order=creado.desc&limit=500`).catch(() => []);
  let n = 0;
  await enParalelo(sobranEnEstudio(rows || [], today), 8, (row) => store.update('agent_items', `id=eq.${row.id}`, { estado: 'resuelto', resuelto_por: ARCHIVED_ESTUDIO, resuelto_at: nowIso, datos: { ...(row.datos || {}), archivada: true } }).then(() => { n += 1; }).catch(() => null));
  return n;
}

/** Imaginación e ideas: título «Idea: …», el detalle con experimento, medida y modo, y los datos para la matriz. */
export function ideaItem(raw = {}) {
  const titulo = /^idea:/i.test(raw.titulo) ? raw.titulo : `Idea: ${raw.titulo}`;
  const extra = [
    raw.experimento && !String(raw.detalle || '').includes(raw.experimento) ? `Experimento (1 semana): ${raw.experimento}` : '',
    raw.medida && !String(raw.detalle || '').includes(raw.medida) ? `Cómo se mide: ${raw.medida}` : '',
    raw.modo ? `Conviene: ${IDEAS_MODOS[raw.modo]}` : '',
  ].filter(Boolean);
  const idea = Object.fromEntries(Object.entries({ experimento: raw.experimento, medida: raw.medida, modo: raw.modo, facilidad: raw.facilidad, costo: raw.costo }).filter(([, value]) => value !== undefined && value !== ''));
  return { ...raw, titulo, detalle: [raw.detalle, ...extra].filter(Boolean).join('\n'), idea };
}

// --- La reunión de la noche ---

export async function runReunion(environment = process.env, http = fetch, { store = db(environment, http), call = (args) => callModel({ ...args, http }), now = Date.now(), clock = Date.now } = {}) {
  const started = clock();
  const today = arToday(now);
  const state = await readMesa(store);
  const paused = (await readPause(environment, http)).paused;
  const blocked = canRunMesa(state, { today, paused, hasKey: Boolean(environment.ANTHROPIC_API_KEY), estimate: EST_REUNION_USD });
  if (blocked) return { ok: true, skipped: blocked, text: SKIP_TEXT[blocked] };
  // 10/12 (Felipe): la reunión pasó a las 8:50; «lo de hoy» = las últimas 24 h (así entra lo de ayer a la tarde).
  const dayStart = new Date(now - 86400000).toISOString();
  // Lo que el CEO filtra: todo lo en estudio de los últimos días y lo de hoy (incluido lo urgente que ya pasó).
  const studyStart = new Date(Date.parse(dayStart) - STUDY_DAYS * 86400000).toISOString();
  let candidates;
  try {
    await store.select('agent_minutes?select=dia&limit=1');
    candidates = await store.select(`agent_items?select=id,agente,tipo,estado,titulo,detalle,prioridad,datos,creado&tipo=in.(propuesta,pregunta)&clave=like.mesa:*&agente=neq.rrhh&or=(estado.eq.${EN_ESTUDIO},creado.gte.${dayStart})&creado=gte.${studyStart}&order=creado.desc&limit=120`);
  } catch { return { ok: false, error: MISSING }; }
  const resolved = await store.select(`agent_items?select=agente,tipo,titulo,estado,respuesta&agente=neq.rrhh&tipo=in.(propuesta,pregunta)&estado=in.(aprobado,descartado,respondido,resuelto)&resuelto_at=gte.${dayStart}&limit=60`).catch(() => []);
  const nowIsoEarly = new Date(now).toISOString();
  // 6/12: lo que espera hace más de 7 días sin respuesta se archiva solo (no se ejecuta nada).
  const waiting = await store.select(`agent_items?select=id,tipo,estado,clave,datos,creado&tipo=in.(propuesta,pregunta)&estado=in.(pendiente,${EN_ESTUDIO})&clave=like.mesa:*&creado=lt.${studyStart}&limit=300`).catch(() => []);
  const stale = staleMesaItems(waiting || [], today);
  let archived = 0;
  await enParalelo(stale, 8, (row) => store.update('agent_items', `id=eq.${row.id}`, { estado: 'resuelto', resuelto_por: ARCHIVED_BY, resuelto_at: nowIsoEarly, datos: { ...(row.datos || {}), archivada: true } }).then(() => { archived += 1; }).catch(() => null));
  const staleIds = new Set(stale.map((row) => row.id));
  candidates = (candidates || []).filter((row) => !staleIds.has(row.id));
  // 6/12: las preguntas en estudio que Felipe ya contestó (aunque estén escritas distinto) se cierran con esa respuesta.
  const answered = (await readAnswered(store)) || [];
  const repeated = candidates.filter((row) => row.tipo === 'pregunta' && row.estado === EN_ESTUDIO).map((row) => ({ row, match: answeredMatch(row.titulo, answered) })).filter((entry) => entry.match);
  await enParalelo(repeated, 8, ({ row, match }) => store.update('agent_items', `id=eq.${row.id}`, { estado: 'respondido', respuesta: match.respuesta, resuelto_por: 'mesa (ya la habías contestado)', resuelto_at: nowIsoEarly }).catch(() => null));
  const repeatedIds = new Set(repeated.map((entry) => entry.row.id));
  candidates = candidates.filter((row) => !repeatedIds.has(row.id));
  const asksLeft = felipeAsksLeft(state, today);
  const proposals = candidates.filter((row) => row.tipo === 'propuesta' && (row.estado === EN_ESTUDIO || String(row.creado) >= dayStart)).slice(0, 60);
  const labeled = proposals.map((row, index) => ({ ...row, id: `p${index + 1}`, dbId: row.id }));
  const questions = candidates.filter((row) => row.tipo === 'pregunta' && row.estado === EN_ESTUDIO).slice(0, 20).map((row, index) => ({ ...row, id: `q${index + 1}`, dbId: row.id }));
  const areas = MESA_AREA_IDS.filter((area) => area !== 'rrhh'); // RRHH no va al acta: lo ve solo Felipe y quien él marque.

  // Ronda corta: cada área responde a lo que propusieron las otras (modelo barato, en paralelo).
  const debateModel = mesaModel(environment, 'especialista');
  let usd = 0;
  const debate = labeled.length < 2 ? [] : await Promise.all(areas.map((area) => {
    const others = labeled.filter((row) => row.agente !== area);
    if (!others.length) return null;
    return withDeadline(call({ environment, model: debateModel, system: DEBATE_PROMPT, messages: debateMessages({ area, others }), maxTokens: 800, effort: 'low', timeoutMs: 15000 }), 15500, { ok: false })
      .then((result) => { usd += estimateUsd(result.model || debateModel, result.usage || {}); return result.ok ? { area, ...parseDebate(result.text) } : null; });
  })).then((rows) => rows.filter(Boolean));

  // 10/12 (Felipe: «el cuadro de Automatizaciones nunca lo usé; que discutan su uso»): el CEO dice cuáles usar o probar.
  const automations = await ownerAutomations(store, environment, http).then((rows) => automationsSection(pickAutomations(rows || []))).catch(() => '');
  const summaries = Object.fromEntries(areas.map((area) => [area, state.areas?.[area]?.resumen]).filter(([, text]) => text));
  const left = BUDGET_MS - REUNION_TAIL_MS - (clock() - started);
  let acta = null; let error = '';
  if (left >= MIN_SYNTH_MS) {
    const model = mesaModel(environment, 'reunion');
    const result = await withDeadline(call({ environment, model, system: MINUTES_PROMPT, messages: minutesMessages({ day: today, proposals: labeled, questions, resolved, debate, summaries, answered: answeredText(answered, { limit: 15 }), asksLeft, automations, expertise: expertiseForArea('lider', { max: 3000 }) }), maxTokens: 4000, effort: 'low', timeoutMs: left - 1500 }), left - 1000, { ok: false, error: 'No llegó a tiempo.' });
    usd += estimateUsd(result.model || model, result.usage || {});
    acta = result.ok ? parseMinutes(result.text) : null;
    if (!acta) error = result.ok ? 'El acta no vino en el formato esperado.' : result.error;
  } else error = 'No quedó tiempo para escribir el acta.';
  // Sin IA para el acta: igual queda un acta simple con lo de hoy (lo importante primero).
  if (!acta) {
    const picks = fallbackPicks(labeled, questions);
    picks.paraFelipe = picks.paraFelipe.slice(0, asksLeft);
    acta = { resumen: `Hoy la mesa tiene ${labeled.length} propuestas en estudio y la gente resolvió ${resolved.length}. (Acta armada sin IA: ${error})`, decisiones: [], conflictos: [], ...picks, preguntas: [], memoria: [] };
  }
  const nowIso = new Date(now).toISOString();
  await store.upsert('agent_minutes?on_conflict=dia', [{ dia: today, acta: { ...acta, debate, propuestas: labeled.map((row) => ({ id: row.id, agente: row.agente, titulo: row.titulo })) }, usd: Number(usd.toFixed(4)), error: error || null, creado: nowIso }]);
  await saveFacts(store, (acta.memoria || []).filter((fact) => fact.agente !== 'rrhh'), { origen: 'reunion', now }).catch(() => 0);
  // 11/12: el mail del acta sale apenas está el acta (antes salía al final y, si se pasaba el minuto, no salía).
  const preguntasFelipe = (acta.paraFelipe || []).slice(0, asksLeft).map((id) => [...labeled, ...questions].find((row) => row.id === id)?.titulo).filter(Boolean);
  const ideas = labeled.filter((row) => row.agente === 'ideas').map((row) => row.titulo);
  const mail = await mandarActaMesa(environment, http, store, { acta, dia: today, preguntas: preguntasFelipe, ideas, now }).catch((err) => ({ ok: false, error: String(err?.message || err) }));
  // El CEO le deja a cada área UNA pregunta difícil: el área la contesta en su próxima corrida (como las de Poli).
  const ceoQuestions = (acta.preguntas || []).map((row) => ({
    agente: row.area, tipo: 'pregunta-poli', clave: `ceo:${row.area}:${today}`, titulo: `El CEO pregunta: ${row.pregunta}`.slice(0, 400),
    para_quien: 'mesa chica', prioridad: 'media', grupo: 'ceo', estado: 'pendiente', datos: { ceo: true, dia: today }, creado: nowIso,
  }));
  if (ceoQuestions.length) await store.upsert('agent_items?on_conflict=clave', sameKeys(ceoQuestions)).catch(() => null);
  // El filtro: pasan a pendientes como mucho 5 propuestas (las del top 5 con id) y 3 preguntas, con responsable.
  const byLabel = new Map([...labeled, ...questions].map((row) => [row.id, row]));
  const promote = [
    ...(acta.top5 || []).filter((row) => row.id).map((row) => ({ item: byLabel.get(row.id), quien: row.quien })),
    ...(acta.paraFelipe || []).slice(0, asksLeft).map((id) => ({ item: byLabel.get(id), quien: 'Felipe' })),
  ].filter((row) => row.item && row.item.estado === EN_ESTUDIO && !(row.item.tipo === 'propuesta' && row.item.datos?.sin_metrica));
  let promoted = 0;
  let asked = 0;
  await Promise.all(promote.slice(0, CEO_PICKS.propuestas + CEO_PICKS.preguntas).map(({ item, quien }) => store.update('agent_items', `id=eq.${item.dbId}`, { estado: 'pendiente', para_quien: quien || item.para_quien || 'a definir', datos: { ...(item.datos || {}), promovido_dia: today, promovido_por: 'CEO · reunión' } }).then(() => { promoted += 1; if (item.tipo === 'pregunta') asked += 1; }).catch(() => null)));
  // 9/12 (Felipe): tope de PENDIENTES_MAX propuestas pendientes; las demás vuelven a «en estudio» (las más nuevas y de
  // prioridad alta se quedan). Así la lista de pendientes no crece más rápido de lo que alguien la revisa.
  const pendientes = await store.select('agent_items?select=id,prioridad,creado,datos&estado=eq.pendiente&tipo=eq.propuesta&order=creado.desc&limit=300').catch(() => []);
  await Promise.all(sobranPendientes(pendientes).map((row) => store.update('agent_items', `id=eq.${row.id}`, { estado: EN_ESTUDIO, datos: { ...(row.datos || {}), vuelto_a_estudio: today, motivo: `tope de ${PENDIENTES_MAX} pendientes` } }).catch(() => null)));
  archived += await recortarEstudio(store, today, nowIso);
  const next = addFelipeAsks(addSpend(await readMesa(store), usd, today), today, asked);
  next.reunion = { at: nowIso, dia: today, usd: Number(usd.toFixed(4)), error };
  next.log = [...(next.log || []), { at: nowIso, area: 'reunion', usd: Number(usd.toFixed(4)), error }];
  await saveMesa(store, next);
  return { ok: true, dia: today, mail, propuestas: labeled.length, debate: debate.length, preguntas: ceoQuestions.length, promovidas: promoted, archivadas: archived, yaContestadas: repeated.length, enEstudio: labeled.filter((row) => row.estado === EN_ESTUDIO).length + questions.length - promoted, usd: Number(usd.toFixed(4)), error, ms: clock() - started };
}

/** 10/12 (Felipe): el acta del CEO por mail desde info@ (a felipe@ por defecto; se cambia en Avisos por mail). Una vez
 *  por día, solo días hábiles (regla de 5/12). prueba: a quien lo pide, sin marcar el día. */
export async function mandarActaMesa(environment, http, store, { acta, dia, preguntas = [], ideas = [], now = Date.now(), para = '', prueba = false, calendar = null } = {}) {
  const dest = prueba ? { activo: true, to: para } : await recipientsFor('mesa-ceo', store);
  if (!dest.activo || !dest.to) return { skipped: 'apagado' };
  if (!prueba) {
    const motivo = await (calendar || workingDays({ store, http })).motivo(dia);
    if (motivo) return { skipped: `día no hábil (${motivo})` };
    const [hecho] = await store.select(`crm_system_status?select=detail&key=eq.${MESA_MAIL_KEY}`).catch(() => []);
    if (hecho?.detail?.dia === dia) return { skipped: 'ya salió' };
  }
  if (!gmailEnabled(environment)) return { ok: false, error: 'Gmail sin configurar en el servidor.' };
  const sender = await senderFor(store, { environment });
  if (!sender.account) return { ok: false, error: sender.aviso || 'info@ no está conectada.' };
  const { subject, body } = mesaMail(acta, { dia, preguntas, ideas });
  const accessToken = await refreshAccessToken({ refreshToken: sender.account.refresh_token, clientId: environment.GOOGLE_CLIENT_ID, clientSecret: environment.GOOGLE_CLIENT_SECRET }, http);
  await sendMessage({ accessToken, raw: buildRawMessage({ from: sender.from, to: dest.to, subject: prueba ? `[Prueba] ${subject}` : subject, body }) }, http);
  if (!prueba) await store.upsert('crm_system_status', [{ key: MESA_MAIL_KEY, ok: true, last_run_at: new Date(now).toISOString(), detail: { dia, para: dest.to } }]).catch(() => null);
  return { ok: true, para: dest.to, subject };
}

export const PENDIENTES_MAX = 10;
const PRIO = { alta: 0, media: 1, baja: 2 };
/** Las propuestas pendientes que sobran del tope (se queda lo de prioridad alta y lo más nuevo). */
export function sobranPendientes(rows = [], max = PENDIENTES_MAX) {
  return [...rows].sort((a, b) => (PRIO[a.prioridad] ?? 3) - (PRIO[b.prioridad] ?? 3) || String(b.creado).localeCompare(String(a.creado))).slice(max);
}

// --- Crons y acción de administradores ---

export const MESA_CRONS = Object.fromEntries([
  ...MESA_AREA_IDS.map((area) => [`mesa-chica-${area}`, async () => ({ status: 200, body: await runArea(area) })]),
  // 5/12: 'administracion' quedó dentro de Administración y finanzas (corre con mesa-chica-tesorero). Mientras la base
  // tenga el reloj viejo (hasta aplicar 20261205_mesa_ceo_coach.sql) contesta sin gastar ni correr dos veces.
  ...Object.entries(MESA_ALIASES).map(([alias, area]) => [`mesa-chica-${alias}`, async () => ({ status: 200, body: { ok: true, skipped: 'fusionada', text: `Ahora corre dentro de mesa-chica-${area}.` } })]),
  ['mesa-chica-reunion', async () => ({ status: 200, body: await runReunion() })],
]);

const canSee = (email, area, readers) => area !== 'rrhh' || canSeeAgent('rrhh', email, readers);

// action 'mesa-chica' (solo administradores): status, set (prender/apagar, tope), run (un área o la reunión), forget (memoria obsoleta).
export async function mesaChicaAdmin(request, environment = process.env, http = fetch, { authenticate, isAdmin } = {}) {
  const caller = await authenticate(request, environment, http);
  if (!caller?.id) return { status: 401, body: { error: 'Sesión no autorizada.' } };
  if (!isAdmin(caller.email)) return { status: 403, body: { error: 'Solo administradores.' } };
  const store = db(environment, http);
  const email = String(caller.email || '').toLowerCase();
  const readers = await store.select('agent_profiles?select=lectores&agente=eq.rrhh').then((rows) => rows?.[0]?.lectores || []).catch(() => []);
  const op = request.body?.op || 'status';
  if (op === 'set') {
    const state = await readMesa(store);
    if (typeof request.body.enabled === 'boolean') state.enabled = request.body.enabled;
    const budget = Number(request.body.dailyBudget);
    if (Number.isFinite(budget)) state.dailyBudget = Math.min(100, Math.max(0, Math.round(budget * 100) / 100));
    state.log = [...(state.log || []), { at: new Date().toISOString(), area: 'config', by: email, enabled: state.enabled, dailyBudget: state.dailyBudget }];
    await saveMesa(store, state);
  } else if (op === 'run') {
    const area = request.body.area === 'reunion' ? 'reunion' : mesaAreaFor(String(request.body.area || ''));
    if (!area) return { status: 400, body: { error: 'Área desconocida.' } };
    if (!canSee(email, area, readers)) return { status: 403, body: { error: 'RRHH solo lo corre Felipe o quien él marque.' } };
    const result = area === 'reunion' ? await runReunion(environment, http, { store }) : await runArea(area, environment, http, { store, force: true });
    return { status: result.ok ? 200 : 400, body: result };
  } else if (op === 'metricas') {
    // 07/12: recalcula ya la foto de métricas y público objetivo (Academia → Métricas del negocio).
    const result = await refreshMetricas(store, { today: arToday(), environment, http }).catch((error) => ({ ok: false, error: String(error?.message || error) }));
    return { status: result.ok ? 200 : 500, body: result };
  } else if (op === 'forget') {
    const id = String(request.body.id || '').replace(/[^0-9a-f-]/gi, '');
    if (!id) return { status: 400, body: { error: 'Falta el hecho.' } };
    const row = (await store.select(`agent_memory?select=agente&id=eq.${id}`).catch(() => []))?.[0];
    if (!row) return { status: 404, body: { error: 'No encontré ese hecho.' } };
    if (!canSee(email, row.agente, readers)) return { status: 403, body: { error: 'RRHH solo lo toca Felipe o quien él marque.' } };
    await store.update('agent_memory', `id=eq.${id}`, { obsoleto: true, obsoleto_por: email, obsoleto_at: new Date().toISOString() });
    return { status: 200, body: { ok: true } };
  } else if (op !== 'status') return { status: 400, body: { error: 'Operación desconocida.' } };
  const state = await readMesa(store);
  const today = arToday();
  const areas = Object.fromEntries(Object.entries(state.areas || {}).filter(([area]) => canSee(email, area, readers)));
  return { status: 200, body: { ok: true, enabled: state.enabled, dailyBudget: state.dailyBudget, today: Number(state.days?.[today] || 0), month: Number(state.months?.[today.slice(0, 7)] || 0), areas, reunion: state.reunion || null, hasKey: Boolean(environment.ANTHROPIC_API_KEY), paused: (await readPause(environment, http)).paused, isOwner: email === RRHH_OWNER, estimate: { run: EST_RUN_USD, reunion: EST_REUNION_USD } } };
}

// 11/12 (Felipe: «Tareas, rutinas y automatizaciones las ve solo el que las hace»): la Mesa lee SOLO la matriz de
// Automatizaciones del dueño (Felipe), nunca la de otra persona. Antes leía la de todos los espacios de trabajo.
async function ownerAutomations(store, environment, http = fetch) {
  const users = await listUsers(environment, http).catch(() => []);
  const ids = users.filter((user) => OWNER_EMAILS.includes(String(user.email || '').toLowerCase())).map((user) => user.id);
  if (!ids.length) return [];
  return store.select(`workspace_states?select=automations:data->automations&workspace_key=in.(${ids.join(',')})`);
}
