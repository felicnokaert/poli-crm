// Medición del consumo de Vercel (9/12; lógica pura en src/vercel-usage.mjs). Cada pedido a /api/admin-users mide el CPU
// del proceso (process.cpuUsage) y el tiempo de reloj. Para no gastar más CPU de la que se mide:
//  - los crons escriben UNA vez por corrida (leen la fila, suman y la guardan), y de paso vuelcan lo acumulado;
//  - los pedidos de la pantalla se suman en memoria y se escriben recién cuando juntan 50 (al empezar el pedido siguiente)
//    o en el próximo cron que corra en la misma instancia. Si Vercel apaga la instancia antes, eso se pierde (subestima).
import { addUsage, isNonUrgentCron, routeOf, shouldBrake, usageSummary, calibrationFactor, dayText, VERCEL_USAGE_KEY, BRAKE_PCT } from '../src/vercel-usage.mjs';

export const FLUSH_EVERY = 50;
const MAX_BUFFER_ROUTES = 60;
const buffer = new Map();
let bufferedCalls = 0;

export function usageStart() {
  return { cpu: typeof process?.cpuUsage === 'function' ? process.cpuUsage() : null, wall: Date.now() };
}

export function usageElapsed(start) {
  const wall = Math.max(0, Date.now() - start.wall);
  let cpu = 0;
  if (start.cpu && typeof process?.cpuUsage === 'function') {
    const diff = process.cpuUsage(start.cpu);
    cpu = (diff.user + diff.system) / 1000;
  }
  return { cpu_ms: cpu, wall_ms: wall, llamadas: 1 };
}

export function bufferUsage(route, measured) {
  if (!buffer.has(route) && buffer.size >= MAX_BUFFER_ROUTES) route = 'otras';
  const row = buffer.get(route) || { cpu_ms: 0, wall_ms: 0, llamadas: 0 };
  row.cpu_ms += measured.cpu_ms; row.wall_ms += measured.wall_ms; row.llamadas += measured.llamadas || 1;
  buffer.set(route, row);
  bufferedCalls += measured.llamadas || 1;
}

export const pendingCalls = () => bufferedCalls;
export function takeBuffer() {
  const out = Object.fromEntries(buffer);
  buffer.clear();
  bufferedCalls = 0;
  return out;
}
export const __resetForTests = () => takeBuffer();

export async function readUsage(store) {
  const rows = await store.select(`crm_system_status?select=detail&key=eq.${VERCEL_USAGE_KEY}`);
  return rows?.[0]?.detail || null;
}

function mergeEntries(a, b) {
  const out = { ...a };
  for (const [route, row] of Object.entries(b)) {
    const prev = out[route] || { cpu_ms: 0, wall_ms: 0, llamadas: 0 };
    out[route] = { cpu_ms: prev.cpu_ms + row.cpu_ms, wall_ms: prev.wall_ms + row.wall_ms, llamadas: prev.llamadas + row.llamadas };
  }
  return out;
}

/** Suma lo acumulado en memoria (y `extra`) a la fila del mes. Un fallo nunca tira abajo el pedido. */
export async function flushUsage(store, extra = {}, now = Date.now()) {
  const entries = mergeEntries(takeBuffer(), extra);
  if (!Object.keys(entries).length) return null;
  try {
    const detail = addUsage(await readUsage(store), entries, now);
    const summary = usageSummary(detail, now);
    const at = new Date(now).toISOString();
    await store.upsert('crm_system_status', [{ key: VERCEL_USAGE_KEY, ok: summary.level !== 'freno', last_run_at: at, updated_at: at, detail }]);
    return detail;
  } catch {
    return null;
  }
}

/** Antes de correr un cron: ¿hay que frenarlo por consumo? Solo lee la fila para los crons no urgentes. */
export async function brakeFor(store, cronName, now = Date.now()) {
  if (!isNonUrgentCron(cronName)) return null;
  let detail = null;
  try { detail = await readUsage(store); } catch { return null; }
  if (!shouldBrake(detail, cronName, now)) return null;
  const summary = usageSummary(detail, now);
  const until = dayText(summary.resumeAt);
  return { pct: summary.pct, text: `frenado por consumo de Vercel (${Math.round(summary.pct)} % estimado, tope ${BRAKE_PCT} %) hasta el ${until}` };
}

/** Engancha la medición a la respuesta de un pedido de la pantalla (se anota al terminar, sin escribir en la base). */
export function trackResponse(request, response, start) {
  const route = routeOf(request?.query || {}, request?.body || {});
  const end = typeof response?.end === 'function' ? response.end.bind(response) : null;
  if (!end) return;
  let done = false;
  response.end = (...args) => {
    if (!done) { done = true; bufferUsage(route, usageElapsed(start)); }
    return end(...args);
  };
}

// action 'vercel-uso' (solo administradores): calibrar con el % que muestra vercel.com → Usage.
export async function vercelUsageAdmin(request, environment, http, { authenticate, isAdmin, store }) {
  const caller = await authenticate(request, environment, http);
  if (!caller?.id) return { status: 401, body: { error: 'Sesión no autorizada.' } };
  if (!isAdmin(caller.email)) return { status: 403, body: { error: 'Solo un administrador.' } };
  const op = request.body?.op || 'status';
  try {
    if (op === 'status') {
      await flushUsage(store);
      const detail = await readUsage(store);
      return { status: 200, body: { ok: true, detail, summary: usageSummary(detail) } };
    }
    if (op === 'calibrar') {
      await flushUsage(store);
      const detail = await readUsage(store);
      const reset = request.body?.reset === true;
      const factor = reset ? null : calibrationFactor(detail, request.body?.pct);
      if (!reset && !factor) return { status: 400, body: { error: 'Escribí el % que dice Vercel (por ejemplo 90). Con muy poco medido todavía no se puede calibrar.' } };
      const next = { ...(detail || addUsage(null, {})) };
      if (reset) { delete next.factor; delete next.calibrado; } else { next.factor = factor; next.calibrado = { pct: Number(String(request.body.pct).replace(',', '.')), by: caller.email, at: new Date().toISOString() }; }
      const at = new Date().toISOString();
      await store.upsert('crm_system_status', [{ key: VERCEL_USAGE_KEY, ok: true, last_run_at: at, updated_at: at, detail: next }]);
      return { status: 200, body: { ok: true, detail: next, summary: usageSummary(next) } };
    }
    return { status: 400, body: { error: 'Operación desconocida.' } };
  } catch (error) {
    return { status: 502, body: { error: String(error?.message || error).slice(0, 200) } };
  }
}
