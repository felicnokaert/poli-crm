import { safeEqual } from '../lib/safe-equal.mjs';
import { buildFullDailyMaintenanceUpdate } from '../src/daily-maintenance.mjs';
import { withRetry } from '../lib/retry.mjs';
import { logError } from '../lib/log.mjs';
import { runDailyBackup, cleanupOldBackups } from '../lib/backup.mjs';
import { recordCronRun } from '../lib/cron-status.mjs';
import { runWhatsAppHealthCheck } from '../lib/whatsapp-health.mjs';

// Cron interno de mantenimiento (ver docs/AUDITORIA_MADUREZ_PRODUCTO_2026-09-12.md,
// Automatización 35/100: "cero cron jobs... todo lo inteligente es manual o
// requiere que alguien tenga la pestaña abierta"). Por decisión de Felipe,
// alcance acotado a pisa propia: solo mantenimiento de datos server-side,
// nunca manda mensajes/emails a nadie afuera.
//
// Hoy el cierre de tareas vencidas (completeTasksThrough) y las 3 señales de
// negocio (leads calientes sin respuesta, cotizaciones frías, radar de
// recompra) solo corren client-side cuando alguien abre el CRM (src/App.jsx,
// src/Dashboard.jsx). Si nadie abre la app por varios días, ni las tareas
// vencidas se cierran ni las señales se calculan/guardan en ningún lado.
// Este cron aplica la misma lógica pura (buildFullDailyMaintenanceUpdate) a
// cada fila de workspace_states, server-side, todos los días, y persiste el
// resultado de las señales en `data.dailySignals`.
function authorized(request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false; // fail-safe: sin secret configurado, nunca corre.
  const authorization = request.headers.authorization || '';
  return safeEqual(authorization, `Bearer ${secret}`);
}

// Lectura simple (GET), sin efectos secundarios - segura para reintentar
// ante un 5xx pasajero o un corte de red, con el mismo criterio que
// saveWorkspaceRow.
async function fetchWorkspaceRows(environment, fetchImpl = fetch) {
  const result = await withRetry(async () => {
    let response;
    try {
      response = await fetchImpl(`${environment.SUPABASE_URL}/rest/v1/workspace_states?select=workspace_key,data`, {
        headers: { apikey: environment.SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${environment.SUPABASE_SERVICE_ROLE_KEY}` },
      });
    } catch (error) {
      return { ok: false, threw: true, error };
    }
    if (!response.ok) return { ok: false, status: response.status };
    return { ok: true, rows: await response.json() };
  });
  if (!result.ok) throw new Error(`No se pudieron leer los workspaces (status ${result.status ?? 'sin respuesta'}).`);
  return result.rows;
}

// El PATCH puede fallar por un corte de red o un 5xx pasajero de Supabase -
// eso no debería tirar todo el cron ni perder el cálculo de mantenimiento de
// ese workspace. Reintenta un par de veces con backoff acotado, pero nunca
// para errores de credenciales/validación (401/403/4xx en general): esos
// van a fallar exactamente igual en el siguiente intento.
async function saveWorkspaceRow(environment, workspaceKey, data, fetchImpl = fetch) {
  const result = await withRetry(async () => {
    let response;
    try {
      response = await fetchImpl(`${environment.SUPABASE_URL}/rest/v1/workspace_states?workspace_key=eq.${encodeURIComponent(workspaceKey)}`, {
        method: 'PATCH',
        headers: {
          apikey: environment.SUPABASE_SERVICE_ROLE_KEY,
          Authorization: `Bearer ${environment.SUPABASE_SERVICE_ROLE_KEY}`,
          'Content-Type': 'application/json',
          Prefer: 'return=minimal',
        },
        body: JSON.stringify({ data, updated_at: new Date().toISOString() }),
      });
    } catch (error) {
      // fetch rechazado (timeout, DNS, conexión cortada): sin status HTTP.
      return { ok: false, threw: true, error };
    }
    return { ok: response.ok, status: response.status };
  });
  if (!result.ok) {
    const error = new Error(`No se pudo actualizar el workspace ${workspaceKey} (status ${result.status ?? 'sin respuesta'}).`);
    error.status = result.status;
    throw error;
  }
}

export default async function handler(request, response) {
  if (!authorized(request)) return response.status(401).json({ error: 'No autorizado.' });
  const nowISO = new Date().toISOString();

  // fetchWorkspaceRows es la única parte que, si falla, realmente no deja
  // nada para procesar (no hay filas) - eso sí amerita abortar con 500.
  let rows;
  try {
    rows = await fetchWorkspaceRows(process.env);
  } catch (error) {
    logError('cron-daily-maintenance', 'failed at step "fetchWorkspaceRows"', { ranAt: nowISO }, error);
    return response.status(500).json({ error: 'Error interno al correr el mantenimiento diario.' });
  }

  // Backup diario a Storage (ver lib/backup.mjs - Datos, "no hay backup
  // automático"). Se corre antes del mantenimiento por fila a propósito: si
  // algo de lo de abajo modificara `rows` en memoria de forma inesperada, el
  // backup igual refleja lo que había ANTES de tocar nada. Un fallo acá se
  // loguea pero nunca aborta el cron - el mantenimiento diario (tareas
  // vencidas, señales, auto-tareas) es más importante que el backup de ese
  // día puntual, y mañana hay otra oportunidad de que el backup funcione.
  let backupSummary = { ok: false, filesUploaded: [], deletedFolders: [] };
  try {
    const { filesUploaded } = await runDailyBackup(process.env, rows, nowISO);
    const deletedFolders = await cleanupOldBackups(process.env, nowISO);
    backupSummary = { ok: true, filesUploaded, deletedFolders };
  } catch (error) {
    logError('cron-daily-maintenance', 'failed at step "runDailyBackup"', { ranAt: nowISO }, error);
    backupSummary = { ok: false, filesUploaded: [], deletedFolders: [], error: error.message || 'Error desconocido.' };
  }

  // A partir de acá cada fila se procesa de forma independiente: este cron
  // corre sin supervisión humana, así que un workspace con datos corruptos o
  // un PATCH que agota los reintentos de saveWorkspaceRow no debe impedir
  // que el resto de los workspaces (y sus tareas vencidas/señales/auto-tareas)
  // se procesen igual. El error de la fila que falló queda logueado con su
  // workspaceKey y reflejado en el resultado de esa fila (ok:false), no tira
  // abajo la corrida completa.
  const results = [];
  for (const row of rows) {
    const workspaceKey = row.workspace_key;
    try {
      const { changed, nextState, summary } = buildFullDailyMaintenanceUpdate(row.data || {}, nowISO);
      if (changed) {
        await saveWorkspaceRow(process.env, workspaceKey, nextState);
      }
      results.push({ workspaceKey, changed, ok: true, ...summary });
    } catch (error) {
      logError('cron-daily-maintenance', 'failed processing workspace', { workspaceKey, ranAt: nowISO }, error);
      results.push({ workspaceKey, changed: false, ok: false, error: error.message || 'Error desconocido.', retryable: !(error.status >= 400 && error.status < 500) });
    }
  }

  // 04/12: el espacio de Felipe (1 MB) dio «statement timeout» (8 s) las 3 veces a las 06:30, cuando corre también el
  // pg_cron nocturno de Contabilium. Segunda vuelta para los que fallaron, después de una pausa: suele ser carga pasajera.
  const retryKeys = results.filter((item) => !item.ok && item.retryable).map((item) => item.workspaceKey);
  if (retryKeys.length) {
    await new Promise((resolve) => setTimeout(resolve, Number(process.env.MAINTENANCE_SECOND_PASS_MS ?? 20000)));
    for (const workspaceKey of retryKeys) {
      const row = rows.find((item) => item.workspace_key === workspaceKey);
      const index = results.findIndex((item) => item.workspaceKey === workspaceKey);
      try {
        const { changed, nextState, summary } = buildFullDailyMaintenanceUpdate(row.data || {}, nowISO);
        if (changed) await saveWorkspaceRow(process.env, workspaceKey, nextState);
        results[index] = { workspaceKey, changed, ok: true, secondPass: true, ...summary };
      } catch (error) {
        logError('cron-daily-maintenance', 'failed processing workspace (second pass)', { workspaceKey, ranAt: nowISO }, error);
      }
    }
  }

  // `results` (una fila por workspace, con los mismos campos crípticos que
  // usan las funciones puras de daily-maintenance.mjs) sigue disponible para
  // debugging fino, pero nadie sin contexto del código puede leerlo de un
  // vistazo. `summary` agrega esos mismos números en un solo bloque con
  // nombres en español y una frase corta - lo que Felipe necesita para
  // confirmar "corrió, e hizo esto" sin tener que interpretar el JSON.
  const failed = results.filter((item) => !item.ok);

  // Constancia de que corrio, en una tabla que ningun navegador puede pisar
  // (el aviso del Inicio lee de ahi). No es fatal si falla: el trabajo real
  // del cron ya esta hecho.
  try {
    await recordCronRun(process.env, {
      ok: failed.length === 0,
      detail: { workspacesProcessed: results.length, workspacesFailed: failed.length, failedKeys: failed.map((item) => item.workspaceKey), backupOk: backupSummary.ok },
    }, nowISO);
  } catch (error) {
    logError('cron-daily-maintenance', 'failed at step "recordCronRun"', { ranAt: nowISO }, error);
  }

  // Chequeo de que Meta sigue entregando mensajes (aviso en Inicio). Nunca tira abajo el cron.
  let whatsappHealth = { skipped: true };
  try {
    whatsappHealth = await runWhatsAppHealthCheck(process.env);
  } catch (error) {
    logError('cron-daily-maintenance', 'failed at step "runWhatsAppHealthCheck"', { ranAt: nowISO }, error);
    whatsappHealth = { ok: false, error: error.message || 'Error desconocido.' };
  }

  const tasksClosed = results.reduce((sum, item) => sum + (item.tasksClosed || 0), 0);
  const autoFollowupTasksCreated = results.reduce((sum, item) => sum + (item.autoFollowupTasksCreated || 0), 0);
  const hotLeadsCount = results.reduce((sum, item) => sum + (item.hotLeadsCount || 0), 0);
  const coldQuotesCount = results.reduce((sum, item) => sum + (item.coldQuotesCount || 0), 0);
  const repurchaseCount = results.reduce((sum, item) => sum + (item.repurchaseCount || 0), 0);
  return response.status(200).json({
    ok: failed.length === 0,
    ranAt: nowISO,
    workspacesProcessed: results.length,
    workspacesUpdated: results.filter((item) => item.changed).length,
    workspacesFailed: failed.length,
    whatsappHealth: { ok: whatsappHealth.ok ?? null, problems: whatsappHealth.problems || [] },
    tasksClosed,
    summary: {
      descripcion: `Se cerraron ${tasksClosed} tarea(s) vencida(s) y se crearon ${autoFollowupTasksCreated} tarea(s) automática(s) de seguimiento en ${results.length} workspace(s)${failed.length ? `, ${failed.length} con error` : ''}.`,
      tareasVencidasCerradas: tasksClosed,
      tareasAutomaticasCreadas: autoFollowupTasksCreated,
      señales: {
        leadsCalientesSinResponder: hotLeadsCount,
        cotizacionesFrias: coldQuotesCount,
        radarDeRecompra: repurchaseCount,
      },
      backup: backupSummary.ok
        ? `Backup de hoy subido (${backupSummary.filesUploaded.length} tablas)${backupSummary.deletedFolders.length ? `, se borraron ${backupSummary.deletedFolders.length} backup(s) vencido(s)` : ''}.`
        : `El backup de hoy falló: ${backupSummary.error || 'error desconocido'}.`,
    },
    backup: backupSummary,
    results,
  });
}
