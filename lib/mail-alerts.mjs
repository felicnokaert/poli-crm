// Avisos por mail, lado del servidor (5/12). La lista de avisos y las reglas están en src/mail-alerts.mjs (la comparte la
// pantalla). Acá: leer la config de crm_system_status key 'mail-alerts', recipientsFor() para cada envío automático y las
// ops 'mail-alerts' (ver) y 'mail-alerts-save' (guardar, solo administradores) de la action 'automation-pause'.
import { MAIL_ALERTS, MAIL_ALERTS_KEY, alertsView, cleanStored, resolveRecipients, validateConfig } from '../src/mail-alerts.mjs';

export { MAIL_ALERTS_KEY };

/** Lo guardado (limpio). Si no se puede leer, {} = todo como siempre. */
export async function readMailAlerts(store) {
  try {
    const rows = await store.select(`crm_system_status?select=detail&key=eq.${MAIL_ALERTS_KEY}`);
    return cleanStored(rows?.[0]?.detail || {});
  } catch { return {}; }
}

/**
 * A quién va un aviso. fallback = los destinatarios que usaba ese envío antes (texto o lista); fallbackActivo = si
 * estaba prendido antes (Fichero). Devuelve { activo, para: [mails], to: 'a,b', configurado }.
 */
export async function recipientsFor(tipo, store, { fallback, fallbackActivo } = {}) {
  const resolved = resolveRecipients(tipo, await readMailAlerts(store), { fallback, fallbackActivo });
  return { ...resolved, to: resolved.para.join(',') };
}

/** Lo que usaba cada envío antes de esta config (para mostrar «por defecto» en la pantalla). */
export async function currentDefaults(store, environment = process.env) {
  const defaults = {};
  for (const alert of MAIL_ALERTS) if (alert.env && environment[alert.env]) defaults[alert.id] = { fallback: environment[alert.env] };
  try {
    const [row] = await store.select('crm_system_status?select=detail&key=eq.fichero-reglas');
    if (row?.detail && row.detail.mailPara != null) defaults.fichero = { fallback: row.detail.mailPara, fallbackActivo: row.detail.mailActivo !== false };
  } catch { /* sin reglas: el de siempre */ }
  return defaults;
}

/** ops 'mail-alerts' y 'mail-alerts-save'. caller ya autenticado y administrador. */
export async function mailAlertsOp(request, caller, store, environment = process.env, now = new Date()) {
  const op = request.body?.op;
  if (op === 'mail-alerts-save') {
    const { config, error } = validateConfig(request.body?.config);
    if (error) return { status: 400, body: { error } };
    const at = now.toISOString();
    const current = await readMailAlerts(store);
    const detail = { ...current };
    for (const [id, value] of Object.entries(config)) detail[id] = { ...value, por: caller.email, at };
    // «Volver a lo de siempre»: se borra la config de ese aviso.
    for (const id of Array.isArray(request.body?.reset) ? request.body.reset : []) if (MAIL_ALERTS.some((alert) => alert.id === id)) delete detail[id];
    await store.upsert('crm_system_status', [{ key: MAIL_ALERTS_KEY, ok: true, last_run_at: at, detail }]);
    return { status: 200, body: { ok: true, alerts: alertsView(detail, await currentDefaults(store, environment)) } };
  }
  return { status: 200, body: { ok: true, alerts: alertsView(await readMailAlerts(store), await currentDefaults(store, environment)) } };
}
