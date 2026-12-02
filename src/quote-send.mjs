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
