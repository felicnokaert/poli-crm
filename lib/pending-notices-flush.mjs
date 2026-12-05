// Manda los avisos que quedaron en espera por un día no hábil (lib/pending-notices.mjs). Solo en día hábil y desde las
// 8 argentinas. Lo corre el cron ?cron=avisos-pendientes (08:00) y, de respaldo, el de alertas (cada hora).
import { safeEqual } from './safe-equal.mjs';
import { db } from './mercadolibre.mjs';
import { workingDays, horaAR } from './working-day.mjs';
import { readPending, writePending, afterFlush } from './pending-notices.mjs';
import { notifyPedido } from './shopify-orders.mjs';
import { mandarLogistica } from './logistica-mail.mjs';
import { enviarRecibo } from './cobros-server.mjs';

export const FLUSH_FROM_HOUR = 8;
const BUDGET_MS = 40000;

async function sendOne(item, { store, environment, http }) {
  if (item.tipo === 'shopify-pedido') {
    const [pedido] = await store.select(`shopify_pedidos?select=*&id=eq.${encodeURIComponent(item.payload?.id || '')}`);
    if (!pedido) return { ok: true, skipped: 'el pedido ya no está' };
    if (pedido.avisado_at || pedido.cancelado) return { ok: true, skipped: 'ya avisado o cancelado' };
    const result = await notifyPedido(pedido, store, environment, http);
    return result.sent ? { ok: true } : { ok: false, error: result.reason || 'no salió' };
  }
  if (item.tipo === 'logistica') {
    const result = await mandarLogistica(item.payload || {}, { store, environment, http, force: true });
    return result.status === 200 ? { ok: true } : { ok: false, error: result.body?.error || `HTTP ${result.status}` };
  }
  if (item.tipo === 'recibo') {
    const result = await enviarRecibo({ body: item.payload?.body || {} }, { email: item.payload?.by || '' }, environment, http, { force: true });
    return result.status === 200 ? { ok: true } : { ok: false, error: result.body?.error || `HTTP ${result.status}` };
  }
  return { ok: true, skipped: `tipo desconocido ${item.tipo}` };
}

export async function flushPendingNotices({ store, environment = process.env, http = fetch, now = Date.now(), calendar = null } = {}) {
  const items = await readPending(store);
  if (!items.length) return { ok: true, pendientes: 0 };
  const cal = calendar || workingDays({ store, http });
  const hoy = await cal.hoy(now);
  if (!hoy.habil) return { ok: true, skipped: `día no hábil (${hoy.motivo})`, pendientes: items.length };
  if (horaAR(now) < FLUSH_FROM_HOUR) return { ok: true, skipped: 'antes de las 8', pendientes: items.length };
  const deadline = Date.now() + BUDGET_MS;
  const results = new Map();
  for (const item of items) {
    if (Date.now() > deadline) break;
    try { results.set(item.id, await sendOne(item, { store, environment, http })); }
    catch (error) { results.set(item.id, { ok: false, error: String(error?.message || error).slice(0, 200) }); }
  }
  // Se vuelve a leer: si entró algo mientras se mandaba, no se pierde.
  const current = await readPending(store);
  const processed = afterFlush(items.filter((item) => results.has(item.id)), results);
  const keep = [...current.filter((item) => !results.has(item.id)), ...processed];
  await writePending(store, keep, now);
  const enviados = [...results.values()].filter((r) => r.ok).length;
  const errors = [...results.entries()].filter(([, r]) => !r.ok).map(([id, r]) => `${id}: ${r.error}`);
  return { ok: errors.length === 0, enviados, quedan: keep.length, ...(errors.length ? { errors } : {}) };
}

export async function pendingNoticesCron(request, environment = process.env, http = fetch) {
  const secret = environment.CRON_SECRET;
  if (!secret || !safeEqual(request.headers?.authorization || '', `Bearer ${secret}`)) return { status: 401, body: { error: 'No autorizado.' } };
  try { return { status: 200, body: await flushPendingNotices({ store: db(environment, http), environment, http }) }; }
  catch (error) { return { status: 200, body: { ok: false, error: String(error?.message || error).slice(0, 300) } }; }
}
