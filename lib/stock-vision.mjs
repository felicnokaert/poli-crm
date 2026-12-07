// 6/12 (Felipe, pensado para REPUESTOS Graco/Purmac): «Contar con foto». Se saca una foto de piezas iguales sobre una
// superficie (o-rings, picos, tornillos) y la IA devuelve cuántas cuenta, con un rango («entre 46 y 50, más probable 48»)
// y, aparte, el código o la etiqueta que haya leído (número de pieza Graco, SKU). NUNCA escribe el stock: la persona
// decide si usa el número. Solo quien tiene Stock o Conteo (expedición cuenta en Conteo). Tope diario en US$ como los
// otros lectores, guardado en crm_system_status key 'stock-vision-uso' (sin tabla nueva).
import { scopeFor, scopeHasModule } from './assistant-scope.mjs';
import { readWithAi, num, str } from './purchase-reader.mjs';
import { costoUsd } from './recibos-lector.mjs';
import { db } from './mercadolibre.mjs';
import { arToday } from '../src/ar-date.mjs';

export const VISION_MODEL = 'claude-sonnet-5-5';
export const TOPE_DIARIO_USD = 3;
export const USO_KEY = 'stock-vision-uso';
export const MAX_BYTES = 3 * 1024 * 1024;
export const IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
// 6/12 (Felipe: «si la IA contó mal, que la persona corrija y aprenda»): las correcciones quedan en crm_system_status
// key 'stock-vision-correcciones' (detail.items, las últimas 200) y van como ejemplos en las próximas lecturas, como las
// correcciones de lectura de comprobantes. Primero las del mismo SKU o del mismo objeto.
export const CORRECCIONES_KEY = 'stock-vision-correcciones';
export const MAX_CORRECCIONES = 200;
export const EJEMPLOS_POR_LECTURA = 12;

export const COUNT_PROMPT = [
  'Contás piezas IGUALES en una foto tomada en el depósito de una empresa argentina (repuestos de máquinas de poliuretano Graco y Purmac: o-rings, picos, tornillos, juntas, resortes, válvulas).',
  'Devolvé SOLO un objeto JSON, sin texto alrededor, con esta forma:',
  '{"objeto":"","cantidad":null,"minimo":null,"maximo":null,"encimados":false,"aviso":"","codigos":[{"texto":"","tipo":"pieza|sku|lote|otro"}]}',
  'Reglas:',
  '- «objeto» es qué estás contando, en pocas palabras (ej. «o-ring negro chico»). Contá solo las piezas iguales a la mayoría; las distintas no cuentan (mencionalas en «aviso»).',
  '- Contá una por una. «cantidad» es el número más probable; «minimo» y «maximo» el rango honesto según lo que se ve (si estás seguro, los tres iguales).',
  '- Si las piezas están amontonadas, encimadas o tapadas y no se pueden contar una por una, NO estimes: poné «encimados»: true, «cantidad», «minimo» y «maximo» en null y en «aviso» decí «Están encimados: separalos y volvé a sacar la foto».',
  '- Si la foto está movida, oscura o cortada y no se puede contar, dejá la cantidad en null y explicá por qué en «aviso».',
  '- «codigos»: todo código, número de pieza (ej. Graco 15K538, 248130), SKU o lote que leas en una etiqueta, bolsa o caja, copiado tal cual. Si no hay ninguno, lista vacía. Nunca inventes un código.',
  '- «aviso» es corto, en español rioplatense, para alguien del depósito.',
].join('\n');

const entero = (value) => {
  const parsed = num(value);
  return parsed == null || parsed < 0 ? null : Math.round(parsed);
};

/** Texto de la IA → resultado limpio, o null si no hay JSON entendible. */
export function parseCount(text = '') {
  const match = String(text || '').match(/\{[\s\S]*\}/);
  if (!match) return null;
  let raw;
  try { raw = JSON.parse(match[0]); } catch { return null; }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const encimados = raw.encimados === true || String(raw.encimados).toLowerCase() === 'true';
  let cantidad = encimados ? null : entero(raw.cantidad);
  let minimo = encimados ? null : entero(raw.minimo);
  let maximo = encimados ? null : entero(raw.maximo);
  if (cantidad != null) {
    if (minimo == null || minimo > cantidad) minimo = cantidad;
    if (maximo == null || maximo < cantidad) maximo = cantidad;
  } else if (minimo != null && maximo != null && maximo >= minimo) {
    cantidad = Math.round((minimo + maximo) / 2);
  } else { minimo = null; maximo = null; }
  const codigos = (Array.isArray(raw.codigos) ? raw.codigos : []).slice(0, 10).map((item) => {
    const texto = str(typeof item === 'string' ? item : item?.texto, 60);
    const tipo = ['pieza', 'sku', 'lote', 'otro'].includes(String(item?.tipo || '').toLowerCase()) ? String(item.tipo).toLowerCase() : 'otro';
    return { texto, tipo };
  }).filter((item) => item.texto);
  let aviso = str(raw.aviso, 240);
  if (encimados && !aviso) aviso = 'Están encimados: separalos y volvé a sacar la foto.';
  return { objeto: str(raw.objeto, 80), cantidad, minimo, maximo, encimados, aviso, codigos };
}

/** Pedido a la IA (lo arma readWithAi): imagen + la pista de qué producto es, si se sabe. */
export function countAsk({ sku = '', nombre = '' } = {}) {
  const hint = [sku && `SKU ${str(sku, 60)}`, nombre && `«${str(nombre, 120)}»`].filter(Boolean).join(' ');
  return `Contá las piezas iguales de esta foto${hint ? ` (deberían ser ${hint}, pero contá lo que ves)` : ''} y devolvé el JSON.`;
}

/** Puede usar «Contar con foto»: Stock, Conteo o Dosificado (expedición cuenta en Conteo y no ve Stock). Desde
 * Presupuestos (6/12, para que en Mar del Plata cuenten lo que tienen) alcanza con Presupuestos. */
export function canCountWithPhoto(scope, { desde = '' } = {}) {
  if (scopeHasModule(scope, 'stock') || scopeHasModule(scope, 'conteo') || scopeHasModule(scope, 'dosificado')) return true;
  return desde === 'presupuestos' && scopeHasModule(scope, 'quoter');
}

const entCorr = (value) => { const n = Number(value); return Number.isFinite(n) && n >= 0 && n <= 1000000 ? Math.round(n) : null; };

/** Una corrección limpia, o null si no sirve (sin número correcto o igual a lo que dijo la IA). */
export function cleanCorrection(raw = {}, { by = '', at = '' } = {}) {
  const correcto = entCorr(raw.correcto);
  const ia = raw.ia == null || raw.ia === '' ? null : entCorr(raw.ia);
  if (correcto == null || (ia != null && ia === correcto)) return null;
  return { sku: str(raw.sku, 60).toUpperCase(), nombre: str(raw.nombre, 120), objeto: str(raw.objeto, 80), ia, correcto, nota: str(raw.nota, 160), by: str(by, 80), at: at || new Date().toISOString() };
}

/** Suma una corrección a la lista (la más nueva primero, máx. 200). */
export function addCorrection(items = [], item) {
  return [item, ...(Array.isArray(items) ? items : [])].slice(0, MAX_CORRECCIONES);
}

const plain = (text = '') => String(text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** Ejemplos para la lectura: primero las del mismo SKU, después las del mismo objeto/nombre parecido, después las más nuevas. */
export function pickExamples(items = [], { sku = '', nombre = '' } = {}, max = EJEMPLOS_POR_LECTURA) {
  const list = (Array.isArray(items) ? items : []).filter((item) => item && item.correcto != null);
  const key = String(sku || '').trim().toUpperCase();
  const words = plain(nombre).split(/[^a-z0-9]+/).filter((word) => word.length > 3);
  const score = (item) => {
    if (key && item.sku === key) return 3;
    const text = plain(`${item.objeto} ${item.nombre}`);
    return words.some((word) => text.includes(word)) ? 2 : 1;
  };
  return list.map((item, index) => ({ item, index, s: score(item) })).sort((a, b) => b.s - a.s || a.index - b.index).slice(0, max).map(({ item }) => item);
}

/** Texto que se suma al pedido: lo que la gente corrigió antes. Vacío si no hay ejemplos. */
export function examplesText(examples = []) {
  if (!examples.length) return '';
  const lines = examples.map((item) => {
    const que = [item.objeto || item.nombre, item.sku ? `SKU ${item.sku}` : ''].filter(Boolean).join(', ') || 'piezas';
    return `- ${que}: ${item.ia == null ? 'no se pudo contar' : `la IA contó ${item.ia}`}, eran ${item.correcto}.${item.nota ? ` (${item.nota})` : ''}`;
  });
  return ['', 'Correcciones que hizo la gente del depósito en conteos anteriores (aprendé de estos errores: si tendés a contar de menos o de más, ajustá; no copies los números):', ...lines].join('\n');
}

async function leerCorrecciones(store) {
  try {
    const rows = await store.select(`crm_system_status?select=detail&key=eq.${CORRECCIONES_KEY}`);
    const items = rows?.[0]?.detail?.items;
    return Array.isArray(items) ? items : [];
  } catch { return []; }
}

async function usoDelDia(store, dia) {
  try {
    const rows = await store.select(`crm_system_status?select=detail&key=eq.${USO_KEY}`);
    const detail = rows?.[0]?.detail || {};
    return detail.dia === dia ? { dia, usd: Number(detail.usd) || 0, n: Number(detail.n) || 0 } : { dia, usd: 0, n: 0 };
  } catch { return { dia, usd: 0, n: 0 }; }
}

export async function stockVisionAdmin(request, environment = process.env, http = fetch, { authenticate, scope = scopeFor, now = Date.now(), store = null } = {}) {
  const caller = await authenticate(request, environment, http);
  if (!caller?.id) return { status: 401, body: { error: 'Sesión no autorizada.' } };
  const desde = String(request.body?.desde || '');
  if (!canCountWithPhoto(await scope(caller.email, environment, http), { desde })) return { status: 403, body: { error: 'Tu usuario no tiene Stock ni Conteo: pedile a un administrador que te lo habilite.' } };
  // «Guardar corrección»: la persona dice cuántas eran de verdad; no gasta IA.
  if (request.body?.op === 'correccion') {
    const base = store || db(environment, http);
    const item = cleanCorrection(request.body || {}, { by: caller.email, at: new Date(now).toISOString() });
    if (!item) return { status: 400, body: { error: 'Escribí cuántas eran de verdad (un número distinto al que contó la IA).' } };
    const items = addCorrection(await leerCorrecciones(base), item);
    try { await base.upsert('crm_system_status', [{ key: CORRECCIONES_KEY, ok: true, last_run_at: new Date(now).toISOString(), detail: { items } }]); }
    catch { return { status: 502, body: { error: 'No se pudo guardar la corrección. Probá de nuevo.' } }; }
    return { status: 200, body: { ok: true, total: items.length } };
  }
  const mime = String(request.body?.mime || '').toLowerCase();
  const data = String(request.body?.file || '').replace(/^data:[^,]*,/, '').replace(/\s+/g, '');
  if (!IMAGE_MIMES.has(mime)) return { status: 400, body: { error: 'Subí una foto (JPG, PNG o WEBP).' } };
  if (!data) return { status: 400, body: { error: 'Falta la foto.' } };
  if (data.length * 0.75 > MAX_BYTES) return { status: 413, body: { error: 'La foto pesa más de 3 MB: sacala de nuevo.' } };
  const base = store || db(environment, http);
  const dia = arToday(now);
  const tope = Number(environment.STOCK_VISION_TOPE_USD) > 0 ? Number(environment.STOCK_VISION_TOPE_USD) : TOPE_DIARIO_USD;
  const uso = await usoDelDia(base, dia);
  if (uso.usd >= tope) return { status: 429, body: { error: `Se llegó al tope diario de «Contar con foto» (US$ ${tope}). Contá a mano o pedile a Felipe que lo suba.`, tope: true } };
  const model = environment.STOCK_VISION_MODEL || VISION_MODEL;
  const pista = { sku: request.body?.sku, nombre: request.body?.nombre };
  const ejemplos = pickExamples(await leerCorrecciones(base), pista);
  const result = await readWithAi({ environment, http, system: COUNT_PROMPT + examplesText(ejemplos), mime, data, ask: countAsk(pista), model, maxTokens: 2000, tag: 'stock-vision', timeoutMs: 45000 });
  if (result.error) return result.error;
  const usd = costoUsd(model, result.usage || {});
  try {
    await base.upsert('crm_system_status', [{ key: USO_KEY, ok: true, last_run_at: new Date(now).toISOString(), detail: { dia, usd: Math.round((uso.usd + usd) * 100000) / 100000, n: uso.n + 1, tope } }]);
  } catch { /* el conteo sale igual */ }
  const conteo = parseCount(result.text);
  if (!conteo) return { status: 422, body: { error: 'La IA no devolvió un número claro. Sacá la foto de nuevo, desde arriba y con buena luz.' } };
  return { status: 200, body: { ok: true, conteo, usd, ejemplos: ejemplos.length } };
}
