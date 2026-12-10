// Avisos por mail (5/12, Felipe: «que se pueda configurar quiénes quieren las alertas y a qué mails van, uno o varios»).
// Un solo registro de los mails automáticos que manda la app desde info@ y a quién van. La config se guarda en
// crm_system_status key 'mail-alerts' → detail { [tipo]: { activo, para: [mails] } } (sin migración).
// Si un aviso no tiene config, manda como siempre (los destinatarios de antes son el valor por defecto).
// Lo usan el servidor (lib/mail-alerts.mjs) y la pantalla (src/MailAlerts.jsx). Puro, sin red.

export const MAIL_ALERTS_KEY = 'mail-alerts';
export const MAIL_DOMAIN = 'grupopoliplast.com.ar';
export const MAX_RECIPIENTS = 10;
// 5/12 (Felipe): regla de días hábiles (lib/working-day.mjs). Se muestra en «Avisos por mail».
export const REGLA_DIAS_HABILES = 'No sale nada sábados, domingos ni feriados; lo urgente sale el próximo día hábil a las 8.';

// para = destinatarios de siempre (los que se usan si nadie cambió nada); env = variable de Vercel que los reemplazaba.
export const MAIL_ALERTS = [
  { id: 'fichero', name: 'Reporte semanal del Fichero', description: 'Quién llegó tarde, faltas, almuerzos largos, lo que falta marcar y horas extra de la semana. El viernes a las 16:30 (o el último día hábil de la semana), con esa semana de lunes a viernes (RRHH → Fichero).', para: ['diegoraul@grupopoliplast.com.ar'], activo: true },
  { id: 'logistica', name: 'Logística (cortes, reportes y alertas)', description: 'Cortes de 8/10/12, reporte diario, resúmenes y avisos de cambios que manda la app de conteo.', para: ['diegoraul@grupopoliplast.com.ar'], env: 'LOGISTICA_MAIL_PARA', activo: true },
  { id: 'devoluciones', name: 'Devoluciones para revisar', description: 'Devoluciones de Mercado Libre que Logística marcó «revisar».', para: ['yuliani@grupopoliplast.com.ar', 'brenda@grupopoliplast.com.ar'], env: 'DEVOLUCIONES_AVISO_TO', activo: true },
  { id: 'shopify-pedidos', name: 'Pedido nuevo de Shopify', description: 'Un mail por cada pedido que entra a la tienda (si entra un sábado, domingo o feriado, sale el próximo día hábil a las 8).', para: ['brenda@grupopoliplast.com.ar', 'info@grupopoliplast.com.ar'], env: 'SHOPIFY_AVISO_TO', activo: true },
  { id: 'cierre-mostrador', name: 'Rendición de caja Mostrador MdP', description: 'Al guardar el cierre de las cajas del Mostrador (o a las 17:30 si nadie lo guardó): billetes, saldo del sistema por caja y diferencia, con el Excel adjunto. Días hábiles, una vez por día.', para: ['juan@grupopoliplast.com.ar', 'david@grupopoliplast.com.ar', 'karen@grupopoliplast.com.ar'], activo: true, prueba: true },
  { id: 'tenencias-semanal', name: 'Informes de tesorería de los lunes', description: 'Tenencias y cheques por vencimiento, saldos P8 (Poliocho / Promo) y saldo de MAS TIN (Benosilio y SRL). El lunes a la mañana o, si es feriado, el primer día hábil de la semana. Se ven también en Gerencia → Administración → Tesorería.', para: ['felipe@grupopoliplast.com.ar', 'juan@grupopoliplast.com.ar'], activo: true },
  { id: 'mesa-ceo', name: 'Reunión del CEO (Mesa de agentes)', description: 'Todos los días hábiles a las 8:50: las 5 prioridades del día con su responsable, las preguntas para vos, las decisiones, dónde no coinciden las áreas, qué automatizaciones conviene usar y las ideas nuevas.', para: ['felipe@grupopoliplast.com.ar'], activo: true },
  { id: 'deudas-copia', name: 'Copia del aviso de deudas', description: 'El aviso quincenal de deudas va a cada comercial; acá se elige quién recibe una copia (administración).', para: [], activo: false },
];

export const alertById = (id) => MAIL_ALERTS.find((alert) => alert.id === id) || null;

const MAIL = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/;

/** Parte una lista de mails (texto con comas/espacios o array), en minúsculas, sin repetidos ni inválidos. */
export function splitMails(value) {
  const list = Array.isArray(value) ? value : String(value ?? '').split(/[,;\s]+/);
  return [...new Set(list.map((item) => String(item ?? '').trim().toLowerCase()).filter((item) => MAIL.test(item)))];
}

/** ¿Se puede elegir este mail en la pantalla? Solo casillas de la empresa. */
export const isCompanyMail = (email) => MAIL.test(String(email || '').toLowerCase()) && String(email).toLowerCase().endsWith(`@${MAIL_DOMAIN}`);

/** Valida lo que manda la pantalla. Devuelve { config } o { error }. */
export function validateConfig(raw = {}) {
  const config = {};
  const input = raw && typeof raw === 'object' ? raw : {};
  for (const [id, value] of Object.entries(input)) {
    const alert = alertById(id);
    if (!alert) return { error: `Aviso desconocido: ${id}` };
    const original = Array.isArray(value?.para) ? value.para.map((item) => String(item ?? '').trim().toLowerCase()).filter(Boolean) : [];
    const bad = original.filter((email) => !isCompanyMail(email));
    if (bad.length) return { error: `Mail no válido (solo @${MAIL_DOMAIN}): ${bad.join(', ')}` };
    const para = [...new Set(original)];
    if (para.length > MAX_RECIPIENTS) return { error: `«${alert.name}»: como mucho ${MAX_RECIPIENTS} destinatarios.` };
    const activo = value?.activo === true;
    if (activo && !para.length) return { error: `«${alert.name}» está prendido sin nadie a quien mandarlo.` };
    config[id] = { activo, para };
  }
  return { config };
}

/** Limpia lo guardado (lo que no se entiende se ignora y queda el valor de siempre). */
export function cleanStored(detail = {}) {
  const out = {};
  if (!detail || typeof detail !== 'object') return out;
  for (const alert of MAIL_ALERTS) {
    const value = detail[alert.id];
    if (!value || typeof value !== 'object' || !Array.isArray(value.para)) continue;
    out[alert.id] = { activo: value.activo === true, para: splitMails(value.para).slice(0, MAX_RECIPIENTS), por: String(value.por || ''), at: String(value.at || '') };
  }
  return out;
}

/**
 * Destinatarios de un aviso: lo configurado manda; si no hay config, el valor de siempre (fallback: lo que usaba ese envío
 * antes, p. ej. la variable de Vercel o mailPara del Fichero). Devuelve { activo, para: [mails], configurado }.
 */
export function resolveRecipients(id, stored = {}, { fallback, fallbackActivo } = {}) {
  const alert = alertById(id);
  const config = cleanStored(stored)[id];
  if (config) return { activo: config.activo && config.para.length > 0, para: config.para, configurado: true };
  const para = fallback != null ? splitMails(fallback) : [...(alert?.para || [])];
  const activo = typeof fallbackActivo === 'boolean' ? fallbackActivo : alert?.activo !== false;
  return { activo: activo && para.length > 0, para, configurado: false };
}

/** La lista para la pantalla: cada aviso con lo efectivo y su valor de siempre. */
export function alertsView(stored = {}, defaults = {}) {
  const config = cleanStored(stored);
  return MAIL_ALERTS.map((alert) => {
    const resolved = resolveRecipients(alert.id, stored, defaults[alert.id] || {});
    return { id: alert.id, name: alert.name, description: alert.description, prueba: alert.prueba === true, activo: resolved.activo, para: resolved.para, configurado: resolved.configurado, por: config[alert.id]?.por || '', at: config[alert.id]?.at || '', porDefecto: defaults[alert.id]?.fallback != null ? splitMails(defaults[alert.id].fallback) : [...alert.para] };
  });
}
