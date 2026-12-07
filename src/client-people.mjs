// Clientes → Empresas con sus personas de contacto adentro (6/12, Felipe: «Empresas y Personas de contacto
// unificadas: una sola lista de empresas y, dentro de cada una, sus personas con nombre, rol, teléfonos y mails»).
// Lógica pura (sin red). Las personas salen de client.contacts (clientContacts); la ficha sigue siendo la que guarda.
import { clientContacts, normalizePhone } from './client-contacts.mjs';

const fold = (value = '') => String(value).toLocaleLowerCase('es-AR').normalize('NFD').replace(/[̀-ͯ]/g, '').trim();

/** «11 4444-5555 / 11 6666-7777» → ['11 4444-5555', '11 6666-7777'] (separa por / , ; | y saltos de línea, sin repetidos). */
export function splitValues(value = '') {
  const seen = new Set();
  const out = [];
  for (const part of String(value || '').split(/[\n/,;|]+/)) {
    const text = part.trim();
    if (!text) continue;
    const key = /@/.test(text) ? fold(text) : (normalizePhone(text) || fold(text));
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(text);
  }
  return out;
}

/** Personas de una empresa, con teléfonos y mails ya separados. La principal primero, después por nombre. */
export function peopleOf(client = {}) {
  return clientContacts(client).map((contact) => {
    const phones = splitValues(contact.phone);
    if (contact.whatsappId && !phones.some((phone) => normalizePhone(phone) === normalizePhone(contact.whatsappId))) phones.push(contact.whatsappId);
    return { ...contact, phones, emails: splitValues(contact.email) };
  }).sort((a, b) => Number(b.primary) - Number(a.primary) || (a.name || '~').localeCompare(b.name || '~', 'es'));
}

/** Las personas de la empresa que coinciden con lo buscado (nombre, rol, mail o teléfono). Vacío si la búsqueda no
 *  apunta a una persona (por ejemplo, si coincide solo con el nombre de la empresa). */
export function matchingPeople(client = {}, query = '') {
  const needle = fold(query);
  if (needle.length < 2) return [];
  const digits = String(query).replace(/\D/g, '');
  return peopleOf(client).filter((person) => {
    if ([person.name, person.role, ...person.emails].some((value) => fold(value).includes(needle))) return true;
    return digits.length >= 4 && person.phones.some((phone) => String(phone).replace(/\D/g, '').includes(digits));
  });
}

/** Enlace para llamar: solo dígitos y un + adelante si lo tenía. */
export const telHref = (phone = '') => {
  const raw = String(phone).trim();
  const digits = raw.replace(/\D/g, '');
  return digits ? `tel:${raw.startsWith('+') ? '+' : ''}${digits}` : '';
};

/** «Juan Pérez (Compras)» o lo que haya: para el renglón de la empresa. */
export function personLabel(person = {}) {
  const name = person.name || person.phones?.[0] || person.emails?.[0] || 'Sin nombre';
  return person.role ? `${name} (${person.role})` : name;
}

/** Valida una persona nueva o editada: hace falta al menos nombre, teléfono o mail. */
export function personError(person = {}) {
  const any = [person.name, person.phone, person.email].some((value) => String(value || '').trim());
  if (!any) return 'Escribí al menos el nombre, un teléfono o un mail.';
  const badMail = splitValues(person.email).find((mail) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail));
  return badMail ? `«${badMail}» no parece un mail.` : '';
}
