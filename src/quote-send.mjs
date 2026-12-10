// Presupuestos (02/12, Felipe): mandar el presupuesto al cliente. El CRM NO envía nada solo: arma el texto y abre
// WhatsApp (wa.me con el texto) o el redactor de Gmail; la persona toca «Enviar». Lógica pura, sin red.
import { emailsOfClient, splitEmails } from './client-emails.mjs';
import { normalizePhoneAR } from './prospect-contact.mjs';
import { whatsappLinkWithText } from './prospect-model.mjs';
import { gmailLink } from './mail-sequence.mjs';
import { whatsappText } from './quote-model.mjs';

const firstName = (value = '') => String(value || '').trim().split(/\s+/)[0] || '';

/**
 * Datos de contacto del cliente elegido: ficha de la cartera (mail, teléfono, contactos) y, si no, lo que trae la ficha
 * de Contabilium elegida en el buscador ({ email, telefono }). Devuelve el primer mail, el primer celular válido.
 */
export function quoteContact(client = null, extra = {}) {
  const emails = [...(client ? emailsOfClient(client) : []), ...splitEmails(extra?.email)];
  const contacts = Array.isArray(client?.contacts) ? client.contacts : [];
  const primary = contacts.find((contact) => contact?.primary) || contacts[0] || null;
  const phones = [client?.whatsapp, client?.phone, primary?.phone, primary?.whatsappId, ...contacts.map((contact) => contact?.phone || contact?.whatsappId), extra?.telefono].map((value) => String(value || '').trim()).filter(Boolean);
  const checked = phones.map((raw) => ({ raw, ...normalizePhoneAR(raw) }));
  const mobile = checked.find((item) => item.valid && item.mobile) || null;
  return {
    email: [...new Set(emails)][0] || '',
    phone: mobile?.raw || phones[0] || '',
    mobile: mobile ? `549${mobile.national}` : '',
    name: firstName(primary?.name || client?.contact || ''),
  };
}

/** Mensaje predeterminado: saludo con el nombre, renglones con cantidad, total, validez y firma de quien cotiza. */
export function quoteMessage({ greet = '', client = '', number = '', ...rest }) {
  const hello = `Hola${greet ? ` ${greet}` : ''}, ¿cómo estás? Te paso el presupuesto${number ? ` ${number}` : ''} que me pediste:`;
  const body = whatsappText({ client, ...rest });
  return `${hello}\n\n${body}${number ? `\nPresupuesto ${number}` : ''}\n\nCualquier duda, escribime.`;
}

/** Link de WhatsApp con el texto (solo celular argentino válido); '' si no hay. */
export const quoteWhatsappLink = (contact, text) => (contact?.mobile ? whatsappLinkWithText(contact.mobile, text) : '');

/** Redactor de Gmail web con destinatario, asunto y texto (sin asteriscos de WhatsApp). El PDF se adjunta a mano. */
export function quoteMailLink({ to = '', number = '', text = '', account = '' }) {
  if (!to) return '';
  const subject = `Presupuesto${number ? ` ${number}` : ''} · Grupo Poliplast`;
  return gmailLink({ to, subject, body: String(text).replace(/\*/g, '') }, account);
}

/**
 * 09/12 (Felipe, idea del cotizador): antes de mandar, avisar si el presupuesto está incompleto. Devuelve la lista de lo
 * que falta, en palabras (vacía = está completo). `lines` = renglones con su `row` de precio ya elegido (priced).
 */
export function quoteGaps({ client = '', lines = [], warnings = [], validDays = null, dollar = null, rare = () => null } = {}) {
  const out = [];
  if (!String(client || '').trim()) out.push('falta el cliente');
  const real = (lines || []).filter((line) => line && (line.id || line.sku || line.name));
  if (!real.length) out.push('no tiene productos');
  const sinPrecio = real.filter((line) => !line.row || !(Number(line.row.gross) > 0));
  if (sinPrecio.length) out.push(`${sinPrecio.length === 1 ? '1 producto va' : `${sinPrecio.length} productos van`} sin precio`);
  const sinCantidad = real.filter((line) => !(Number(line.quantity) > 0));
  if (sinCantidad.length) out.push(`${sinCantidad.length === 1 ? '1 producto no tiene' : `${sinCantidad.length} productos no tienen`} cantidad`);
  const raros = real.filter((line) => rare(line));
  if (raros.length) out.push(`${raros.length === 1 ? '1 precio parece raro' : `${raros.length} precios parecen raros`} (⚠ Precio raro)`);
  for (const warning of warnings || []) out.push(`no llega al mínimo mayorista de ${warning.brand}`);
  if (!(Number(validDays) > 0)) out.push('no dice hasta cuándo vale');
  const enPesos = real.some((line) => String(line.row?.currency || '').toUpperCase() === 'USD');
  if (enPesos && !(Number(dollar?.rate) > 0)) out.push('falta el dólar del día para pasar a pesos');
  return out;
}

/** Texto de la pregunta antes de mandar un presupuesto incompleto. */
export const quoteGapsQuestion = (gaps = []) => `Ojo, el presupuesto está incompleto: ${gaps.join(', ')}.\n\n¿Lo mandás igual?`;
