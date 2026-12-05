// Genio CM de Marketing (07/12): especialista, tablero de contenido, plan por cuenta y Notion de solo lectura (fetch simulado).
import test from 'node:test';
import assert from 'node:assert/strict';
import { MESA_AREAS, AREA_ROLE, parseArea, parseSpecialist, LONG_SPECIALISTS } from '../src/mesa-chica.mjs';
import { AREA_SECTIONS } from '../src/mesa-chica-board.mjs';
import { BRAND_ACCOUNTS, METRICS_QUESTION_KEY, NOTION_FACT, bestSellers, contentPieces, contentSection, piecesText, seasonFor } from '../src/mesa-contenido.mjs';
import { NOTION_MISSING, notionConfigured, notionDbId, notionSummary, pageSummary, readNotionContent } from '../lib/notion-content.mjs';
import { runArea } from '../lib/mesa-chica.mjs';

const DB = '0123456789abcdef0123456789abcdef';
const NOTION_ENV = { NOTION_TOKEN: 'secret_x', NOTION_CONTENT_DB: `https://www.notion.so/Contenido-${DB}?v=1` };

test('Marketing tiene al Genio CM (en lugar de «Contenido») y siguen 10 especialistas', () => {
  const ids = MESA_AREAS.marketing.map((row) => row.id);
  assert.equal(ids.length, 10);
  assert.ok(ids.includes('genio-cm'));
  assert.ok(!ids.includes('contenido'));
  const cm = MESA_AREAS.marketing.find((row) => row.id === 'genio-cm');
  for (const word of [/2 segundos/, /problema → demo → resultado/, /UGC/, /carrozados/, /5 formatos/, /guardados, compartidos y retención/, /nunca publica/, /nunca inventar/]) assert.match(cm.method, word);
  assert.ok(LONG_SPECIALISTS.has('genio-cm'));
  assert.match(AREA_ROLE.marketing, /"tema":"contenido"/);
  assert.ok(AREA_SECTIONS.marketing.includes('contenido') && AREA_SECTIONS.marketing.includes('ml-preguntas') && AREA_SECTIONS.marketing.includes('tendencias'));
});

test('las 6 cuentas de las marcas y la temporada', () => {
  assert.deepEqual(BRAND_ACCOUNTS.map((row) => row.usuario), ['grupopoliplast', 'resinplast1', 'imperpur', 'purmac_', 'rapyp.red', 'foamfactory_']);
  assert.equal(seasonFor('2026-12-07').name, 'verano');
  assert.equal(seasonFor('2026-07-01').name, 'invierno');
});

test('tablero de contenido: lo que más se vende, lo nuevo, sin métricas de redes y Notion', () => {
  const ventas = [{ codigo: 'A', nombre: 'Resina epoxi 1 kg', unidades_1m: 40 }, { codigo: 'B', nombre: 'Espuma PU-46', unidades_1m: 90 }, { codigo: 'C', nombre: 'Nada', unidades_1m: 0 }];
  assert.deepEqual(bestSellers(ventas).map((row) => row.codigo), ['B', 'A']);
  const text = contentSection({ today: '2026-12-07', ventas, nuevos: [{ name: 'Kit nuevo', family: 'Resinplast' }], notion: notionSummary({ configured: false }) });
  assert.match(text, /Espuma PU-46 \(B\) 90 u\./);
  assert.match(text, /Kit nuevo \(Resinplast\)/);
  assert.match(text, /NO hay métricas de redes/);
  assert.match(text, /Falta conectar Notion/);
  assert.match(text, /@resinplast1/);
});

test('el plan de la semana: piezas limpias (3 a 5) que van al detalle', () => {
  const piezas = contentPieces([
    { cuenta: '@resinplast1', formato: 'Reel', gancho: '¿Tu pileta pierde agua?', guion: 'fisura → parche con fibra → pileta llena', cta: 'Escribinos' },
    { cuenta: '@imperpur', formato: 'TikTok', gancho: 'x', guion: '', cta: '' }, // gancho muy corto: afuera
    ...Array.from({ length: 6 }, (_, i) => ({ formato: 'Short', gancho: `Gancho número ${i}`, guion: 'g', cta: 'c' })),
  ]);
  assert.equal(piezas.length, 5);
  assert.match(piecesText(piezas), /^1\) Reel · @resinplast1 — Gancho: ¿Tu pileta pierde agua\?/);
  const area = parseArea(JSON.stringify({ resumen: 'r', propuestas: [{ titulo: 'Plan de contenido: @resinplast1, semana del 07/12', detalle: 'por qué', tema: 'contenido', piezas: piezas.slice(0, 3) }, { titulo: 'Clips para los 10 más vendidos', detalle: 'd' }] }));
  assert.equal(area.propuestas[0].tema, 'contenido');
  assert.equal(area.propuestas[0].piezas.length, 3);
  assert.equal(area.propuestas[1].piezas, undefined);
  // El Genio CM tiene más lugar en «porque».
  const long = 'x'.repeat(900);
  assert.equal(parseSpecialist(JSON.stringify({ ideas: [{ titulo: 'Plan semanal', porque: long }] }), { long: true }).ideas[0].porque.length, 900);
  assert.ok(parseSpecialist(JSON.stringify({ ideas: [{ titulo: 'Plan semanal', porque: long }] })).ideas[0].porque.length <= 401);
});

test('Notion: sin token ni base no llama a nada y dice que falta conectar', async () => {
  let called = 0;
  const result = await readNotionContent({}, async () => { called += 1; return {}; });
  assert.equal(called, 0);
  assert.equal(result.configured, false);
  assert.equal(result.error, NOTION_MISSING);
  assert.equal(notionConfigured({ NOTION_TOKEN: 'x' }), false);
  assert.equal(notionDbId('01234567-89ab-cdef-0123-456789abcdef'), DB);
  assert.equal(notionDbId('nada'), '');
});

test('Notion: lee la base con la API oficial (solo POST de consulta) y resume', async () => {
  const requests = [];
  const http = async (url, options) => {
    requests.push({ url, options });
    return { ok: true, status: 200, json: async () => ({ results: [
      { created_time: '2026-12-01T10:00:00Z', properties: {
        Nombre: { type: 'title', title: [{ plain_text: 'Reel pileta con fibra' }] },
        Estado: { type: 'status', status: { name: 'Publicado' } },
        Fecha: { type: 'date', date: { start: '2026-12-02' } },
        Canal: { type: 'multi_select', multi_select: [{ name: 'Instagram' }, { name: 'TikTok' }] },
        Notas: { type: 'rich_text', rich_text: [{ plain_text: 'Funcionó   el gancho de la fisura' }] },
      } },
      { properties: { Nombre: { type: 'title', title: [] } } },
    ] }) };
  };
  const result = await readNotionContent(NOTION_ENV, http);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, `https://api.notion.com/v1/databases/${DB}/query`);
  assert.equal(requests[0].options.method, 'POST');
  assert.equal(requests[0].options.headers['Notion-Version'], '2022-06-28');
  assert.equal(requests[0].options.headers.Authorization, 'Bearer secret_x');
  assert.equal(JSON.parse(requests[0].options.body).page_size, 30);
  assert.equal(result.ok, true);
  assert.deepEqual(result.pages, [{ title: 'Reel pileta con fibra', status: 'Publicado', date: '2026-12-02', channel: 'Instagram, TikTok', excerpt: 'Funcionó el gancho de la fisura' }]);
  const text = notionSummary(result);
  assert.match(text, /últimas 1 piezas/);
  assert.match(text, /Reel pileta con fibra · Instagram, TikTok · Publicado/);
});

test('Notion: un error no tira la corrida y nunca muestra el token', async () => {
  const result = await readNotionContent(NOTION_ENV, async () => ({ ok: false, status: 404, json: async () => ({ code: 'object_not_found' }) }));
  assert.equal(result.ok, false);
  assert.match(result.error, /404 object_not_found/);
  assert.ok(!result.error.includes('secret_x'));
  const thrown = await readNotionContent(NOTION_ENV, async () => { throw new Error('red caída'); });
  assert.match(thrown.error, /red caída/);
  assert.match(notionSummary(thrown), /Se trabaja sin lo ya creado/);
  assert.deepEqual(pageSummary({}), { title: '', status: '', date: '', channel: '', excerpt: '' });
});

// --- Corrida de Marketing (Anthropic y base simulados) ---

function fakeStore() {
  const writes = [];
  let mesa = { enabled: true, dailyBudget: 5 };
  return {
    writes,
    async select(path) {
      if (path.startsWith('crm_system_status') && path.includes('mesa-chica')) return [{ detail: mesa }];
      if (path.startsWith('contabilium_ventas_por_codigo')) return [{ codigo: 'PU46', nombre: 'Espuma PU-46', unidades_1m: 120, unidades_3m: 300 }];
      return [];
    },
    async count() { return 0; },
    async upsert(table, rows) { writes.push({ op: 'upsert', table, rows }); if (table === 'crm_system_status') mesa = rows[0].detail; },
    async update(table, filter, values) { writes.push({ op: 'update', table, filter, values }); },
    async insert(table, rows) { writes.push({ op: 'insert', table, rows }); return { conflict: false }; },
  };
}

test('corrida de Marketing: el CM ve el tablero, deja el plan con piezas, pregunta por métricas y anota que falta Notion', async () => {
  const ENV = { SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'k', ANTHROPIC_API_KEY: 'sk-test' };
  const hosts = [];
  const http = async (url) => { hosts.push(String(url)); return { ok: true, status: 200, json: async () => [] }; };
  let cmBoard = '';
  const call = async ({ model, system, messages }) => {
    if (system.includes('especialista de la «mesa chica»')) {
      if (/Genio CM/.test(messages[0].content)) cmBoard = messages[0].content;
      return { ok: true, model, text: '{"ideas":[],"aprendi":[]}', usage: {} };
    }
    return { ok: true, model, text: JSON.stringify({ resumen: 'r', propuestas: [{ titulo: 'Plan de contenido: @grupopoliplast, semana del 07/12', detalle: 'La PU-46 es lo que más se vende (120 u.).', quien: 'Felipe', tema: 'contenido', piezas: [
      { cuenta: '@grupopoliplast', formato: 'Reel', gancho: 'Esto aísla un techo en 10 minutos', guion: 'techo caliente → proyección → medición', cta: 'Pedí la ficha' },
      { cuenta: '@grupopoliplast', formato: 'Estado de WhatsApp', gancho: 'Detrás de escena del dosificado', guion: 'kit armado', cta: 'Escribinos' },
      { cuenta: '@grupopoliplast', formato: 'Carrusel', gancho: '3 errores al aplicar espuma', guion: 'error → por qué → cómo', cta: 'Guardalo' },
    ] }] }), usage: {} };
  };
  const store = fakeStore();
  const result = await runArea('marketing', ENV, http, { store, call, now: Date.parse('2026-12-07T15:00:00Z') });
  assert.equal(result.ok, true);
  assert.match(cmBoard, /Contenido y redes \(Genio CM\)/);
  assert.match(cmBoard, /Espuma PU-46 \(PU46\) 120 u\./);
  assert.match(cmBoard, /Falta conectar Notion/);
  assert.ok(!hosts.some((url) => url.includes('notion.com')), 'sin variables no llama a Notion');
  const items = store.writes.filter((row) => row.table.startsWith('agent_items')).flatMap((row) => row.rows);
  const plan = items.find((row) => row.tipo === 'propuesta' && /Plan de contenido/.test(row.titulo));
  assert.ok(plan);
  assert.match(plan.detalle, /1\) Reel · @grupopoliplast — Gancho: Esto aísla un techo/);
  assert.equal(plan.datos.contenido.piezas.length, 3);
  assert.equal(plan.datos.tema, 'contenido');
  assert.ok(items.some((row) => row.clave === METRICS_QUESTION_KEY && row.tipo === 'pregunta' && row.para_quien === 'Felipe'));
  const memory = store.writes.filter((row) => row.table.startsWith('agent_memory')).flatMap((row) => row.rows);
  assert.ok(memory.some((row) => row.hecho === NOTION_FACT.hecho && row.agente === 'marketing'));
  for (const write of store.writes) assert.match(write.table, /^(agent_items|agent_memory|agent_minutes|crm_system_status)/);
});
