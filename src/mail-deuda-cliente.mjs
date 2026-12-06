// Mail de deuda al CLIENTE (06/12, Felipe: «que el cobro sea casi automático: un mail del comercial a SU cliente con el
// detalle de lo que debe, a los mails que ya tiene la app»). Lógica pura: qué comprobantes van, el mail (asunto, HTML y
// texto), el texto para WhatsApp, a qué mails puede ir y el freno de 7 días. El servidor está en lib/mail-deuda-cliente.mjs.
//
// Reglas: la misma cuenta que Ventas → Deudores (clientBalances, con el corte al 01/01/2026: lo anterior no va) y sin lo
// de Mercado Libre. Pesos y dólares NUNCA se suman: cada comprobante va en su moneda y el total es uno por moneda.
// «Vence» = fecha del comprobante + 30 días (plazo de pago de Poliplast; Contabilium no manda el vencimiento).
// Datos de pago: solo las cuentas cargadas en Cobros → Cuentas de esa empresa; si no hay, no se inventa ninguna.
// Nada se manda solo: la persona ve la vista previa, elige los mails y toca «Mandar». Nunca escribe en Contabilium.
import { companyLabel } from './billing-view.mjs';
import { PLAZO_DIAS, addDays } from './cobranza-reclamos.mjs';

export const MAIL_DEUDA_KEY = 'mail-deuda-cliente';
/** No se vuelve a mandar al mismo cliente (empresa + ficha) antes de estos días. */
export const MAIL_DEUDA_DIAS = 7;
export const MAX_DESTINOS = 6;

const DAY = 86400000;
const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export const fechaAr = (iso) => (iso ? `${String(iso).slice(8, 10)}/${String(iso).slice(5, 7)}/${String(iso).slice(0, 4)}` : '');
const firstName = (text) => String(text || '').trim().split(/\s+/)[0] || '';

/** Importe con centavos en la moneda del comprobante: «$ 1.234,50» o «U$S 1.234,50». */
export function importe(value, currency = 'ARS') {
  const n = Number(value) || 0;
  const text = n.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return currency === 'USD' ? `U$S ${text}` : `$ ${text}`;
}
export const monedaLabel = (currency) => (currency === 'USD' ? 'Dólares' : 'Pesos');

/** Nombre del comprobante para el cliente: «Factura A», «Nota de débito B», «COT». */
export function tipoLabel(tipo = '') {
  const t = String(tipo || '').toUpperCase();
  if (/^FC[A-Z]$/.test(t)) return `Factura ${t.slice(2)}`;
  if (/^ND[A-Z]$/.test(t)) return `Nota de débito ${t.slice(2)}`;
  if (t === 'NDT') return 'Nota de débito';
  return t || 'Comprobante';
}

/** Comprobantes adeudados de un cliente de clientBalances: sin notas de crédito, sin Mercado Libre, sin lo compensado. */
export function deudaItems(client = {}) {
  return (client.items || [])
    .filter((item) => !item.credit && Number(item.pendiente) > 0 && !item.ml && !item.compensado && !item.old)
    .map((item) => ({
      tipo: item.tipo, numero: item.numero, fecha: item.fecha, vence: item.fecha ? addDays(item.fecha, PLAZO_DIAS) : '',
      currency: item.currency === 'USD' ? 'USD' : 'ARS', total: round2(item.total), pendiente: round2(item.pendiente), days: Number(item.days) || 0,
    }))
    .sort((a, b) => String(a.fecha).localeCompare(String(b.fecha)) || String(a.numero).localeCompare(String(b.numero)));
}

/** Total adeudado POR MONEDA (nunca se suman pesos y dólares). Solo las monedas que tienen algo. */
export function totalesPorMoneda(items = []) {
  const out = {};
  for (const item of items) out[item.currency] = round2((out[item.currency] || 0) + item.pendiente);
  return ['ARS', 'USD'].filter((cur) => out[cur] > 0).map((currency) => ({ currency, total: out[currency], label: monedaLabel(currency) }));
}

/** Mails (uno o varios en un mismo campo, separados por coma, punto y coma o espacio), en minúscula y válidos. */
export function splitMails(text = '') {
  return [...new Set(String(text || '').split(/[\s,;]+/).map((mail) => mail.trim().toLowerCase().replace(/^mailto:/, ''))
    .filter((mail) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)))];
}

/** Mails a los que puede ir: la ficha de Contabilium y la memoria del cliente (sin los borrados). [{ mail, sources }] */
export function eligibleMails({ ficha = [], memory = [] } = {}) {
  const map = new Map();
  const add = (mail, source) => { const entry = map.get(mail) || { mail, sources: [] }; if (!entry.sources.includes(source)) entry.sources.push(source); map.set(mail, entry); };
  for (const text of ficha) for (const mail of splitMails(text)) add(mail, 'Ficha de Contabilium');
  for (const row of memory) {
    if (row?.removed_at) continue;
    for (const mail of splitMails(row?.value?.mail || row?.value_key || '')) add(mail, 'Memoria del cliente');
  }
  return [...map.values()];
}

/** Valida los destinos elegidos contra los permitidos. Devuelve { to } o { error }. */
export function cleanDestinos(input = [], eligible = []) {
  const allowed = new Set(eligible.map((entry) => entry.mail));
  const list = [...new Set((Array.isArray(input) ? input : splitMails(input)).map((mail) => String(mail || '').trim().toLowerCase()).filter(Boolean))];
  if (!list.length) return { error: 'Elegí al menos un mail del cliente.' };
  const foreign = list.filter((mail) => !allowed.has(mail));
  if (foreign.length) return { error: `Ese mail no es del cliente en la app: ${foreign.join(', ')}. Cargalo primero en su memoria o en Contabilium.` };
  if (list.length > MAX_DESTINOS) return { error: `Como mucho ${MAX_DESTINOS} mails por vez.` };
  return { to: list };
}

/** ¿Se puede mandar de nuevo? Una vez cada MAIL_DEUDA_DIAS por cliente. */
export function envioToca(detail = {}, key = '', now = new Date()) {
  const last = (detail.sent?.[key] || [])[0];
  if (!last?.at) return { ok: true, last: null };
  const days = (now.getTime() - Date.parse(last.at)) / DAY;
  if (days < MAIL_DEUDA_DIAS) {
    const next = new Date(Date.parse(last.at) + MAIL_DEUDA_DIAS * DAY).toISOString().slice(0, 10);
    return { ok: false, last, motivo: `Ya se le mandó el ${fechaAr(String(last.at).slice(0, 10))}${last.byName || last.by ? ` (${last.byName || last.by})` : ''}. Se puede volver a mandar desde el ${fechaAr(next)}.` };
  }
  return { ok: true, last };
}

const KEEP = 5;
const KEEP_DAYS = 180;
/** Guarda el envío (los últimos 5 por cliente) y poda lo viejo. */
export function withEnvio(detail = {}, key, entry, now = new Date()) {
  const sent = { ...(detail.sent || {}) };
  sent[key] = [entry, ...(sent[key] || [])].slice(0, KEEP);
  const limit = now.getTime() - KEEP_DAYS * DAY;
  for (const [k, list] of Object.entries(sent)) {
    const kept = (list || []).filter((row) => Date.parse(row?.at || 0) >= limit);
    if (kept.length) sent[k] = kept; else delete sent[k];
  }
  return { ...detail, sent };
}

/** Cuentas para transferir de esa empresa, tal como están cargadas (sin CBU ni alias no se muestran). */
export function cuentasDePago(cuentas = []) {
  return cuentas.filter((c) => c && c.activa !== false && (String(c.cbu || '').trim() || String(c.alias || '').trim()))
    .map((c) => ({ banco: String(c.banco || '').trim(), titular: String(c.titular || '').trim(), moneda: c.moneda === 'USD' ? 'USD' : 'ARS', cbu: String(c.cbu || '').replace(/\s/g, ''), alias: String(c.alias || '').trim(), tipo: c.tipo_identificador === 'CVU' ? 'CVU' : 'CBU' }))
    .slice(0, 6);
}

/**
 * El mail al cliente: { subject, html, text }.
 *  cliente, company, items (deudaItems), today 'AAAA-MM-DD', comercial { name, email } (firma y a quién responder),
 *  cuentas (cuentasDePago), contacto = nombre de la persona (opcional).
 */
export function deudaMail({ cliente = '', company = '', items = [], today = '', comercial = {}, cuentas = [], contacto = '' } = {}) {
  const empresa = companyLabel(company);
  const totales = totalesPorMoneda(items);
  const saludo = firstName(contacto) ? `Hola ${firstName(contacto)}` : 'Hola';
  const totalTexto = totales.map((row) => importe(row.total, row.currency)).join(' y ');
  const subject = `Estado de cuenta de ${cliente} con ${empresa} al ${fechaAr(today)}`;
  const firma = comercial?.name ? `${comercial.name} · Grupo Poliplast` : 'Grupo Poliplast';
  const vencido = (item) => item.vence && today && item.vence < today;
  const td = 'padding:6px 8px;border-bottom:1px solid #eee;font-size:13px';
  const th = 'padding:6px 8px;text-align:left;font-size:12px;color:#555;border-bottom:1px solid #ccc';
  const filas = items.map((item) => `<tr><td style="${td}">${esc(tipoLabel(item.tipo))} ${esc(item.numero)}</td><td style="${td};white-space:nowrap">${esc(fechaAr(item.fecha))}</td><td style="${td};white-space:nowrap;${vencido(item) ? 'color:#b91c1c' : ''}">${esc(fechaAr(item.vence))}</td><td style="${td};text-align:right;white-space:nowrap">${esc(importe(item.total, item.currency))}</td><td style="${td};text-align:right;white-space:nowrap"><b>${esc(importe(item.pendiente, item.currency))}</b></td><td style="${td}">${esc(monedaLabel(item.currency))}</td></tr>`).join('');
  const filasTotal = totales.map((row) => `<tr><td colspan="4" style="${td};text-align:right"><b>Saldo total en ${esc(row.label.toLowerCase())}</b></td><td style="${td};text-align:right;white-space:nowrap"><b>${esc(importe(row.total, row.currency))}</b></td><td style="${td}"></td></tr>`).join('');
  const pagoHtml = cuentas.length
    ? `<p style="margin:16px 0 4px"><b>Datos para transferir a ${esc(empresa)}:</b></p><ul style="margin:0;padding-left:18px">${cuentas.map((c) => `<li style="margin:2px 0">${esc([c.banco, c.titular].filter(Boolean).join(' · '))}${c.banco || c.titular ? ' — ' : ''}${esc(monedaLabel(c.moneda).toLowerCase())}${c.cbu ? ` · ${esc(c.tipo)} ${esc(c.cbu)}` : ''}${c.alias ? ` · alias ${esc(c.alias)}` : ''}</li>`).join('')}</ul>`
    : '<p>Para coordinar el pago respondé este mail y te pasamos los datos.</p>';
  const html = '<div style="font-family:Arial,sans-serif;font-size:14px;color:#242424;max-width:720px">'
    + `<p>${esc(saludo)}:</p>`
    + `<p>Te escribimos de <b>${esc(empresa)}</b> (Grupo Poliplast) para compartirte el estado de cuenta de <b>${esc(cliente)}</b> al ${esc(fechaAr(today))}. Según nuestros registros quedan pendientes estos comprobantes por <b>${esc(totalTexto)}</b>:</p>`
    + `<table style="border-collapse:collapse;width:100%;margin:6px 0"><tr><th style="${th}">Comprobante</th><th style="${th}">Fecha</th><th style="${th}">Vence</th><th style="${th};text-align:right">Importe</th><th style="${th};text-align:right">Saldo</th><th style="${th}">Moneda</th></tr>${filas}${filasTotal}</table>`
    + (totales.length > 1 ? '<p style="font-size:12px;color:#666">Los saldos en pesos y en dólares van por separado: cada comprobante se paga en su moneda.</p>' : '')
    + pagoHtml
    + '<p>Si ya lo pagaste, desestimá este mensaje y, si podés, respondé con el comprobante así lo imputamos. Ante cualquier duda o diferencia, respondé este mail y lo revisamos.</p>'
    + `<p>¡Muchas gracias!<br>${esc(firma)}</p>`
    + `<p style="font-size:12px;color:#888">Vencimiento: ${PLAZO_DIAS} días desde la fecha del comprobante.</p></div>`;
  const lineas = items.map((item) => `- ${tipoLabel(item.tipo)} ${item.numero} del ${fechaAr(item.fecha)} (vence ${fechaAr(item.vence)}): saldo ${importe(item.pendiente, item.currency)} de ${importe(item.total, item.currency)}`);
  const pagoTexto = cuentas.length
    ? [`Datos para transferir a ${empresa}:`, ...cuentas.map((c) => `- ${[c.banco, c.titular].filter(Boolean).join(' · ')}${c.banco || c.titular ? ' — ' : ''}${monedaLabel(c.moneda).toLowerCase()}${c.cbu ? ` · ${c.tipo} ${c.cbu}` : ''}${c.alias ? ` · alias ${c.alias}` : ''}`)]
    : ['Para coordinar el pago respondé este mail y te pasamos los datos.'];
  const text = [
    `${saludo}:`, '',
    `Te escribimos de ${empresa} (Grupo Poliplast) para compartirte el estado de cuenta de ${cliente} al ${fechaAr(today)}. Quedan pendientes estos comprobantes:`,
    ...lineas, '',
    ...totales.map((row) => `Saldo total en ${row.label.toLowerCase()}: ${importe(row.total, row.currency)}`), '',
    ...pagoTexto, '',
    'Si ya lo pagaste, desestimá este mensaje y respondé con el comprobante así lo imputamos.', '',
    `¡Muchas gracias!`, firma,
  ].join('\n');
  return { subject, html, text };
}

/** El mismo detalle, corto, para pegar en WhatsApp (cuando el cliente no tiene mail). */
export function deudaWhatsapp({ cliente = '', company = '', items = [], today = '', comercial = {}, cuentas = [], contacto = '' } = {}) {
  const empresa = companyLabel(company);
  const saludo = firstName(contacto) ? `Hola ${firstName(contacto)}` : 'Hola';
  const lines = items.slice(0, 12).map((item) => `• ${tipoLabel(item.tipo)} ${item.numero} del ${fechaAr(item.fecha)} (vence ${fechaAr(item.vence)}): *${importe(item.pendiente, item.currency)}*`);
  if (items.length > 12) lines.push(`• y ${items.length - 12} comprobantes más`);
  const totales = totalesPorMoneda(items).map((row) => `Total en ${row.label.toLowerCase()}: *${importe(row.total, row.currency)}*`);
  const pago = cuentas.length ? ['', `Para transferir a ${empresa}:`, ...cuentas.map((c) => `• ${[c.banco, monedaLabel(c.moneda).toLowerCase()].filter(Boolean).join(' · ')}${c.cbu ? ` · ${c.tipo} ${c.cbu}` : ''}${c.alias ? ` · alias ${c.alias}` : ''}`)] : [];
  return [
    `${saludo}, ¿cómo andás? Te paso el estado de cuenta de ${cliente} con ${empresa} al ${fechaAr(today)}:`,
    ...lines, ...totales, ...pago, '',
    'Si ya lo pagaste, mandame el comprobante así lo imputamos. ¡Gracias!',
    ...(comercial?.name ? [firstName(comercial.name)] : []),
  ].join('\n');
}

/** Renglón para la ficha del cliente en la app (notas). */
export function notaEnvio({ at = '', byName = '', by = '', to = [], items = [], company = '' } = {}) {
  const totales = totalesPorMoneda(items).map((row) => importe(row.total, row.currency)).join(' y ');
  return `${fechaAr(String(at).slice(0, 10))}: mail de estado de cuenta (${companyLabel(company)}) a ${to.join(', ')} por ${byName || by}: ${items.length} ${items.length === 1 ? 'comprobante' : 'comprobantes'}, ${totales}.`;
}

/** Claves «EMPRESA|id» de un cliente de la cartera (client.contabilium.fichas = «EMPRESA:id»). */
export function keysDeFicha(client = {}) {
  return [...new Set((client?.contabilium?.fichas || []).map((ficha) => String(ficha).replace(':', '|')).filter((key) => /^[A-Z0-9_]+\|\d+$/.test(key)))];
}
