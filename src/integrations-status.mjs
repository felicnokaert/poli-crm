// Estado de las actualizaciones automáticas de cada día (23/10). Lo escribe el servidor en crm_system_status
// (lib/integration-crons.mjs, key integration:<nombre>; el mantenimiento usa 'daily-maintenance').
// Horarios en hora argentina (vercel.json está en UTC: 09:30 UTC = 06:30 AR).
export const INTEGRATIONS = [
  { key: 'daily-maintenance', name: 'Mantenimiento (tareas automáticas y respaldo)', when: '03:00' },
  { key: 'integration:mercadolibre-1', name: 'Mercado Libre: publicaciones, preguntas, visitas y calidad (1.ª cuenta)', when: '06:30' },
  { key: 'integration:mercadolibre-2', name: 'Mercado Libre: publicaciones, preguntas, visitas y calidad (2.ª cuenta)', when: '06:35' },
  { key: 'integration:mercadolibre-3', name: 'Mercado Libre: publicaciones, preguntas, visitas y calidad (3.ª cuenta)', when: '06:45' },
  { key: 'integration:mercadolibre-4', name: 'Mercado Libre: publicaciones, preguntas, visitas y calidad (4.ª cuenta)', when: '07:15' },
  { key: 'integration:mercadolibre-5', name: 'Mercado Libre: publicaciones, preguntas, visitas y calidad (5.ª cuenta)', when: '07:20' },
  { key: 'integration:mercadolibre-6', name: 'Mercado Libre: publicaciones, preguntas, visitas y calidad (6.ª cuenta)', when: '07:40' },
  { key: 'integration:mercadolibre-ventas-1', name: 'Mercado Libre: resumen de ventas (1.ª cuenta)', when: '06:40' },
  { key: 'integration:mercadolibre-ventas-2', name: 'Mercado Libre: resumen de ventas (2.ª cuenta)', when: '06:50' },
  { key: 'integration:mercadolibre-ventas-3', name: 'Mercado Libre: resumen de ventas (3.ª cuenta)', when: '08:00' },
  { key: 'integration:mercadolibre-ventas-4', name: 'Mercado Libre: resumen de ventas (4.ª cuenta)', when: '07:45' },
  { key: 'integration:mercadolibre-ventas-5', name: 'Mercado Libre: resumen de ventas (5.ª cuenta)', when: '07:50' },
  { key: 'integration:mercadolibre-ventas-6', name: 'Mercado Libre: resumen de ventas (6.ª cuenta)', when: '08:05' },
  { key: 'integration:contabilium', name: 'Contabilium: comprobantes y fichas de clientes', when: '07:00' },
  { key: 'integration:contabilium-ml-1', name: 'Contabilium: facturas de Mercado Libre (12 meses, una vuelta)', when: '00:05' },
  { key: 'integration:contabilium-renglones-1', name: 'Contabilium: renglones de las ventas (ranking de productos)', when: '01:25' },
  { key: 'integration:contabilium-stock-1', name: 'Contabilium: stock por depósito (mañana)', when: '08:25' },
  { key: 'integration:contabilium-stock-2', name: 'Contabilium: stock por depósito (mediodía)', when: '12:25' },
  { key: 'integration:contabilium-stock-3', name: 'Contabilium: stock por depósito (tarde)', when: '16:25' },
  { key: 'integration:devoluciones-1', name: 'Devoluciones de ML a revisar: aviso por mail (mañana, lun a sáb)', when: '10:05', staleHours: 56 },
  { key: 'integration:devoluciones-2', name: 'Devoluciones de ML a revisar: aviso por mail (tarde, lun a vie)', when: '14:05', staleHours: 80 },
  { key: 'integration:devoluciones-3', name: 'Devoluciones de ML a revisar: aviso por mail (cierre, lun a vie)', when: '17:05', staleHours: 80 },
  { key: 'integration:shopify', name: 'Shopify: productos y pedidos', when: '07:30' },
  { key: 'integration:alertas', name: 'Alertas de Qué atender hoy', when: '08:45' },
  { key: 'integration:agentes-tesorero', name: 'Mesa de agentes: control de cierre del Tesorero', when: '07:35' },
  { key: 'integration:mercadolibre-publicidad', name: 'Mercado Libre: inversión en Publicidad (TACoS)', when: '08:30' },
  { key: 'integration:mercadolibre-mercado', name: 'Mercado Libre: competencia por catálogo y tendencias', when: '08:15' },
  // 5/12 (QA): las que faltaban. staleHours = cada cuánto tiene que correr como mínimo (los fines de semana no corren algunas).
  { key: 'integration:fichero', name: 'Fichero: copia de la planilla (cada 5 min, lun a sáb) y mail del día (solo días hábiles)', when: 'cada 5 min', staleHours: 40 },
  { key: 'integration:ml-reclamos', name: 'Mercado Libre: reclamos y devoluciones', when: '18:00', staleHours: 30 },
  { key: 'integration:ml-reclamos-mensajes', name: 'Mercado Libre: mensajes de los reclamos', when: '20:30', staleHours: 30 },
  { key: 'integration:contabilium-reciente', name: 'Contabilium: lo de hoy y saldos (cada 2 min, lun a sáb)', when: 'cada 2 min', staleHours: 40 },
  // 6/12: es una PRUEBA de rutas que se corre a mano (Datos → Contabilium), no tiene reloj: no avisa por días sin correr.
  { key: 'integration:contabilium-cuentas', name: 'Contabilium: prueba de cuentas corrientes (a mano)', when: 'a mano', staleHours: 24 * 365 },
  { key: 'integration:contabilium-costos-1', name: 'Contabilium: costos de productos', when: '04:30', staleHours: 30 },
  { key: 'integration:mercadolibre-arreglos', name: 'Mercado Libre: arreglos nocturnos (descripciones y fotos, si están prendidos)', when: '02:40', staleHours: 30 },
  { key: 'integration:mercadolibre-clips-1', name: 'Mercado Libre: clips (revisión de madrugada)', when: '00:05', staleHours: 30 },
  { key: 'integration:gmail-envios', name: 'Gmail: envíos automáticos aprobados (lun a vie)', when: '09:40', staleHours: 80 },
  { key: 'integration:trello-plan', name: 'Trello: plan del día (días hábiles)', when: '08:55', staleHours: 100 },
  { key: 'integration:mercado-financiero', name: 'Mercado financiero: fondos (CAFCI), tasas del BCRA y dólar (lun a vie)', when: '10:33', staleHours: 80 },
  { key: 'integration:examen-1', name: 'Asistente: examen diario', when: '09:05', staleHours: 30 },
];
// Vercel puede correr un cron hasta una hora tarde: se da por vencido a las 26 h.
const STALE_HOURS = 26;
// Si quedó "corriendo" más de 5 minutos, Vercel la cortó (límite de 60 s).
const CUT_MINUTES = 5;

export function integrationsStatus(rows = [], { now = Date.now() } = {}) {
  const byKey = new Map(rows.map((row) => [row.key, row]));
  return INTEGRATIONS.map((integration) => {
    const row = byKey.get(integration.key);
    if (!row?.last_run_at) return { ...integration, state: 'never', label: 'Todavía no corrió', problems: [] };
    const at = Date.parse(row.last_run_at);
    const hours = (now - at) / 3600000;
    const detail = row.detail || {};
    const problems = Array.isArray(detail.problems) ? detail.problems.filter(Boolean) : [];
    const base = { ...integration, at: row.last_run_at, hours, seconds: detail.seconds ?? null, problems, skipped: detail.skipped || null };
    if (detail.running) {
      return (now - at) / 60000 > CUT_MINUTES
        ? { ...base, state: 'cut', label: 'Se cortó a mitad (pasó el minuto que da Vercel)' }
        : { ...base, state: 'running', label: 'Corriendo ahora' };
    }
    // 9/12: frenada a propósito por el consumo de Vercel (no es una falla; vuelve el día 1).
    if (detail.braked) return { ...base, state: 'braked', label: 'Frenada por consumo de Vercel (vuelve el día 1)' };
    if (hours > (integration.staleHours || STALE_HOURS)) return { ...base, state: 'stale', label: `No corre hace ${Math.round(hours / 24) || 1} día(s)` };
    if (row.ok === false) return { ...base, state: 'failed', label: 'Falló' };
    if (base.skipped) return { ...base, state: 'skipped', label: `No corrió: ${base.skipped}` };
    return { ...base, state: problems.length ? 'partial' : 'ok', label: problems.length ? 'Anduvo, con avisos' : 'Anduvo bien' };
  });
}

// 11/12 (Felipe: «subieron de 19 a 26 las conexiones con problema»): eran tareas DADAS DE BAJA cuyo último registro
// sigue en crm_system_status (entrenamiento-3…16 → hoy entrenamiento-a/-b; clips-4…10 → hoy clips-1…3; la Mesa de
// Administración, fusionada el 5/12) y tareas que solo se corren A MANO. No son problemas: no se cuentan.
const RETIRED = [/^integration:entrenamiento-(?:[3-9]|1[0-6])$/, /^integration:mercadolibre-clips-(?:[4-9]|10)$/, /^integration:mesa-chica-administracion$/];
const MANUAL = new Set(['integration:mercadolibre', 'integration:contabilium-cuentas', 'integration:contabilium-api-probe']);
export const isRetiredIntegration = (key = '') => RETIRED.some((re) => re.test(key));
export const isManualIntegration = (key = '') => MANUAL.has(key);

/** Las filas que cuentan para «conexiones con problema» (Mesa y métricas): sin las dadas de baja ni las manuales. */
export function liveIntegrationRows(rows = []) {
  return (rows || []).filter((row) => row && !isRetiredIntegration(row.key) && !isManualIntegration(row.key));
}

/** ¿Esta fila tiene un problema de verdad? Corriendo hace menos de 5 min no es problema; usa el plazo propio si lo tiene. */
export function integrationRowProblem(row, now = Date.now()) {
  const at = Date.parse(row?.last_run_at || '') || 0;
  if (!at) return 'nunca corrió';
  const known = INTEGRATIONS.find((entry) => entry.key === row.key);
  if (row.detail?.running) return (now - at) / 60000 > CUT_MINUTES ? 'quedó corriendo (se cortó)' : '';
  if (row.detail?.braked) return '';
  if ((now - at) / 3600000 > (known?.staleHours || STALE_HOURS)) return 'no corre hace más de 26 h';
  if (row.ok === false) return 'falló';
  return '';
}

// Lo que hay que mirar (para el aviso de Inicio): falló, se cortó o no corre. "Nunca corrió" se ve solo en Datos
// (recién publicada, la constancia aparece después de la primera mañana).
export const needsAttention = (list = []) => list.filter((entry) => ['failed', 'cut', 'stale', 'skipped'].includes(entry.state));
