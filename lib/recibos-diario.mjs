// 10/12 (Felipe): traer el diario a la app para saber si un comprobante ya está cargado ahí.
// Se lee con la cuenta conectada de info@ (la misma que lee el Fichero, permiso de solo lectura de hojas):
// - «prueba»: Diario PoliRecibos (en vivo, copia de la app), dueño info@.
// - «real»: DIARIO - Recibos. Ajustes. (de Karen). SOLO se lee: nunca se escribe.
import { db } from './mercadolibre.mjs';
import { tokenCuentaConectada } from './fichero.mjs';
import { leerDiario } from '../src/cobros-conciliacion.mjs';
import { enDiario } from '../src/recibos-diario.mjs';
import { buscarHistorial } from '../src/historial-cobros.mjs';

export const DIARIOS = {
  prueba: { id: '10r4SJj108SVxVEx2m6yeb2GQ9hqNU21RRdNKVYqyvIY', nombre: 'Diario de prueba (copia de la app)' },
  real: { id: '14-6ML6CQ6b2R7Q6lhVGVOcqtuXSCwz6YotC0oImUh_A', nombre: 'DIARIO - Recibos. Ajustes. (solo lectura)' },
};
const CACHE_MS = 5 * 60 * 1000;
const cache = new Map();

export async function leerHojaDiario(token, sheetId, http = fetch) {
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(sheetId)}/values/${encodeURIComponent('Recibos!A1:K')}?valueRenderOption=FORMATTED_VALUE`;
  const response = await http(url, { headers: { Authorization: `Bearer ${token}` } });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const msg = body?.error?.message || `HTTP ${response.status}`;
    throw new Error(response.status === 403 || response.status === 404 ? `info@ no puede abrir esa planilla (${msg}): compartila con info@grupopoliplast.com.ar como Lector.` : msg);
  }
  return body.values || [];
}

/** { fuentes: [{ fuente, nombre, filas, error, leido_at }] } con las filas ya leídas (fecha ISO, importe en número). */
export async function diarioFilas(fuentes = ['prueba', 'real'], environment = process.env, http = fetch, now = Date.now(), store = null) {
  const lista = fuentes.filter((f) => DIARIOS[f]);
  const pendientes = lista.filter((f) => !(cache.get(f) && now - cache.get(f).at < CACHE_MS));
  let acceso = null;
  if (pendientes.length) {
    try { acceso = await tokenCuentaConectada(environment, http, store || db(environment, http)); } catch (error) { acceso = { error: error?.message || String(error) }; }
  }
  for (const f of pendientes) {
    if (!acceso?.token) { cache.set(f, { at: now - CACHE_MS + 30000, filas: [], error: acceso?.error || 'info@ no tiene Gmail conectado: conectalo en Cobros → Recibos emitidos para leer el diario.' }); continue; }
    try {
      const tabla = await leerHojaDiario(acceso.token, DIARIOS[f].id, http);
      const { filas, avisos } = leerDiario(tabla);
      cache.set(f, { at: now, filas: filas.map((x) => ({ ...x, fuente: f })), error: filas.length ? '' : avisos.join(' ') });
    } catch (error) { cache.set(f, { at: now - CACHE_MS + 30000, filas: [], error: error?.message || String(error) }); }
  }
  return { ok: true, fuentes: lista.map((f) => ({ fuente: f, nombre: DIARIOS[f].nombre, filas: cache.get(f).filas, error: cache.get(f).error, leido_at: new Date(cache.get(f).at).toISOString() })) };
}

export function limpiarCacheDiario() { cache.clear(); }

/**
 * op 'diario': { modo: 'buscar', pagos: [{ id, referencia, importe, cheques }] } → { hits: { id: [filas] } }
 *              { modo: 'filas', desde, hasta } → filas de ese rango (para el cruce).
 *              { modo: 'historial', q, desde, hasta, cuenta } → lo que coincide, de lo más nuevo a lo más viejo, hasta 300
 *                filas (Felipe 10/12: «busco cliente tal y aparece todo su historial; no que traiga las 8000 filas»).
 */
export async function diarioOp(request, environment = process.env, http = fetch) {
  const body = request.body || {};
  const pedidas = Array.isArray(body.fuentes) ? body.fuentes.map(String) : ['prueba', 'real'];
  if (body.refrescar) for (const f of pedidas) cache.delete(f);
  const leido = await diarioFilas(pedidas, environment, http);
  const estado = leido.fuentes.map(({ filas, ...f }) => ({ ...f, total: filas.length }));
  const todas = leido.fuentes.flatMap((f) => f.filas);
  if (body.modo === 'buscar') {
    const hits = {};
    for (const pago of (Array.isArray(body.pagos) ? body.pagos : []).slice(0, 200)) {
      const h = enDiario(pago, todas);
      if (h.length) hits[pago.id] = h.slice(0, 5);
    }
    return { status: 200, body: { ok: true, fuentes: estado, hits } };
  }
  const desde = String(body.desde || '').slice(0, 10); const hasta = String(body.hasta || '').slice(0, 10);
  if (body.modo === 'historial') {
    const r = buscarHistorial(todas, { q: String(body.q || '').slice(0, 120), desde, hasta, cuenta: String(body.cuenta || '').slice(0, 80), limite: 300 });
    return { status: 200, body: { ok: true, fuentes: estado, ...r } };
  }
  const filas = todas.filter((f) => (!desde || f.fecha >= desde) && (!hasta || f.fecha <= hasta)).slice(0, 5000);
  return { status: 200, body: { ok: true, fuentes: estado, filas } };
}
