// Consumo de Vercel (9/12). El plan gratis (Hobby) da 4 h por mes de «Fluid Active CPU»; al 100 % Vercel PAUSA la app.
// Vercel no da el número por API en el plan gratis (GET /v1/billing/charges responde 404 «costs_not_found»), así que la
// app lo ESTIMA: cada pedido a /api/admin-users mide el CPU que usó el proceso (process.cpuUsage, no el tiempo de reloj:
// esperar a Contabilium o a Mercado Libre no cuenta como CPU activo) y lo suma por ruta en crm_system_status key
// 'vercel-uso'. No cuenta el arranque en frío ni las otras funciones (webhook de WhatsApp, prospección, mantenimiento):
// por eso se puede «calibrar» con el % que muestra vercel.com → Usage (factor = real ÷ estimado).
// Lógica pura: la usan el servidor (lib/vercel-usage.mjs), la tarjeta de Conexiones y las alertas.

export const VERCEL_USAGE_KEY = 'vercel-uso';
export const MONTHLY_CPU_MS = 4 * 3600 * 1000;
export const WARN_PCT = 70;
export const BRAKE_PCT = 85;

// Crons que pueden esperar al mes que viene (Felipe 9/12). El resto (Contabilium, fichero, alertas, tiempo real,
// Gmail, aviso de deudas, Mercado Libre por cuenta) sigue corriendo aunque se pase.
const NON_URGENT = [/^mercadolibre-mercado$/, /^mesa-chica-/, /^entrenamiento-/, /^examen-/, /^mercadolibre-clips-/];
export const isNonUrgentCron = (name) => NON_URGENT.some((re) => re.test(String(name || '')));

/** Mes de facturación (calendario, UTC), p. ej. '2026-12'. */
export const monthOf = (now = Date.now()) => new Date(now).toISOString().slice(0, 7);

/** Primer día del mes siguiente (cuando se levanta el freno). */
export function nextMonthStart(now = Date.now()) {
  const date = new Date(now);
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1);
}

/** Nombre corto de la ruta de un pedido a /api/admin-users (para el top 5). */
export function routeOf(query = {}, body = {}) {
  if (query.cron) return `cron:${query.cron}`;
  for (const key of ['etiquetas', 'entregas', 'mastin']) if (query[key]) return `${key}:${String(query[key]).split('/')[0]}`;
  for (const key of ['gmail', 'carga', 'dolar', 'feriados', 'app-firma-publica']) if (query[key]) return key;
  if (body && typeof body === 'object' && body.action) return `action:${String(body.action).slice(0, 40)}`;
  return 'otro';
}

const blank = (month) => ({ mes: month, cpu_ms: 0, wall_ms: 0, llamadas: 0, rutas: {} });

/** El estado guardado, limpio y del mes pedido (si es de otro mes arranca en cero, pero conserva la calibración). */
export function normalizeUsage(detail, now = Date.now()) {
  const month = monthOf(now);
  const base = blank(month);
  const factor = Number(detail?.factor);
  if (factor > 0 && factor < 50) { base.factor = factor; base.calibrado = detail.calibrado || null; }
  if (!detail || detail.mes !== month) return base;
  base.cpu_ms = Math.max(0, Number(detail.cpu_ms) || 0);
  base.wall_ms = Math.max(0, Number(detail.wall_ms) || 0);
  base.llamadas = Math.max(0, Number(detail.llamadas) || 0);
  for (const [route, entry] of Object.entries(detail.rutas || {})) {
    base.rutas[route] = { cpu_ms: Math.max(0, Number(entry?.cpu_ms) || 0), wall_ms: Math.max(0, Number(entry?.wall_ms) || 0), llamadas: Math.max(0, Number(entry?.llamadas) || 0) };
  }
  return base;
}

const MAX_ROUTES = 120;

/** Suma mediciones { ruta: { cpu_ms, wall_ms, llamadas } } al estado del mes. */
export function addUsage(detail, entries = {}, now = Date.now()) {
  const state = normalizeUsage(detail, now);
  for (const [route, entry] of Object.entries(entries)) {
    const cpu = Math.max(0, Number(entry?.cpu_ms) || 0);
    const wall = Math.max(0, Number(entry?.wall_ms) || 0);
    const calls = Math.max(0, Number(entry?.llamadas) || 0);
    state.cpu_ms += cpu; state.wall_ms += wall; state.llamadas += calls;
    const row = state.rutas[route] || (state.rutas[route] = { cpu_ms: 0, wall_ms: 0, llamadas: 0 });
    row.cpu_ms += cpu; row.wall_ms += wall; row.llamadas += calls;
  }
  const names = Object.keys(state.rutas);
  if (names.length > MAX_ROUTES) {
    // Las más chicas se juntan en «otras» para que la fila no crezca sin fin.
    const sorted = names.sort((a, b) => state.rutas[b].cpu_ms - state.rutas[a].cpu_ms);
    const other = state.rutas.otras || { cpu_ms: 0, wall_ms: 0, llamadas: 0 };
    for (const name of sorted.slice(MAX_ROUTES - 1)) {
      if (name === 'otras') continue;
      other.cpu_ms += state.rutas[name].cpu_ms; other.wall_ms += state.rutas[name].wall_ms; other.llamadas += state.rutas[name].llamadas;
      delete state.rutas[name];
    }
    state.rutas.otras = other;
  }
  for (const key of ['cpu_ms', 'wall_ms']) state[key] = Math.round(state[key]);
  for (const row of Object.values(state.rutas)) { row.cpu_ms = Math.round(row.cpu_ms); row.wall_ms = Math.round(row.wall_ms); }
  return state;
}

/** Resumen para la tarjeta, las alertas y el freno. */
export function usageSummary(detail, now = Date.now()) {
  const state = normalizeUsage(detail, now);
  const factor = state.factor || 1;
  const cpuMs = state.cpu_ms * factor;
  const pct = (cpuMs / MONTHLY_CPU_MS) * 100;
  const start = Date.parse(`${state.mes}-01T00:00:00Z`);
  const end = nextMonthStart(now);
  const elapsed = Math.min(1, Math.max(0, (now - start) / (end - start)));
  // La proyección recién sirve pasado el primer día del mes.
  const projectedPct = elapsed > 1 / 31 ? pct / elapsed : null;
  const level = pct >= BRAKE_PCT ? 'freno' : pct >= WARN_PCT ? 'aviso' : 'ok';
  const top = Object.entries(state.rutas)
    .map(([route, row]) => ({ route, cpu_ms: row.cpu_ms * factor, llamadas: row.llamadas, pct: (row.cpu_ms * factor / MONTHLY_CPU_MS) * 100, share: state.cpu_ms ? row.cpu_ms / state.cpu_ms : 0 }))
    .sort((a, b) => b.cpu_ms - a.cpu_ms)
    .slice(0, 5);
  return {
    mes: state.mes, hours: cpuMs / 3600000, pct, projectedPct, level, llamadas: state.llamadas,
    wallHours: state.wall_ms / 3600000, factor, calibrado: state.calibrado || null, top, resumeAt: end,
  };
}

/** ¿Este cron no corre por consumo? Solo los no urgentes y solo con el mes por encima del 85 %. */
export function shouldBrake(detail, cronName, now = Date.now()) {
  if (!isNonUrgentCron(cronName)) return false;
  return usageSummary(detail, now).level === 'freno';
}

/** Factor de calibración a partir del % que dice Vercel (Usage → Fluid Active CPU) y lo que mide la app. */
export function calibrationFactor(detail, realPct, now = Date.now()) {
  const state = normalizeUsage(detail, now);
  const value = Number(String(realPct).replace(',', '.'));
  if (!(value > 0 && value <= 200)) return null;
  const rawPct = (state.cpu_ms / MONTHLY_CPU_MS) * 100;
  if (rawPct < 0.5) return null; // con tan poco medido el factor sería ruido
  const factor = value / rawPct;
  return factor > 0.05 && factor < 50 ? Math.round(factor * 100) / 100 : null;
}

const pctText = (value) => `${Math.round(value)} %`;
export const dayText = (ms) => { const date = new Date(ms); return `${String(date.getUTCDate()).padStart(2, '0')}/${String(date.getUTCMonth() + 1).padStart(2, '0')}`; };

/** Alerta para crm_alerts (tipo 'vercel-consumo'), a partir de las filas de crm_system_status. */
export function vercelUsageAlerts(statusRows = [], now = Date.now()) {
  const row = statusRows.find((entry) => entry?.key === VERCEL_USAGE_KEY);
  if (!row?.detail) return [];
  const summary = usageSummary(row.detail, now);
  if (summary.level === 'ok') return [];
  const brake = summary.level === 'freno';
  return [{
    type: 'vercel-consumo', entity_id: summary.mes, source: 'sistema', severity: brake ? 'alta' : 'media',
    title: brake
      ? `Vercel: ${pctText(summary.pct)} del CPU gratis del mes (estimado). Lo no urgente queda frenado hasta el ${dayText(summary.resumeAt)}`
      : `Vercel: ${pctText(summary.pct)} del CPU gratis del mes (estimado)`,
    detail: `Al 100 % Vercel pausa la app. ${brake ? 'Competencia y tendencias de ML, mesa chica, entrenamiento, examen y clips no corren hasta el día 1.' : `Al ${BRAKE_PCT} % se frenan solos competencia y tendencias de ML, mesa chica, entrenamiento, examen y clips.`} El número real está en vercel.com → Usage.`,
    link: { view: 'settings', section: 'conexiones' },
  }];
}
