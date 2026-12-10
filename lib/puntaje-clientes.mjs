// 10/12 (Felipe): el puntaje del cliente se puede corregir a mano por el trato («Anselmo se demora pero es un cliente
// recontra fidelizado»): un ajuste de −20 a +20 con una nota, por cliente (empresa|id de Contabilium). No se edita el
// número en sí. Sin migración: crm_system_status key «puntaje-clientes» (escribe solo el servidor; lo usa quien tiene Cobros).
import { db } from './mercadolibre.mjs';
import { PUNTAJE_KEY, limpiarAjuste } from '../src/historial-cobros.mjs';

async function leer(store) {
  const rows = await store.select(`crm_system_status?select=detail&key=eq.${PUNTAJE_KEY}`).catch(() => []);
  const detail = rows?.[0]?.detail;
  return detail && typeof detail === 'object' && detail.ajustes && typeof detail.ajustes === 'object' ? detail : { ajustes: {} };
}

export async function puntajeOp(request, environment = process.env, http = fetch, { caller, store = db(environment, http), now = () => new Date() } = {}) {
  const body = request.body || {};
  const detail = await leer(store);
  if (body.op === 'puntaje-ajustes') return { status: 200, body: { ok: true, ajustes: detail.ajustes } };
  const key = String(body.key || '').slice(0, 120);
  if (!/^[A-Z0-9_ -]+\|.+/i.test(key)) return { status: 400, body: { error: 'Falta el cliente.' } };
  const ajuste = limpiarAjuste(body, caller?.email || '', now().toISOString());
  const ajustes = { ...detail.ajustes };
  if (!ajuste.puntos && !ajuste.nota) delete ajustes[key]; else ajustes[key] = ajuste;
  await store.upsert('crm_system_status', [{ key: PUNTAJE_KEY, ok: true, last_run_at: ajuste.at, detail: { ajustes } }]);
  return { status: 200, body: { ok: true, ajustes } };
}
