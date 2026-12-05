// Mercado financiero (07/12, Felipe: «que Administración y finanzas recomiende qué hacer con la plata que queda quieta»).
// SOLO LECTURA de fuentes públicas y gratuitas, desde el servidor, una vez por día hábil (pg_cron 'mercado-financiero'):
//  - Fondos comunes de dinero (money market) y T+1 de los bancos grandes: API pública de CAFCI (api.cafci.org.ar) y, de
//    respaldo, la copia diaria de CAFCI que publica api.argentinadatos.com.
//  - Tasas oficiales del BCRA (api.bcra.gob.ar, estadísticas): plazo fijo a 30 días, BADLAR, TAMAR e inflación.
//  - Dólar BNA (lib/bna-dollar.mjs) y dólar MEP (dolarapi.com, fuente pública sin verificar; respaldo argentinadatos).
// Se guarda en crm_system_status key 'mercado-financiero'. Si una fuente falla se conserva lo último bueno (marcado
// «viejo») y se anota el error. NUNCA se invierte ni se escribe en un banco: es un dato para que la mesa recomiende.
// 07/12: desde la sesión de Claude no se pudo llegar a estas APIs (la red de la sesión las bloquea): los lectores son
// tolerantes a la forma (buscan los campos por nombre) y guardan qué encontraron.
import { db } from './mercadolibre.mjs';
import { fetchBnaRate } from './bna-dollar.mjs';
import { arToday } from '../src/ar-date.mjs';

export const MERCADO_KEY = 'mercado-financiero';
const TIMEOUT_MS = 10000;
const DAY = 86400000;
const HISTORY_MAX = 70;

/** Fondos que se siguen: nombre corto, banco y cómo se reconocen en el nombre que publica CAFCI. */
export const FONDOS = [
  { key: 'fima-premium', nombre: 'FIMA Premium', banco: 'Galicia', tipo: 'Money market (T+0)', match: /fima\s+premium/i },
  { key: 'fima-ahorro-pesos', nombre: 'FIMA Ahorro Pesos', banco: 'Galicia', tipo: 'Renta fija corto plazo (T+1)', match: /fima\s+ahorro\s+pesos/i },
  { key: 'super-ahorro', nombre: 'Super Ahorro $', banco: 'Santander', tipo: 'Money market (T+0)', match: /super\s+ahorro\s*(\$|pesos)?/i },
  { key: 'fba-ahorro-pesos', nombre: 'FBA Ahorro Pesos', banco: 'BBVA', tipo: 'Money market (T+0)', match: /fba\s+ahorro\s+pesos/i },
  { key: 'pionero-pesos', nombre: 'Pionero Pesos', banco: 'Macro', tipo: 'Money market (T+0)', match: /pionero\s+pesos(?!\s+plus)/i },
  { key: 'pellegrini-renta-pesos', nombre: 'Pellegrini Renta Pesos', banco: 'Nación', tipo: 'Money market (T+0)', match: /pellegrini\s+(renta\s+)?pesos/i },
];

/** Series del BCRA que interesan, por descripción (la API cambia los números de serie entre versiones). */
export const TASAS_BCRA = [
  { key: 'plazo-fijo-30', nombre: 'Plazo fijo a 30 días (promedio bancos)', unidad: '% anual', match: /(dep[oó]sitos?|plazos? fijos?)[^.]*30\s*d[ií]as/i, not: /badlar|tamar|uva/i },
  { key: 'badlar', nombre: 'BADLAR bancos privados', unidad: '% anual', match: /badlar/i, prefer: /privad/i },
  { key: 'tamar', nombre: 'TAMAR bancos privados', unidad: '% anual', match: /tamar/i, prefer: /privad/i },
  { key: 'inflacion-mensual', nombre: 'Inflación mensual (INDEC)', unidad: '% mensual', match: /inflaci[oó]n\s+mensual/i },
  { key: 'inflacion-interanual', nombre: 'Inflación interanual (INDEC)', unidad: '% anual', match: /inflaci[oó]n\s+interanual/i },
];

/** Instrumentos sin fuente pública gratuita: se nombran para que la mesa los pregunte al banco o al ALyC. */
export const SIN_FUENTE = ['Caución bursátil (tasa del día en el ALyC)', 'LECAP / letras del Tesoro (precio y TIR en el ALyC)'];

const num = (value) => {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  const text = String(value).trim();
  // «1.234,56» (argentino) o «1234.56».
  const clean = /,\d+$/.test(text) ? text.replace(/\./g, '').replace(',', '.') : text.replace(/,/g, '');
  const n = Number(clean.replace(/[^0-9.eE+-]/g, ''));
  return Number.isFinite(n) ? n : null;
};
const r4 = (n) => (n === null || n === undefined ? null : Math.round(n * 10000) / 10000);
const r2 = (n) => (n === null || n === undefined ? null : Math.round(n * 100) / 100);

/** «04/12/2026», «2026-12-04T…» o «2026/12/04» → «2026-12-04»; '' si no se entiende. */
export function isoDate(value) {
  const text = String(value || '').trim();
  let m = text.match(/^(\d{4})[-/](\d{2})[-/](\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  return '';
}
const daysBetween = (a, b) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / DAY);

async function getJson(http, url, headers = {}) {
  const response = await http(url, { headers: { accept: 'application/json', 'user-agent': 'Poliplast-CRM/1.0', ...headers }, signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

/** Lista de objetos dentro de una respuesta: el arreglo mismo, o .data / .results / .items. */
export function listOf(json) {
  if (Array.isArray(json)) return json;
  for (const key of ['data', 'results', 'items', 'fondos']) if (Array.isArray(json?.[key])) return json[key];
  if (json?.data && typeof json.data === 'object') return listOf(json.data);
  return [];
}

/** Busca en profundidad el primer valor cuya clave cumpla el patrón (para respuestas de forma incierta). */
export function deepFind(value, keyPattern, depth = 0) {
  if (!value || typeof value !== 'object' || depth > 7) return undefined;
  for (const [key, child] of Object.entries(value)) if (keyPattern.test(key) && (typeof child !== 'object' || child === null)) return child;
  for (const child of Object.values(value)) {
    const found = deepFind(child, keyPattern, depth + 1);
    if (found !== undefined) return found;
  }
  return undefined;
}

// --- Fondos (CAFCI) ---

/** Lista de fondos de CAFCI → los que seguimos, con su primera clase (la de personas suele ser la «A»). */
export function pickCafciFunds(json) {
  const funds = listOf(json);
  const out = [];
  for (const spec of FONDOS) {
    const fund = funds.find((row) => spec.match.test(String(row?.nombre || row?.name || '')));
    if (!fund) continue;
    const clases = Array.isArray(fund.clase_fondos) ? fund.clase_fondos : Array.isArray(fund.clases) ? fund.clases : [];
    const clase = clases.find((row) => /\bA\b|clase\s*a/i.test(String(row?.nombre || ''))) || clases[0];
    if (fund.id && clase?.id) out.push({ ...spec, fondoId: fund.id, claseId: clase.id, nombreCafci: String(fund.nombre || fund.name) });
  }
  return out;
}

/** Ficha diaria de CAFCI (/fondo/{id}/clase/{clase}/ficha): fecha, valor de cuotaparte y rendimientos si vienen. */
export function parseCafciFicha(json) {
  const info = json?.data?.info || json?.info || json?.data || json;
  const diaria = findObject(info, /^diaria$/i) || info;
  const actual = diaria?.actual || findObject(diaria, /^actual$/i) || diaria;
  const fecha = isoDate(deepFind(actual, /^fecha$/i));
  const vcp = num(deepFind(actual, /^(vcp|valor_?cuotaparte|valorCuotaparte|cuotaparte)$/i));
  const rend = findObject(json, /^rendimientos$/i) || {};
  const dayTna = num(rend.day?.tna ?? rend.diario?.tna ?? rend.dia?.tna);
  const monthRend = num(rend.month?.rendimiento ?? rend.mensual?.rendimiento ?? rend.mes?.rendimiento);
  if (!fecha || !vcp) return null;
  return { fecha, vcp, tnaDia: dayTna, var30: monthRend };
}
function findObject(value, keyPattern, depth = 0) {
  if (!value || typeof value !== 'object' || depth > 7) return null;
  for (const [key, child] of Object.entries(value)) if (keyPattern.test(key) && child && typeof child === 'object') return child;
  for (const child of Object.values(value)) { const found = findObject(child, keyPattern, depth + 1); if (found) return found; }
  return null;
}

/** Copia diaria de CAFCI en argentinadatos: [{fondo, fecha, vcp, …}] del último día y del anterior. */
export function parseArgDatosFci(ultimo, penultimo) {
  const last = listOf(ultimo);
  const prev = listOf(penultimo);
  const out = [];
  for (const spec of FONDOS) {
    const now = last.find((row) => spec.match.test(String(row?.fondo || row?.nombre || '')));
    if (!now) continue;
    const before = prev.find((row) => String(row?.fondo || row?.nombre) === String(now.fondo || now.nombre));
    const fecha = isoDate(now.fecha);
    const vcp = num(now.vcp);
    if (!fecha || !vcp) continue;
    let tnaDia = null;
    const prevVcp = num(before?.vcp); const prevFecha = isoDate(before?.fecha);
    if (prevVcp && prevFecha && prevFecha < fecha) {
      const days = Math.max(1, daysBetween(prevFecha, fecha));
      tnaDia = ((vcp / prevVcp - 1) * 365 / days) * 100;
    }
    out.push({ key: spec.key, fecha, vcp, tnaDia, prev: prevVcp && prevFecha ? { fecha: prevFecha, vcp: prevVcp } : null });
  }
  return out;
}

/** Con el historial guardado: TNA del último día y variación de ~30 días calculadas del valor de cuotaparte. */
export function withHistory(fund, history = []) {
  const list = [...history.filter((row) => row.fecha && row.vcp && row.fecha < fund.fecha), ...(fund.prev ? [fund.prev] : [])]
    .sort((a, b) => a.fecha.localeCompare(b.fecha));
  const out = { ...fund };
  const last = list[list.length - 1];
  if (out.tnaDia == null && last) out.tnaDia = ((fund.vcp / last.vcp - 1) * 365 / Math.max(1, daysBetween(last.fecha, fund.fecha))) * 100;
  if (out.var30 == null) {
    // El valor más cercano a 30 días atrás (entre 25 y 40 días).
    const target = list.filter((row) => { const d = daysBetween(row.fecha, fund.fecha); return d >= 25 && d <= 40; })
      .sort((a, b) => Math.abs(daysBetween(a.fecha, fund.fecha) - 30) - Math.abs(daysBetween(b.fecha, fund.fecha) - 30))[0];
    if (target) {
      const days = daysBetween(target.fecha, fund.fecha);
      out.var30 = (fund.vcp / target.vcp - 1) * 100;
      out.tna30 = out.var30 * 365 / days;
    }
  } else if (out.tna30 == null) out.tna30 = out.var30 * 365 / 30;
  for (const key of ['tnaDia', 'var30', 'tna30']) out[key] = r2(out[key]);
  delete out.prev;
  return out;
}

async function fundsFromCafci(http) {
  const headers = { origin: 'https://www.cafci.org.ar', referer: 'https://www.cafci.org.ar/' };
  const list = await getJson(http, 'https://api.cafci.org.ar/fondo?estado=1&include=clase_fondo&limit=0', headers);
  const picked = pickCafciFunds(list);
  if (!picked.length) throw new Error('CAFCI no devolvió los fondos que seguimos.');
  const rows = await Promise.all(picked.map(async (spec) => {
    try {
      const ficha = parseCafciFicha(await getJson(http, `https://api.cafci.org.ar/fondo/${spec.fondoId}/clase/${spec.claseId}/ficha`, headers));
      return ficha ? { key: spec.key, ...ficha, fuente: 'CAFCI' } : null;
    } catch { return null; }
  }));
  return rows.filter(Boolean);
}

async function fundsFromArgDatos(http) {
  const base = 'https://api.argentinadatos.com/v1/finanzas/fci';
  const parts = await Promise.all(['mercadoDinero', 'rentaFija'].map(async (kind) => {
    const [ultimo, penultimo] = await Promise.all([getJson(http, `${base}/${kind}/ultimo`), getJson(http, `${base}/${kind}/penultimo`).catch(() => [])]);
    return parseArgDatosFci(ultimo, penultimo);
  }));
  const seen = new Set();
  return parts.flat().filter((row) => (seen.has(row.key) ? false : seen.add(row.key))).map((row) => ({ ...row, fuente: 'CAFCI (vía argentinadatos)' }));
}

// --- BCRA ---

/** Lista de variables del BCRA ({results:[{idVariable, descripcion, fecha, valor}]}) → las tasas que seguimos. */
export function parseBcra(json) {
  const rows = listOf(json).map((row) => ({ descripcion: String(row?.descripcion || row?.detalle || row?.nombre || ''), fecha: isoDate(row?.fecha || row?.ultFechaInformada), valor: num(row?.valor ?? row?.ultValorInformado) }))
    .filter((row) => row.descripcion && row.valor !== null);
  const out = [];
  for (const spec of TASAS_BCRA) {
    const candidates = rows.filter((row) => spec.match.test(row.descripcion) && !(spec.not && spec.not.test(row.descripcion)));
    const row = (spec.prefer && candidates.find((c) => spec.prefer.test(c.descripcion))) || candidates[0];
    if (row) out.push({ key: spec.key, nombre: spec.nombre, unidad: spec.unidad, valor: r2(row.valor), fecha: row.fecha, fuente: 'BCRA', descripcion: row.descripcion.slice(0, 160) });
  }
  return out;
}

async function ratesFromBcra(http) {
  const urls = ['https://api.bcra.gob.ar/estadisticas/v4.0/monetarias', 'https://api.bcra.gob.ar/estadisticas/v3.0/monetarias', 'https://api.bcra.gob.ar/estadisticas/v2.0/principalesvariables'];
  let lastError = null;
  for (const url of urls) {
    try {
      const rates = parseBcra(await getJson(http, url));
      if (rates.length) return rates;
      lastError = new Error('el BCRA respondió sin las series que seguimos');
    } catch (error) { lastError = error; }
  }
  throw lastError || new Error('sin respuesta del BCRA');
}

/** Tasas de plazo fijo por banco (argentinadatos: [{entidad, tnaClientes, tnaNoClientes}]); a veces en fracción (0,29). */
export function parsePlazoFijoBancos(json) {
  return listOf(json).map((row) => {
    let tna = num(row?.tnaClientes ?? row?.tna);
    if (tna !== null && tna < 1.5) tna *= 100;
    return { entidad: String(row?.entidad || row?.banco || '').trim(), tna: r2(tna) };
  }).filter((row) => row.entidad && row.tna).sort((a, b) => b.tna - a.tna).slice(0, 8);
}

// --- Dólar ---

/** dolarapi.com /v1/dolares/bolsa → {compra, venta, fechaActualizacion}; argentinadatos → arreglo, el último. */
export function parseMep(json) {
  const row = Array.isArray(json) ? json[json.length - 1] : json;
  const venta = num(row?.venta);
  if (!venta) return null;
  return { compra: num(row?.compra), venta, fecha: isoDate(row?.fechaActualizacion || row?.fecha) };
}

async function mepRate(http) {
  try {
    const mep = parseMep(await getJson(http, 'https://dolarapi.com/v1/dolares/bolsa'));
    if (mep) return { ...mep, fuente: 'dolarapi.com (fuente pública, sin verificar)', verificado: false };
  } catch { /* respaldo */ }
  const mep = parseMep(await getJson(http, 'https://api.argentinadatos.com/v1/cotizaciones/dolares/bolsa'));
  if (!mep) throw new Error('sin dato de MEP');
  return { ...mep, fuente: 'argentinadatos (fuente pública, sin verificar)', verificado: false };
}

// --- Junta todo, conservando lo último bueno ---

/**
 * Une lo leído hoy con lo guardado. got = { fondos, tasas, plazoFijoBancos, bna, mep } (null = esa fuente falló);
 * errores = [{fuente, error}]. Lo que falló queda como estaba, marcado viejo.
 */
export function mergeSnapshot(previous = {}, got = {}, { errores = [], now = Date.now() } = {}) {
  const at = new Date(now).toISOString();
  const historia = { ...(previous.historia || {}) };
  const prevFunds = new Map((previous.fondos || []).map((row) => [row.key, row]));
  const fondos = [];
  for (const spec of FONDOS) {
    const fresh = (got.fondos || []).find((row) => row.key === spec.key);
    if (fresh) {
      const computed = withHistory(fresh, historia[spec.key] || []);
      const list = [...(historia[spec.key] || []).filter((row) => row.fecha !== fresh.fecha), ...(fresh.prev ? [fresh.prev] : []), { fecha: fresh.fecha, vcp: fresh.vcp }];
      const unique = [...new Map(list.map((row) => [row.fecha, row])).values()].sort((a, b) => a.fecha.localeCompare(b.fecha));
      historia[spec.key] = unique.slice(-HISTORY_MAX);
      fondos.push({ key: spec.key, nombre: spec.nombre, banco: spec.banco, tipo: spec.tipo, ...computed, viejo: false });
    } else if (prevFunds.has(spec.key)) fondos.push({ ...prevFunds.get(spec.key), viejo: true });
  }
  const keep = (fresh, old) => (fresh && fresh.length ? fresh.map((row) => ({ ...row, viejo: false })) : (old || []).map((row) => ({ ...row, viejo: true })));
  const tasas = keep(got.tasas, previous.tasas);
  const plazoFijoBancos = got.plazoFijoBancos?.length ? got.plazoFijoBancos : (previous.plazoFijoBancos || []);
  const dolar = {
    bna: got.bna ? { venta: got.bna, fecha: arToday(now), fuente: 'Banco Nación (billete vendedor)', viejo: false } : previous.dolar?.bna ? { ...previous.dolar.bna, viejo: true } : null,
    mep: got.mep ? { ...got.mep, viejo: false } : previous.dolar?.mep ? { ...previous.dolar.mep, viejo: true } : null,
  };
  return {
    at, dia: arToday(now), fondos, tasas, plazoFijoBancos, dolar, sinFuente: SIN_FUENTE, historia,
    errores: errores.map((row) => ({ ...row, at })).slice(0, 10),
    ultimoBueno: { ...(previous.ultimoBueno || {}), ...(got.fondos?.length ? { fondos: at } : {}), ...(got.tasas?.length ? { tasas: at } : {}), ...(got.mep || got.bna ? { dolar: at } : {}) },
  };
}

export async function readMercado(store) {
  const rows = await store.select(`crm_system_status?select=detail,last_run_at&key=eq.${MERCADO_KEY}`).catch(() => []);
  const detail = rows?.[0]?.detail;
  return detail && typeof detail === 'object' ? detail : null;
}

/** Lee todas las fuentes en paralelo (cada una con su tiempo límite) y guarda la foto del día. */
export async function refreshMercado(environment = process.env, http = fetch, { store = db(environment, http), now = Date.now() } = {}) {
  const errores = [];
  const soft = async (fuente, fn) => { try { return await fn(); } catch (error) { errores.push({ fuente, error: String(error?.message || error).slice(0, 160) }); return null; } };
  const [cafci, bcra, bancos, bna, mep] = await Promise.all([
    soft('CAFCI', () => fundsFromCafci(http)),
    soft('BCRA', () => ratesFromBcra(http)),
    soft('Plazo fijo por banco', async () => parsePlazoFijoBancos(await getJson(http, 'https://api.argentinadatos.com/v1/finanzas/tasas/plazoFijo'))),
    soft('Dólar BNA', async () => { const rate = await fetchBnaRate(http); if (!rate) throw new Error('sin dato del BNA'); return rate; }),
    soft('Dólar MEP', () => mepRate(http)),
  ]);
  let fondos = cafci || [];
  // Lo que CAFCI no trajo se completa con su copia en argentinadatos.
  if (fondos.length < FONDOS.length) {
    const backup = await soft('Fondos (respaldo argentinadatos)', () => fundsFromArgDatos(http));
    const have = new Set(fondos.map((row) => row.key));
    fondos = [...fondos, ...(backup || []).filter((row) => !have.has(row.key))];
  }
  const previous = (await readMercado(store)) || {};
  const detail = mergeSnapshot(previous, { fondos, tasas: bcra, plazoFijoBancos: bancos, bna, mep }, { errores, now });
  const ok = fondos.length > 0 || (bcra?.length || 0) > 0 || Boolean(bna || mep);
  await store.upsert('crm_system_status', [{ key: MERCADO_KEY, ok, last_run_at: new Date(now).toISOString(), detail }]);
  return { ok, fondos: fondos.length, tasas: bcra?.length || 0, mep: Boolean(mep), bna: Boolean(bna), errors: errores.map((row) => `${row.fuente}: ${row.error}`) };
}

export async function mercadoFinancieroCron(request, environment = process.env, http = fetch) {
  return { status: 200, body: await refreshMercado(environment, http) };
}
