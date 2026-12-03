// Semáforo de CUIT (3/12, Felipe): estado crediticio de un cliente según la Central de Deudores del BCRA (API pública,
// sin clave). Consulta SOLO desde el servidor (action 'bcra' de api/admin-users.js) y guarda el resumen en bcra_deudores
// por 7 días; el equipo lo lee desde la tabla. Expedición (cuenta compartida del depósito) no consulta.
//
// API (documentación pública del BCRA, «Central de Deudores v1.0»):
//   GET https://api.bcra.gob.ar/centraldedeudores/v1.0/Deudas/{cuit}            último período informado
//   GET https://api.bcra.gob.ar/centraldedeudores/v1.0/Deudas/Historicas/{cuit} últimos 24 meses
//   GET https://api.bcra.gob.ar/centraldedeudores/v1.0/Deudas/ChequesRechazados/{cuit}
// Respuesta: { status, results: { identificacion, denominacion, periodos: [{ periodo: 'AAAAMM', entidades: [{ entidad,
// situacion, monto (miles de $), diasAtrasoPago, … }] }] } } y para cheques { results: { causales: [{ causal,
// entidades: [{ entidad, detalle: [{ nroCheque, fechaRechazo, monto, fechaPago, … }] }] }] } }. 404 = sin datos.
// SIN PROBAR contra el BCRA desde acá (la red de la sesión no llega a api.bcra.gob.ar): los lectores son tolerantes
// (aceptan mayúsculas/minúsculas en las claves) y guardan la respuesta cruda para ajustar.
import { db } from './mercadolibre.mjs';

export const BCRA_API = 'https://api.bcra.gob.ar/centraldedeudores/v1.0';
export const CACHE_DAYS = 7;
export const FORCE_MIN_HOURS = 1; // «Volver a consultar» no antes de una hora (para no castigar al BCRA)
const TIMEOUT = 12000;
const EXPEDICION = 'expedicion@grupopoliplast.com.ar';

export const SITUACIONES = {
  1: { label: 'Normal', tone: 'ok' },
  2: { label: 'Con seguimiento especial / riesgo bajo', tone: 'warn' },
  3: { label: 'Con problemas / riesgo medio', tone: 'bad' },
  4: { label: 'Alto riesgo de insolvencia', tone: 'bad' },
  5: { label: 'Irrecuperable', tone: 'bad' },
  6: { label: 'Irrecuperable por disposición técnica', tone: 'bad' },
};

const digits = (value) => String(value ?? '').replace(/\D/g, '');
// Lee una clave sin importar mayúsculas (la API devuelve camelCase, pero no lo pudimos verificar).
const pick = (object, ...names) => {
  if (!object || typeof object !== 'object') return undefined;
  for (const name of names) {
    if (object[name] !== undefined) return object[name];
    const found = Object.keys(object).find((key) => key.toLowerCase() === name.toLowerCase());
    if (found) return object[found];
  }
  return undefined;
};
const num = (value) => {
  const n = typeof value === 'number' ? value : Number(String(value ?? '').replace(',', '.'));
  return Number.isFinite(n) ? n : 0;
};

// CUIT/CUIL de 11 dígitos con dígito verificador correcto.
export function validCuit(value) {
  const cuit = digits(value);
  if (cuit.length !== 11) return false;
  const weights = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2];
  const sum = weights.reduce((total, weight, index) => total + weight * Number(cuit[index]), 0);
  let check = 11 - (sum % 11);
  if (check === 11) check = 0;
  if (check === 10) check = 9; // casos especiales: AFIP los reasigna; aceptamos 9
  return check === Number(cuit[10]);
}

function periodsOf(body) {
  const results = pick(body, 'results') || {};
  const periodos = pick(results, 'periodos');
  return { results, periodos: Array.isArray(periodos) ? periodos : [] };
}

// Resumen de un período: peor situación, deuda total (miles de $) y en cuántas entidades.
export function periodSummary(periodo = {}) {
  const entidades = Array.isArray(pick(periodo, 'entidades')) ? pick(periodo, 'entidades') : [];
  let situacion = 0;
  let deuda = 0;
  let maxAtraso = 0;
  for (const entidad of entidades) {
    situacion = Math.max(situacion, num(pick(entidad, 'situacion')));
    deuda += num(pick(entidad, 'monto'));
    maxAtraso = Math.max(maxAtraso, num(pick(entidad, 'diasAtrasoPago')));
  }
  return { periodo: String(pick(periodo, 'periodo') ?? ''), situacion_max: situacion || null, deuda_total: Math.round(deuda * 10) / 10, entidades: entidades.length, dias_atraso: maxAtraso };
}

export function parseDeudas(body) {
  const { results, periodos } = periodsOf(body);
  const sorted = [...periodos].sort((a, b) => String(pick(b, 'periodo')).localeCompare(String(pick(a, 'periodo'))));
  const last = sorted[0] ? periodSummary(sorted[0]) : null;
  const detalle = sorted[0] ? (pick(sorted[0], 'entidades') || []).map((entidad) => ({
    entidad: String(pick(entidad, 'entidad') ?? ''), situacion: num(pick(entidad, 'situacion')) || null,
    monto: num(pick(entidad, 'monto')), diasAtraso: num(pick(entidad, 'diasAtrasoPago')),
  })) : [];
  return { denominacion: String(pick(results, 'denominacion') ?? '').trim() || null, last, detalle };
}

export function parseHistoricas(body) {
  const { periodos } = periodsOf(body);
  return periodos.map(periodSummary).filter((row) => row.periodo).sort((a, b) => b.periodo.localeCompare(a.periodo)).slice(0, 24)
    .map(({ periodo, situacion_max, deuda_total }) => ({ periodo, situacion_max, deuda_total }));
}

export function parseCheques(body) {
  const results = pick(body, 'results') || {};
  const causales = Array.isArray(pick(results, 'causales')) ? pick(results, 'causales') : [];
  let total = 0;
  let sinPagar = 0;
  for (const causal of causales) {
    for (const entidad of pick(causal, 'entidades') || []) {
      for (const cheque of pick(entidad, 'detalle') || []) {
        total += 1;
        if (!pick(cheque, 'fechaPago')) sinPagar += 1;
      }
    }
  }
  return { total, sinPagar };
}

// Une las tres respuestas en la fila de la caché. `status` 404 = el BCRA no tiene datos de ese CUIT (no es error).
export function bcraRow(cuit, { deudas, historicas, cheques }, now = new Date()) {
  const errors = [deudas, historicas, cheques].filter((part) => part && part.error).map((part) => part.error);
  const d = deudas?.status === 200 ? parseDeudas(deudas.body) : null;
  const h = historicas?.status === 200 ? parseHistoricas(historicas.body) : [];
  const c = cheques?.status === 200 ? parseCheques(cheques.body) : { total: 0, sinPagar: 0 };
  const sinDatos = deudas?.status === 404;
  const estado = d ? 'ok' : sinDatos ? 'sin-deudas' : 'error';
  return {
    cuit,
    consultado_at: now.toISOString(),
    estado,
    denominacion: d?.denominacion || (historicas?.status === 200 ? parseDeudas(historicas.body).denominacion : null),
    periodo: d?.last?.periodo || null,
    situacion_max: d?.last?.situacion_max ?? null,
    deuda_total: d?.last ? d.last.deuda_total : sinDatos ? 0 : null,
    entidades: d?.last ? d.last.entidades : sinDatos ? 0 : null,
    cheques_rechazados: cheques?.status === 200 || cheques?.status === 404 ? c.total : null,
    cheques_sin_pagar: cheques?.status === 200 || cheques?.status === 404 ? c.sinPagar : null,
    historico: h,
    error: estado === 'error' ? (errors[0] || `BCRA respondió ${deudas?.status || 'sin respuesta'}`).slice(0, 300) : null,
    raw: { detalle: d?.detalle || [], status: { deudas: deudas?.status ?? null, historicas: historicas?.status ?? null, cheques: cheques?.status ?? null } },
  };
}

async function getJson(http, url) {
  try {
    const response = await http(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(TIMEOUT) });
    const body = await response.json().catch(() => null);
    return { status: response.status, body };
  } catch (error) {
    return { status: 0, error: `No se pudo llegar al BCRA (${String(error?.cause?.code || error?.name || error?.message || error).slice(0, 80)})` };
  }
}

export async function fetchBcra(cuit, http = fetch, now = new Date()) {
  const [deudas, historicas, cheques] = await Promise.all([
    getJson(http, `${BCRA_API}/Deudas/${cuit}`),
    getJson(http, `${BCRA_API}/Deudas/Historicas/${cuit}`),
    getJson(http, `${BCRA_API}/Deudas/ChequesRechazados/${cuit}`),
  ]);
  return bcraRow(cuit, { deudas, historicas, cheques }, now);
}

export const isFresh = (row, now = Date.now(), days = CACHE_DAYS) => Boolean(row?.consultado_at) && row.estado !== 'error'
  && now - Date.parse(row.consultado_at) < days * 86400000;

// Consulta (o devuelve la caché) de un CUIT.
export async function consultCuit(cuit, store, http, { force = false, now = () => Date.now() } = {}) {
  const [cached] = await store.select(`bcra_deudores?select=*&cuit=eq.${cuit}`).catch(() => []);
  const age = cached?.consultado_at ? now() - Date.parse(cached.consultado_at) : Infinity;
  if (cached && isFresh(cached, now()) && (!force || age < FORCE_MIN_HOURS * 3600000)) return { row: cached, cached: true };
  const row = await fetchBcra(cuit, http, new Date(now()));
  // Un error no pisa un dato bueno anterior: se devuelve el viejo con el aviso.
  if (row.estado === 'error' && cached && cached.estado !== 'error') return { row: cached, cached: true, error: row.error };
  await store.upsert('bcra_deudores', [row]);
  return { row, cached: false, error: row.error || undefined };
}

export async function bcraAdmin(request, environment = process.env, http = fetch, { authenticate, now = () => Date.now() } = {}) {
  const caller = await authenticate(request, environment, http);
  if (!caller?.id) return { status: 401, body: { error: 'Sesión no autorizada.' } };
  if (String(caller.email || '').toLowerCase() === EXPEDICION) return { status: 403, body: { error: 'Esta cuenta no consulta el BCRA.' } };
  const store = db(environment, http);
  const op = request.body?.op || 'consulta';
  if (op === 'consulta') {
    const cuit = digits(request.body?.cuit);
    if (!validCuit(cuit)) return { status: 400, body: { error: 'El CUIT no es válido (tienen que ser 11 números con el dígito verificador correcto).' } };
    const result = await consultCuit(cuit, store, http, { force: Boolean(request.body?.force), now });
    return { status: 200, body: { ok: !result.error, ...result } };
  }
  // Varios a la vez (Saldos): hasta 15 CUIT por pedido, de a uno, con pausa; los que ya están al día no se consultan.
  if (op === 'lote') {
    const list = [...new Set((Array.isArray(request.body?.cuits) ? request.body.cuits : []).map(digits).filter(validCuit))].slice(0, 15);
    const deadline = now() + 40000;
    const rows = [];
    let errors = 0;
    for (const cuit of list) {
      if (now() > deadline) break;
      const result = await consultCuit(cuit, store, http, { now });
      rows.push(result.row);
      if (result.error) errors += 1;
      if (!result.cached) await new Promise((resolve) => setTimeout(resolve, 300));
    }
    return { status: 200, body: { ok: errors === 0, rows, errors, pending: list.length - rows.length } };
  }
  return { status: 400, body: { error: 'Operación desconocida.' } };
}
